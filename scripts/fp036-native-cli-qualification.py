#!/usr/bin/env python3
"""Private one-shot native CLI qualification, with disposable PostgreSQL."""

import hashlib
import json
import os
import re
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import uuid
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
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout,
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
        if service == "studio":
            require("FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT=1" not in obj["Config"]["Env"],
                    "Production illustration mutation enabled")
    result["aliases"] = {
        tag: run("docker", "image", "inspect", tag, "--format", "{{.Id}}")
        for tag in ("framepilot-studio:latest", "framepilot-worker:latest", "postgres:16")
    }
    sql = "BEGIN READ ONLY; "
    for table in ("assets", "exports", "jobs", "projects", "revisions",
                  "frozen_manifests", "workflow_runs", "render_attempts",
                  "export_artifacts"):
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
        stdin=subprocess.DEVNULL, text=True, capture_output=True, timeout=10,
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


def group_exists(process):
    if process is None:
        return False
    process.poll()  # Reap the owned group leader if it exited.
    try:
        os.killpg(process.pid, 0)
    except ProcessLookupError:
        return False
    return True


def stop(process):
    if process is None:
        return
    # Signal only process groups created with start_new_session=True below.
    for sig, timeout in ((signal.SIGTERM, 15), (signal.SIGKILL, 10)):
        if not group_exists(process):
            break
        try:
            os.killpg(process.pid, sig)
        except ProcessLookupError:
            pass
        deadline = time.monotonic() + timeout
        while group_exists(process) and time.monotonic() < deadline:
            time.sleep(0.1)
    process.wait(timeout=2)
    require(not group_exists(process), "Owned native process group remains alive")


def interrupt(signum, frame):
    raise KeyboardInterrupt(f"Interrupted by signal {signum}")


signal.signal(signal.SIGTERM, interrupt)
signal.signal(signal.SIGINT, interrupt)

require(sys.argv[1:] in ([], ["--retention-test"], ["--operator"]),
        "Unexpected arguments")
retention_test = sys.argv[1:] == ["--retention-test"]
operator_mode = sys.argv[1:] == ["--operator"]
swap_limit = 6144 if retention_test else 4096

require(run("uname", "-m") == "arm64", "Expected Apple Silicon")
require(run("git", "branch", "--show-current") == "main", "Expected main")
require(not run("git", "status", "--short"), "Working tree not clean")
if not retention_test:
    require(run("git", "-C", SOURCE, "rev-parse", "HEAD") == COMMIT,
            "ComfyUI source changed")
    require(not run("git", "-C", SOURCE, "status", "--porcelain", "--untracked-files=no"),
            "ComfyUI tracked source changed")
    require(not (SOURCE / "extra_model_paths.yaml").exists(), "Unexpected model paths")
require(not listeners(), "Port 8188 already occupied")
require(run("ollama", "ps").splitlines()[1:] == [], "Ollama model loaded")
if not retention_test:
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
require(initial["memoryFreePercent"] >= 25 and initial["swapUsedMiB"] <= swap_limit,
        "Conservative memory gate failed; close applications or reboot, then retry")

parent = ROOT / "tmp" / "fp036"
parent.mkdir(parents=True, exist_ok=True)
require(parent.resolve().is_relative_to(ROOT.resolve()), "Unsafe evidence root")
out = Path(tempfile.mkdtemp(prefix="native-cli-verification-", dir=parent)).resolve()
require(out.is_relative_to(ROOT.resolve()), "Unsafe evidence directory")
print("Evidence directory:", out, flush=True)
save(out / "production-before.json", baseline)
save(out / "resources-before.json", initial)
for name in ("output", "input", "user", "temp", "home", "cache"):
    (out / name).mkdir()

server = None
client = None
probe = None
failure = None
samples = []
receipt = None
nonce = secrets.token_hex(8)
role = "fp036_" + nonce
label = "framepilot.fp036.native-cli=" + nonce
container = None
registered = False
recovered = False
reservation_attempted = False
reservation_acquired = False
reservation_released = False
rejected_invalid_tokens = False
managed_worker_deferred = False
managed_worker_resumed = False
synthetic_failure_injected = False
owned_groups_stopped = False
operator_acquired = False
operator_released = False
operator_negative_checks = False
operator_generated = False


