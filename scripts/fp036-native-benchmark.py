#!/usr/bin/env python3
"""Private, one-image FP-036 native qualification. No production writes."""

import hashlib
import json
import os
import re
import shutil
import signal
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

from fp036_listener import parse_listeners, verify_listener

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
INSTALL = Path.home() / ".local/share/framepilot-comfyui/fp036-v0470"
SOURCE = INSTALL / "ComfyUI"
PYTHON = INSTALL / ".venv/bin/python"
MODEL = "v1-5-pruned-emaonly-fp16.safetensors"
MODEL_PATH = SOURCE / "models/checkpoints" / MODEL
MODEL_HASH = "e9476a13728cd75d8279f6ec8bad753a66a1957ca375a1464dc63b37db6e3916"
COMMIT = "4ff9e8438fef74e5953a852e9ce22b738f0c837a"
ORIGIN = "http://127.0.0.1:8188"
COMPOSE = ["docker", "compose", "--project-name", "framepilot",
           "--profile", "app", "--profile", "worker"]


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def run(*args, cwd=ROOT, timeout=60):
    return subprocess.run(
        [str(arg) for arg in args], cwd=cwd, check=True, text=True,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout,
    ).stdout.strip()


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def save(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n")


def production():
    result = {}
    for service in ("studio", "worker", "db"):
        cid = run(*COMPOSE, "ps", "-q", service)
        require(cid and "\n" not in cid, f"Missing running {service}")
        obj = json.loads(run("docker", "inspect", cid))[0]
        require(obj["State"]["Running"], f"{service} stopped")
        if service != "worker":
            require(obj["State"]["Health"]["Status"] == "healthy",
                    f"{service} is not healthy")
        result[service] = [cid, obj["Image"]]
    result["aliases"] = {
        tag: run("docker", "image", "inspect", tag, "--format", "{{.Id}}")
        for tag in ("framepilot-studio:latest", "framepilot-worker:latest", "postgres:16")
    }
    sql = "BEGIN READ ONLY; "
    for table in ("assets", "exports", "jobs", "projects", "revisions"):
        sql += (
            f"SELECT '{table}',count(*),md5(coalesce(string_agg("
            "row_to_json(t)::text,chr(10) ORDER BY row_to_json(t)::text),'')) "
            f"FROM public.{table} t; "
        )
    sql += ("SELECT 'active',count(*) FROM public.jobs WHERE status::text "
            "NOT IN ('completed','failed','cancelled'); COMMIT;")
    result["database"] = run(
        *COMPOSE, "exec", "-T", "db", "psql", "-X", "-q", "-A", "-t",
        "-U", "framepilot", "-d", "framepilot", "-v", "ON_ERROR_STOP=1",
        "-c", sql,
    )
    require("active|0" in result["database"].splitlines(), "Production queue not idle")
    return result


def resources():
    pressure = run("memory_pressure", timeout=15)
    swap = run("sysctl", "vm.swapusage")
    free = re.search(r"System-wide memory free percentage:\s*(\d+)%", pressure)
    used = re.search(r"used\s*=\s*([\d.]+)\s*([MGT])", swap)
    require(free and used, "Unable to interpret host resource diagnostics")
    multiplier = {"M": 1, "G": 1024, "T": 1048576}[used.group(2)]
    return {
        "timestamp": time.time(),
        "memoryFreePercent": int(free.group(1)),
        "swapUsedMiB": float(used.group(1)) * multiplier,
        "diskFreeGiB": round(shutil.disk_usage(ROOT).free / 2**30, 2),
        "memoryPressure": pressure,
        "swap": swap,
    }


def listener_output():
    result = subprocess.run(
        ["lsof", "-nP", "-iTCP:8188", "-sTCP:LISTEN", "-Fpfn"],
        text=True, capture_output=True, timeout=10,
    )
    require(result.returncode in (0, 1) and not result.stderr.strip(),
            f"Unable to inspect listener: {result.stderr.strip()}")
    require((result.returncode == 0) == bool(result.stdout.strip()),
            "Inconsistent listener command result")
    return result.stdout


def listeners():
    return parse_listeners(listener_output())


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


opener = urllib.request.build_opener(
    urllib.request.ProxyHandler({}), NoRedirect()
)


def get_json(path):
    with opener.open(ORIGIN + path, timeout=5) as response:
        payload = response.read(1024 * 1024 + 1)
        require(len(payload) <= 1024 * 1024, "Oversized diagnostic response")
        return json.loads(payload)


def idle():
    state = get_json("/queue")
    require(state.get("queue_running") == [] and state.get("queue_pending") == [],
            "Native ComfyUI queue is not idle")


def stop(process):
    if process is None:
        return
    # Signal only the process group created by this supervisor.
    try:
        os.killpg(process.pid, signal.SIGTERM)
    except ProcessLookupError:
        pass
    try:
        process.wait(timeout=15)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        process.wait(timeout=10)


def interrupt(signum, frame):
    raise KeyboardInterrupt(f"Interrupted by signal {signum}")


signal.signal(signal.SIGTERM, interrupt)
signal.signal(signal.SIGINT, interrupt)

require(run("uname", "-m") == "arm64", "Expected Apple Silicon")
require(run("git", "branch", "--show-current") == "main", "Expected main")
require(not run("git", "status", "--short"), "Working tree not clean")
require(run("git", "-C", SOURCE, "rev-parse", "HEAD") == COMMIT,
        "ComfyUI source changed")
require(not run("git", "-C", SOURCE, "status", "--porcelain", "--untracked-files=no"),
        "ComfyUI tracked source changed")
require(not (SOURCE / "extra_model_paths.yaml").exists(), "Unexpected model paths")
require(not listeners(), "Port 8188 already occupied")
require(run("ollama", "ps").splitlines()[1:] == [], "Ollama model loaded")
require(digest(MODEL_PATH) == MODEL_HASH, "Checkpoint hash mismatch")
print(run("shasum", "-a", "256", "-c", "SHA256SUMS", cwd=INSTALL, timeout=180))
require(run("uv", "--no-config", "pip", "freeze", "--python", PYTHON)
        == (INSTALL / "installed-packages.txt").read_text().strip(),
        "Installed package inventory changed")
ffmpeg = shutil.which("ffmpeg")
require(ffmpeg, "FFmpeg missing")

baseline = production()
initial = resources()
print("Host preflight:", {k: v for k, v in initial.items()
                         if k not in ("memoryPressure", "swap")}, flush=True)
require(initial["diskFreeGiB"] >= 18, "Insufficient disk space (18 GiB minimum)")
require(initial["memoryFreePercent"] >= 25 and initial["swapUsedMiB"] <= 4096,
        "Conservative memory gate failed; close applications or reboot, then retry")

parent = ROOT / "tmp" / "fp036"
parent.mkdir(parents=True, exist_ok=True)
require(parent.resolve().is_relative_to(ROOT.resolve()), "Unsafe evidence root")
out = Path(tempfile.mkdtemp(prefix="native-benchmark-", dir=parent)).resolve()
require(out.is_relative_to(ROOT.resolve()), "Unsafe evidence directory")
print("Evidence directory:", out, flush=True)
save(out / "production-before.json", baseline)
save(out / "resources-before.json", initial)
for name in ("output", "input", "user", "temp", "home", "cache"):
    (out / name).mkdir()

server = None
client = None
failure = None
samples = []
receipt = None

try:
    # No inherited API keys, proxy settings or Python path overrides.
    env = {
        "PATH": os.environ["PATH"],
        "HOME": str(out / "home"),
        "TMPDIR": str(out / "temp"),
        "XDG_CACHE_HOME": str(out / "cache"),
        "HF_HOME": str(out / "cache" / "huggingface"),
        "HF_HUB_OFFLINE": "1",
        "TRANSFORMERS_OFFLINE": "1",
        "HF_HUB_DISABLE_TELEMETRY": "1",
        "PYTHONNOUSERSITE": "1",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONUNBUFFERED": "1",
    }
    with (out / "comfyui.log").open("w") as log:
        server = subprocess.Popen(
            [str(PYTHON), "main.py", "--listen", "127.0.0.1", "--port", "8188",
             "--disable-auto-launch", "--offline", "--disable-all-custom-nodes",
             "--disable-metadata", "--output-directory", str(out / "output"),
             "--input-directory", str(out / "input"),
             "--temp-directory", str(out / "temp"),
             "--user-directory", str(out / "user"),
             "--database-url", "sqlite:///:memory:"],
            cwd=SOURCE, env=env, stdout=log, stderr=subprocess.STDOUT,
            start_new_session=True,
        )
        deadline = time.monotonic() + 180
        while True:
            require(server.poll() is None, "ComfyUI exited during startup")
            require(time.monotonic() < deadline, "ComfyUI startup timed out")
            try:
                stats = get_json("/system_stats")
                break
            except (urllib.error.URLError, TimeoutError, OSError):
                time.sleep(2)
        raw_listener = listener_output()
        (out / "listener-startup.txt").write_text(raw_listener)
        print("Listener fields:", repr(raw_listener), flush=True)
        verify_listener(raw_listener, server.pid)
        require(stats["devices"][0]["type"] == "mps", "ComfyUI is not using MPS")
        require(stats["system"]["comfyui_version"] == "0.47.0",
                "Unexpected runtime version")
        require(get_json("/models/checkpoints") == [MODEL],
                "Unexpected checkpoint inventory")
        idle()
        save(out / "system-stats-before.json", stats)
        print("PASS: native ComfyUI MPS, exact checkpoint, loopback and idle queue",
              flush=True)
        client_env = os.environ.copy()
        for key in list(client_env):
            if key.lower() in ("http_proxy", "https_proxy", "all_proxy",
                                "node_use_env_proxy"):
                client_env.pop(key)
        client_env.update(FP036_BENCHMARK_DIR=str(out), FP036_FFMPEG_PATH=ffmpeg)
        with (out / "provider.log").open("w") as client_log:
            client = subprocess.Popen(
                ["pnpm", "--filter", "@framepilot/media", "exec", "tsx",
                 "src/comfy-image-live-smoke.ts"], cwd=ROOT, env=client_env,
                stdout=client_log, stderr=subprocess.STDOUT, start_new_session=True,
            )
            deadline = time.monotonic() + 960
            while client.poll() is None:
                require(server.poll() is None, "ComfyUI exited during generation")
                require(time.monotonic() < deadline, "Provider supervisor deadline")
                sample = resources()
                samples.append(sample)
                save(out / "resource-samples.json", samples)
                print("Generation resource sample:",
                      {k: v for k, v in sample.items()
                       if k not in ("memoryPressure", "swap")}, flush=True)
                require(sample["diskFreeGiB"] >= 18 and sample["memoryFreePercent"] >= 10,
                        "Runtime resource guard triggered")
                require(sample["swapUsedMiB"] <= initial["swapUsedMiB"] + 4096,
                        "Swap growth guard triggered")
                try:
                    client.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    pass
            require(client.returncode == 0, "FramePilot provider failed; see provider.log")
        print((out / "provider.log").read_text(), flush=True)
        idle()
        save(out / "system-stats-after.json", get_json("/system_stats"))
        receipt = json.loads((out / "generation.json").read_text())
        asset = receipt["asset"]
        evidence = receipt["evidence"]
        require(asset["kind"] == "image" and asset["width"] == asset["height"] == 512,
                "Unexpected generated asset dimensions")
        require(evidence["declaredCheckpointSha256"] == MODEL_HASH,
                "Unexpected model declaration")
        image = out / "data/assets" / asset["id"] / "content.png"
        require(image.resolve().is_relative_to(out), "Unsafe asset path")
        require(digest(image) == asset["sha256"] == evidence["imageSha256"],
                "Sanitized image hash mismatch")
        raw = list((out / "output").glob("framepilot_*.png"))
        require(len(raw) == 1 and raw[0].is_file(), "Expected one real raw output")
        require(digest(raw[0]) == evidence["sourceImageSha256"], "Raw output hash mismatch")
        pixel_report = run(
            PYTHON, "-c",
            "from PIL import Image; import sys,json; "
            "a=Image.open(sys.argv[1]).convert('RGB'); "
            "b=Image.open(sys.argv[2]).convert('RGB'); "
            "assert a.size==b.size==(512,512); "
            "assert a.tobytes()==b.tobytes(); "
            "e=a.getextrema(); assert any(hi>lo for lo,hi in e); "
            "print(json.dumps({'dimensions':a.size,'extrema':e,'pixelMatch':True}))",
            raw[0], image,
        )
        save(out / "pixel-verification.json", json.loads(pixel_report))
        print("PASS: actual non-uniform image, raw and stored pixel equality", flush=True)
        print("Verified illustration:", image, flush=True)
except BaseException as error:
    failure = error
    print("BENCHMARK FAILED:", error, flush=True)
finally:
    cleanup = []
    for process in (client, server):
        try:
            stop(process)
        except BaseException as error:
            cleanup.append(str(error))
    try:
        final_listener = listener_output()
        (out / "listener-after.txt").write_text(final_listener)
        require(not parse_listeners(final_listener), "Port 8188 still has a listener")
        after = production()
        save(out / "production-after.json", after)
        require(after == baseline, "Production identity or database fingerprint changed")
        require(digest(MODEL_PATH) == MODEL_HASH, "Checkpoint changed")
        require(not run("git", "status", "--short"), "Working tree changed")
        require(not run("git", "-C", SOURCE, "status", "--porcelain", "--untracked-files=no"),
                "ComfyUI tracked source changed")
        save(out / "resources-after.json", resources())
    except BaseException as error:
        cleanup.append(str(error))
    save(out / "outcome.json", {
        "passed": failure is None and not cleanup,
        "failure": str(failure) if failure else None,
        "cleanupErrors": cleanup,
        "samples": len(samples),
        "generationElapsedMs": receipt["evidence"]["elapsedMs"] if receipt else None,
        "productionDeploymentAuthorized": False,
    })
    with (out / "SHA256SUMS").open("w") as manifest:
        for path in sorted(out.rglob("*")):
            if path.name != "SHA256SUMS" and path.is_file() and not path.is_symlink():
                manifest.write(f"{digest(path)}  {path.relative_to(out)}\n")
    print("Evidence directory:", out, flush=True)
    if cleanup:
        print("Cleanup/verification errors:", cleanup, flush=True)

if failure is not None or cleanup:
    raise SystemExit(1)
print("FP-036 REAL NATIVE IMAGE BENCHMARK VERIFIED")
print("Production identities and five-table fingerprints unchanged.")
print("Native service stopped. No deployment authorized.")