def database_cleanup():
    ids = run("docker", "ps", "-aq", "--no-trunc", "--filter", "label=" + label)
    if ids:
        require(re.fullmatch(r"[a-f0-9]{64}", ids), "Unexpected disposable DB identity")
        require(ids not in [baseline[k][0] for k in ("studio", "worker", "db")],
                "Refusing production cleanup")
        info = json.loads(run("docker", "inspect", ids))[0]
        require(info["Config"]["Labels"].get("framepilot.fp036.native-cli") == nonce,
                "Disposable DB ownership mismatch")
        run("docker", "rm", "-f", "-v", ids, timeout=60)
    require(not run("docker", "ps", "-aq", "--filter", "label=" + label),
            "Disposable DB still present")


try:
    password = secrets.token_hex(24)
    image = baseline["aliases"]["postgres:16"]
    require(image == "sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a",
            "PostgreSQL image differs from approved baseline")
    db_env = dict(os.environ, POSTGRES_PASSWORD=password)
    container = subprocess.run(
        ["docker", "run", "--detach", "--rm", "--pull=never",
         "--name", "fp036-native-cli-" + nonce, "--label", label,
         "--memory=512m", "--publish", "127.0.0.1::5432",
         "--env", "POSTGRES_USER=" + role, "--env", "POSTGRES_DB=" + role,
         "--env", "POSTGRES_PASSWORD", image],
        env=db_env, stdin=subprocess.DEVNULL, capture_output=True,
        text=True, check=True, timeout=60,
    ).stdout.strip()
    require(re.fullmatch(r"[a-f0-9]{64}", container), "Invalid disposable DB ID")
    info = json.loads(run("docker", "inspect", container))[0]
    require(info["Image"] == baseline["db"][1] and
            info["Config"]["Labels"].get("framepilot.fp036.native-cli") == nonce,
            "Disposable DB image or ownership differs")
    binding = run("docker", "port", container, "5432/tcp")
    match = re.fullmatch(r"127\.0\.0\.1:(\d+)", binding)
    require(match and 1024 <= int(match[1]) <= 65535 and match[1] != "5433",
            "Unsafe disposable DB listener")
    (out / "database-binding.txt").write_text(binding + "\n")
    deadline = time.monotonic() + 60
    while True:
        ready = subprocess.run(
            ["docker", "exec", container, "pg_isready", "-h", "127.0.0.1",
             "-U", role, "-d", role], stdin=subprocess.DEVNULL,
            capture_output=True, timeout=10,
        )
        if ready.returncode == 0:
            break
        require(time.monotonic() < deadline, "Disposable DB startup timed out")
        time.sleep(1)
    (out / "data").mkdir()
    request = {
        "prompt": "A detailed editorial illustration of a lighthouse on a rocky coast, "
                  "ocean waves, golden morning light, painted textures, no text",
        "width": 512, "height": 512, "seed": 73,
    }
    save(out / "prompt.json", request)
    client_env = {
        "PATH": os.environ["PATH"],
        "HOME": os.environ["HOME"],
        "TMPDIR": str(out / "temp"),
        "FP036_TARGET": str(out),
        "FP036_DATABASE_NONCE": nonce,
        "FP_NATIVE_ILLUSTRATION_ENABLED": "1",
        "FP_NATIVE_DATABASE_URL":
            f"postgresql://{role}:{password}@127.0.0.1:{match[1]}/{role}",
        "FP_NATIVE_DATA_DIR": str(out / "data"),
        "FP_NATIVE_COMFY_ORIGIN": ORIGIN,
        "FP_NATIVE_CHECKPOINT_PATH": str(MODEL_PATH),
        "FP_NATIVE_CHECKPOINT_SHA256": MODEL_HASH,
        "FP_NATIVE_CHECKPOINT_LICENSE": "CreativeML Open RAIL-M",
        "FP_NATIVE_FFMPEG_PATH": ffmpeg,
    }
    del password, db_env

    def worker(script, *args, timeout=90, env=None):
        result = subprocess.run(
            ["pnpm", "--filter", "@framepilot/worker", "exec", "tsx",
             script, *args], cwd=ROOT, env=client_env if env is None else env,
            stdin=subprocess.DEVNULL, capture_output=True, text=True,
            timeout=timeout,
        )
        require(result.returncode == 0,
                f"Native qualification command failed: {script}")
        return result.stdout.strip()

    print(worker("src/native-cli-db-smoke.ts", "prepare"), flush=True)
    require(not listeners(), "Unexpected ComfyUI listener before startup")
    pre_generation = resources()
    require(pre_generation["memoryFreePercent"] >= 25
            and pre_generation["swapUsedMiB"] <= swap_limit,
            "Memory gate failed after disposable DB startup")

    # Persist ownership before attempting acquisition. Never disclose this
    # token in console output; an ambiguous command must not be retried.
    owner_path = out / "operator-owner.json"

    def operator_env():
        # Production-style operator commands never receive an environment token.
        env = dict(client_env)
        env.pop("FP_NATIVE_WORKLOAD_TOKEN", None)
        env["FP_NATIVE_OPERATOR_ENABLED"] = "1"
        return env

    if operator_mode:
        reservation_attempted = True
        acquired = json.loads(worker("src/native-illustration-cli.ts", "reserve",
                                     str(owner_path), env=operator_env()))
        require(acquired == {"status": "native-reservation-acquired"},
                "Unexpected operator acquisition output")
        require(owner_path.is_file() and not owner_path.is_symlink(),
                "Missing private ownership record")
        owner_info = owner_path.stat()
        require(owner_info.st_uid == os.getuid() and owner_info.st_mode & 0o777 == 0o600
                and owner_info.st_nlink == 1, "Unsafe ownership record permissions")
        owner_bytes = owner_path.read_bytes()
        owner_record = json.loads(owner_bytes)
        require(set(owner_record) == {"schemaVersion", "databaseName", "databaseRole",
                                     "databasePort", "dataDir", "token"}
                and owner_record["schemaVersion"] == 1
                and owner_record["databaseName"] == owner_record["databaseRole"] == role
                and owner_record["databasePort"] == match[1]
                and owner_record["dataDir"] == str(out / "data"),
                "Unexpected ownership record binding")
        token = owner_record["token"]
        require(str(uuid.UUID(token)) == token and uuid.UUID(token).version == 4,
                "Invalid ownership record token")
        # Only the existing qualification-only DB helper needs the token.
        # Native generation and release use the owner file, never this env token.
        client_env["FP_NATIVE_WORKLOAD_TOKEN"] = token
        operator_acquired = True
        print("PASS: actual operator CLI persisted and acquired private ownership", flush=True)
    else:
        token = str(uuid.uuid4())
        with (out / "reservation-token.txt").open("x") as token_file:
            token_file.write(token + "\n")
            token_file.flush()
            os.fsync(token_file.fileno())
        client_env["FP_NATIVE_WORKLOAD_TOKEN"] = token
        reservation_attempted = True
        print(worker("src/native-cli-db-smoke.ts", "reserve"), flush=True)
    reservation_acquired = True
    require(not listeners(), "Unexpected ComfyUI listener after reservation")

    # Verify both invalid-token paths before any provider is started. No
    # retry or inference can occur in these negative tests.
    invalid_tokens = (None, str(uuid.uuid4()))
    for invalid in invalid_tokens:
        require(invalid != token, "Unexpected duplicate random token")
        invalid_env = dict(client_env)
        if invalid is None:
            invalid_env.pop("FP_NATIVE_WORKLOAD_TOKEN")
        else:
            invalid_env["FP_NATIVE_WORKLOAD_TOKEN"] = invalid
        result = subprocess.run(
            ["pnpm", "--filter", "@framepilot/worker", "exec", "tsx",
             "src/native-illustration-cli.ts", "generate", str(out / "prompt.json")],
            cwd=ROOT, env=invalid_env, stdin=subprocess.DEVNULL,
            capture_output=True, text=True, timeout=30,
        )
        require(result.returncode == 1 and
                "Native illustration command failed." in result.stderr and
                "Verifying local checkpoint bytes." not in result.stdout,
                "Invalid reservation token did not fail before checkpoint/provider work")
    if operator_mode:
        wrong_owner = out / "operator-wrong-owner.json"
        wrong_record = dict(owner_record, token=str(uuid.uuid4()))
        require(wrong_record["token"] != token, "Unexpected duplicate random token")
        with wrong_owner.open("x") as handle:
            json.dump(wrong_record, handle)
            handle.write("\n")
        def refuse_operator(args, env):
            result = subprocess.run(
                ["pnpm", "--filter", "@framepilot/worker", "exec", "tsx",
                 "src/native-illustration-cli.ts", *args],
                cwd=ROOT, env=env, stdin=subprocess.DEVNULL,
                capture_output=True, text=True, timeout=30,
            )
            require(result.returncode == 1 and
                    "Native illustration command failed." in result.stderr and
                    "Verifying local checkpoint bytes." not in result.stdout,
                    "Invalid ownership record did not fail before provider work")
        refuse_operator(["generate", str(out / "prompt.json"), str(wrong_owner)],
                        operator_env())
        refuse_operator(["generate", str(out / "prompt.json"),
                         str(out / "missing-owner.json")], operator_env())
        mixed = dict(operator_env(), FP_NATIVE_WORKLOAD_TOKEN=token)
        refuse_operator(["generate", str(out / "prompt.json"), str(owner_path)], mixed)
        disabled = dict(operator_env(), FP_NATIVE_OPERATOR_ENABLED="0")
        refuse_operator(["generate", str(out / "prompt.json"), str(owner_path)], disabled)
        require(owner_path.read_bytes() == owner_bytes,
                "Ownership record changed during negative checks")
        operator_negative_checks = True
        print("PASS: wrong/missing owner record, mixed token and disabled operator refused",
              flush=True)
    require(not listeners() and not list((out / "data").iterdir()),
            "Invalid-token test changed native media state")
    rejected_invalid_tokens = True
    print("PASS: missing and incorrect native tokens rejected before provider startup",
          flush=True)

    # Submit one private queue job only after acquiring the reservation.
    # A separate process executes the real Worker loop with a deterministic
    # test handler, not a production media handler.
    probe_job = json.loads(worker("src/native-cli-db-smoke.ts", "create-probe"))
    probe_id = probe_job["jobId"]
    require(re.fullmatch(r"[a-f0-9-]{36}", probe_id), "Invalid private probe ID")
    save(out / "probe-job.json", probe_job)
    client_env["FP036_NATIVE_PROBE_JOB_ID"] = probe_id
    probe_env = {
        key: value for key, value in client_env.items()
        if key not in ("FP_NATIVE_WORKLOAD_TOKEN", "FP_NATIVE_COMFY_ORIGIN",
                       "FP_NATIVE_CHECKPOINT_PATH", "FP_NATIVE_CHECKPOINT_SHA256",
                       "FP_NATIVE_CHECKPOINT_LICENSE")
    }
    with (out / "probe-worker.log").open("w") as probe_log:
        probe = subprocess.Popen(
            ["pnpm", "--filter", "@framepilot/worker", "exec", "tsx",
             "src/native-cli-db-smoke.ts", "run-probe", probe_id],
            cwd=ROOT, env=probe_env, stdin=subprocess.DEVNULL,
            stdout=probe_log, stderr=subprocess.STDOUT, start_new_session=True,
        )
    save(out / "probe-process.json", {"processGroup": probe.pid})
    deadline = time.monotonic() + 30
    while not (out / "probe-blocked.json").is_file():
        require(probe.poll() is None, "Private managed worker exited before deferral")
        require(time.monotonic() < deadline, "Private managed worker deferral timed out")
        time.sleep(0.1)
    blocked = json.loads((out / "probe-blocked.json").read_text())
    require(blocked == {"jobId": probe_id, "status": "queued", "attempt": 0,
                        "handlerCalls": 0, "blockedPolls": 1},
            "Unexpected worker deferral evidence")

    def assert_probe_deferred():
        require(probe.poll() is None, "Managed worker exited while reserved")
        report = json.loads(worker("src/native-cli-db-smoke.ts", "probe-status", probe_id))
        require(report == {"jobId": probe_id, "status": "queued", "attempt": 0,
                           "progress": 0, "reservations": 1},
                "Managed worker claimed a reserved workload")
        return report

    save(out / "probe-before-native.json", assert_probe_deferred())
    managed_worker_deferred = True
    print("PASS: real managed Worker process deferred before native startup",
          flush=True)
    pre_generation = resources()
    require(pre_generation["memoryFreePercent"] >= 25
            and pre_generation["swapUsedMiB"] <= swap_limit
            and pre_generation["diskFreeGiB"] >= 18,
            "Memory gate failed after managed worker startup")

    if retention_test:
        # A socket-only fixture, not ComfyUI or a model runtime. It accepts
        # no application requests and serves no files. The actual supervisor
        # owns its process group and exercises the normal failure cleanup.
        with (out / "synthetic-provider.log").open("w") as log:
            server = subprocess.Popen(
                [sys.executable, "-I", "-B", "-c",
                 "import socket,time; s=socket.socket(); "
                 "s.bind(('127.0.0.1',8188)); s.listen(1); time.sleep(120)"],
                cwd=out, env={"PATH": os.environ["PATH"]},
                stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                start_new_session=True,
            )
        save(out / "provider-process.json", {"processGroup": server.pid})
        deadline = time.monotonic() + 10
        while not listeners():
            require(server.poll() is None, "Synthetic listener exited")
            require(time.monotonic() < deadline, "Synthetic listener startup timed out")
            time.sleep(0.1)
        raw_listener = listener_output()
        verify_listener(raw_listener, server.pid)
        (out / "listener-startup.txt").write_text(raw_listener)
        save(out / "probe-before-injected-failure.json", assert_probe_deferred())
        synthetic_failure_injected = True
        raise RuntimeError("Intentional synthetic native supervisor failure.")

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
        save(out / "provider-process.json", {"processGroup": server.pid})
        deadline = time.monotonic() + 180
        while True:
            require(server.poll() is None, "ComfyUI exited during startup")
            require(probe.poll() is None, "Managed worker exited during provider startup")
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
        print(worker("src/native-cli-db-smoke.ts", "confirm-reservation"), flush=True)
        save(out / "probe-before-generation.json", assert_probe_deferred())
        save(out / "system-stats-before.json", stats)
        print("PASS: native ComfyUI MPS, exact checkpoint, loopback and idle queue",
              flush=True)
        generation_args = ["generate", str(out / "prompt.json")]
        generation_env = client_env
        if operator_mode:
            generation_args.append(str(owner_path))
            generation_env = operator_env()
            require("FP_NATIVE_WORKLOAD_TOKEN" not in generation_env,
                    "Operator generation inherited token")
            require(owner_path.read_bytes() == owner_bytes,
                    "Ownership record changed before generation")
        with (out / "native-cli.log").open("w") as client_log:
            client = subprocess.Popen(
                ["pnpm", "--filter", "@framepilot/worker", "exec", "tsx",
                 "src/native-illustration-cli.ts", *generation_args],
                cwd=ROOT, env=generation_env, stdin=subprocess.DEVNULL,
                stdout=client_log, stderr=subprocess.STDOUT, start_new_session=True,
            )
            save(out / "client-process.json", {"processGroup": client.pid})
            deadline = time.monotonic() + 420
            while client.poll() is None:
                require(server.poll() is None, "ComfyUI exited during generation")
                require(probe.poll() is None, "Managed worker exited during generation")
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
            require(client.returncode == 0, "Native CLI failed; see native-cli.log")
        print((out / "native-cli.log").read_text(), flush=True)
        idle()
        save(out / "system-stats-after.json", get_json("/system_stats"))
        records = [json.loads(line) for line in
                   (out / "native-cli.log").read_text().splitlines()
                   if line.startswith("{")]
        require([r["status"] for r in records] == ["receipt-persisted", "registered"],
                "Unexpected native CLI receipt/registration output")
        asset_id = records[0]["assetId"]
        require(re.fullmatch(r"[a-f0-9-]{36}", asset_id), "Invalid generated ID")
        receipt = json.loads((out / "data/assets" / asset_id / "generation.json").read_text())
        require(records[1]["asset"] == receipt["asset"] and
                records[0]["sha256"] == receipt["asset"]["sha256"],
                "Native CLI output differs from persisted receipt")
        asset = receipt["asset"]
        evidence = receipt["evidence"]
        require(asset["kind"] == "image" and asset["width"] == asset["height"] == 512,
                "Unexpected generated asset dimensions")
        require(evidence["declaredCheckpointSha256"] == MODEL_HASH and
                evidence["seed"] == request["seed"] and
                evidence["promptSha256"] == hashlib.sha256(request["prompt"].encode()).hexdigest(),
                "Unexpected generation evidence")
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
        require(not (out / "data/.native-illustration.lock").exists(),
                "Generation lock not released")
        first = worker("src/native-cli-db-smoke.ts", "verify", asset_id)
        save(out / "registration-before.json", json.loads(first))
        registered = True
        if operator_mode:
            require(owner_path.read_bytes() == owner_bytes,
                    "Ownership record changed during generation")
            operator_generated = True
        save(out / "probe-after-generation.json", assert_probe_deferred())
        print(worker("src/native-cli-db-smoke.ts", "confirm-reservation"), flush=True)
        stop(client)
        stop(server)
        require(not group_exists(client) and not group_exists(server),
                "Native process groups not stopped")
        release_listener = listener_output()
        (out / "listener-before-release.txt").write_text(release_listener)
        require(not parse_listeners(release_listener),
                "ComfyUI not stopped before reservation release")
        save(out / "probe-before-release.json", assert_probe_deferred())
        require(not listeners(), "Unexpected provider listener before release")
        if operator_mode:
            released = json.loads(worker("src/native-illustration-cli.ts", "release",
                                         str(owner_path), "--confirm-native-stopped",
                                         env=operator_env()))
            require(released == {"status": "native-reservation-released"},
                    "Unexpected operator release output")
            require(owner_path.read_bytes() == owner_bytes,
                    "Ownership record changed during release")
            operator_released = True
            print("PASS: actual operator CLI released exact ownership after shutdown",
                  flush=True)
        else:
            client_env["FP036_NATIVE_SHUTDOWN_CONFIRMED"] = "1"
            print(worker("src/native-cli-db-smoke.ts", "release"), flush=True)
            client_env.pop("FP036_NATIVE_SHUTDOWN_CONFIRMED")
        reservation_released = True
        client_env.pop("FP_NATIVE_WORKLOAD_TOKEN")
        server = None
        client = None
        require(probe.wait(timeout=30) == 0, "Private managed worker did not resume")
        stop(probe)
        probe = None
        probe_result = json.loads((out / "probe-worker.log").read_text().strip())
        require(probe_result["jobId"] == probe_id and
                probe_result["status"] == "completed" and
                probe_result["attempt"] == 1 and probe_result["progress"] == 100 and
                probe_result["handlerCalls"] == 1 and probe_result["blockedPolls"] >= 1,
                "Unexpected managed worker completion")
        final_probe = json.loads(
            worker("src/native-cli-db-smoke.ts", "probe-status", probe_id))
        require(final_probe == {"jobId": probe_id, "status": "completed", "attempt": 1,
                                "progress": 100, "reservations": 0},
                "Managed worker completion or release not persisted")
        save(out / "probe-after-release.json", final_probe)
        save(out / "probe-outcome.json", probe_result)
        managed_worker_resumed = True
        print("PASS: real managed Worker claimed exactly once after native shutdown "
              "and reservation release", flush=True)
        for key in ("FP_NATIVE_COMFY_ORIGIN", "FP_NATIVE_CHECKPOINT_PATH",
                    "FP_NATIVE_CHECKPOINT_SHA256", "FP_NATIVE_CHECKPOINT_LICENSE"):
            client_env.pop(key)
        recovery = worker("src/native-illustration-cli.ts", "register",
                          asset_id, asset["sha256"])
        (out / "recovery.log").write_text(recovery + "\n")
        require(json.loads(recovery) == records[1],
                "Recovery returned different registered identity")
        second = worker("src/native-cli-db-smoke.ts", "verify", asset_id)
        save(out / "registration-after.json", json.loads(second))
        require(json.loads(first) == json.loads(second),
                "Registration recovery changed row or discovery")
        require(not listeners(), "Unexpected native listener after recovery")
        recovered = True
        print("PASS: real discovery and unchanged registration recovery with ComfyUI stopped",
              flush=True)
except BaseException as error:
    failure = error
    print("BENCHMARK FAILED:", error, flush=True)
finally:
    cleanup = []
    for process in (probe, client, server):
        try:
            stop(process)
        except BaseException as error:
            cleanup.append(str(error))
    try:
        owned_groups_stopped = not any(group_exists(p) for p in (probe, client, server))
        require(owned_groups_stopped, "Owned process group still alive")
    except BaseException as error:
        cleanup.append(str(error))
    if reservation_attempted and not reservation_released:
        # Even if the owned processes appear stopped, never turn an ambiguous
        # acquisition or execution into an implicit release. Keep the private
        # database and evidence for explicit operator inspection.
        cleanup.append("Unresolved native reservation; disposable database retained.")
        save(out / "retained-database.json", {"container": container, "label": label})
    elif not cleanup:
        try:
            database_cleanup()
        except BaseException as error:
            cleanup.append(str(error))
    else:
        cleanup.append("Disposable database retained after process cleanup failure.")
        save(out / "retained-database.json", {"container": container, "label": label})
    try:
        final_listener = listener_output()
        (out / "listener-after.txt").write_text(final_listener)
        require(not parse_listeners(final_listener), "Port 8188 still has a listener")
        after = production()
        save(out / "production-after.json", after)
        require(after == baseline, "Production identity or database fingerprint changed")
        if not retention_test:
            require(digest(MODEL_PATH) == MODEL_HASH, "Checkpoint changed")
            require(not run("git", "-C", SOURCE, "status", "--porcelain", "--untracked-files=no"),
                    "ComfyUI tracked source changed")
        require(not run("git", "status", "--short"), "Working tree changed")
        save(out / "resources-after.json", resources())
    except BaseException as error:
        cleanup.append(str(error))
    save(out / "outcome.json", {
        "passed": failure is None and not cleanup,
        "syntheticRetentionTest": retention_test,
        "operatorMode": operator_mode,
        "operatorAcquired": operator_acquired,
        "operatorNegativeChecks": operator_negative_checks,
        "operatorGeneratedWithOwnerFile": operator_generated,
        "operatorReleased": operator_released,
        "syntheticFailureInjected": synthetic_failure_injected,
        "ownedProcessGroupsStopped": owned_groups_stopped,
        "failure": str(failure) if failure else None,
        "cleanupErrors": cleanup,
        "samples": len(samples),
        "generationElapsedMs": receipt["evidence"]["elapsedMs"] if receipt else None,
        "registeredAndDiscovered": registered,
        "recoveredWithoutInference": recovered,
        "reservationAttempted": reservation_attempted,
        "reservationAcquired": reservation_acquired,
        "reservationReleasedAfterShutdown": reservation_released,
        "invalidTokensRejectedBeforeProvider": rejected_invalid_tokens,
        "managedWorkerDeferred": managed_worker_deferred,
        "managedWorkerResumed": managed_worker_resumed,
        "livePublicationQualified": False,
        "productionDeploymentAuthorized": False,
    })
    with (out / "SHA256SUMS").open("w") as manifest:
        for path in sorted(out.rglob("*")):
            if path.name != "SHA256SUMS" and path.is_file() and not path.is_symlink():
                manifest.write(f"{digest(path)}  {path.relative_to(out)}\n")
    print("Evidence directory:", out, flush=True)
    if cleanup:
        print("Cleanup/verification errors:", cleanup, flush=True)

if retention_test:
    # A passing retention exercise is still a failed native operation.
    # Explicit fixture inspection/retirement is a separate operator action.
    require(synthetic_failure_injected and reservation_acquired
            and not reservation_released and managed_worker_deferred
            and owned_groups_stopped and receipt is None
            and cleanup == ["Unresolved native reservation; disposable database retained."]
            and str(failure) == "Intentional synthetic native supervisor failure.",
            "Unexpected retention exercise outcome")
    print("FP-036 EXPECTED FAILURE RETAINED; INSPECT PRIVATE DATABASE", flush=True)
    raise SystemExit(42)
if failure is not None or cleanup:
    raise SystemExit(1)
if operator_mode:
    require(operator_acquired and operator_negative_checks and operator_generated
            and operator_released and managed_worker_resumed and recovered,
            "Incomplete real operator qualification")
    print("FP-036 REAL FILE-BASED OPERATOR LIFECYCLE VERIFIED")
print("FP-036 REAL NATIVE CLI GENERATION AND REGISTRATION VERIFIED")
print("Production identities and nine-table fingerprints unchanged.")
print("Native service stopped; private reservation released. No deployment authorized.")
