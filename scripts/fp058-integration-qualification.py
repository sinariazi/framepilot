#!/usr/bin/env python3
"""FP-058 actual worker, private PostgreSQL, real Studio API and native export qualification."""
import importlib.util
import json
import os
import secrets
import signal
import socket
import urllib.request
import subprocess
import tempfile
import time
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "binding", ROOT / "scripts/fp038-brand-binding.py")
binding = importlib.util.module_from_spec(spec)
spec.loader.exec_module(binding)
run, require, save = binding.run, binding.require, binding.save
LABEL = "framepilot.fp058.integration"
PRIOR = ROOT / "tmp/fp058-live-9_ayshmr"
PRIOR_HASH = "95687cb773bb542e1b992098ced5f1b65d4ed8d9c3ed14c14865085129c2643f"


def main():
    require(run("uname", "-m") == "arm64"
            and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected environment")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected clean main")
    require(binding.r.digest(PRIOR / "SHA256SUMS") == PRIOR_HASH, "Prior evidence changed")
    subprocess.run(["shasum", "-a", "256", "-c", "SHA256SUMS"], cwd=PRIOR,
                   stdin=subprocess.DEVNULL, check=True, timeout=120)
    require(json.loads((PRIOR / "outcome.json").read_text())["passed"] is True,
            "Prior technical qualification not accepted")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 3101))
    binding.build.fixture_clear()
    binding.build.resources(20)
    before = binding.fingerprint()
    require(before == json.loads((PRIOR / "production-after.json").read_text()),
            "Production baseline changed")
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
            and not run("docker", "network", "ls", "-q", "--filter",
                        "label=" + LABEL), "Existing qualification fixture")
    out = Path(tempfile.mkdtemp(prefix="fp058-integration-", dir=ROOT / "tmp"))
    save(out / "production-before.json", before)
    print("Evidence directory:", out, flush=True)
    generated = ROOT / "apps/studio/next-env.d.ts"
    original = generated.read_bytes()
    checks = {"priorEvidence": True}
    server = None
    server_log = None
    failure = None
    cid = net = None
    nonce = secrets.token_hex(8)
    role = "fp058_" + nonce
    name = "fp058-integration-" + nonce
    password = secrets.token_hex(24)
    production_ids = [before["production"][k][0] for k in ("db", "studio", "worker")]

    def owned():
        obj = binding.old.info(cid)
        require(obj["Id"] == cid and cid not in production_ids
                and obj["Image"] == binding.old.pre.POSTGRES
                and obj["Config"]["Labels"].get(LABEL) == nonce
                and obj["Name"] == "/" + name, "Private container identity changed")
        return obj

    try:
        net = run("docker", "network", "create", "--driver", "bridge",
                  "--label", LABEL + "=" + nonce, name)
        proc = subprocess.run(
            ["docker", "create", "--pull=never", "--name", name,
             "--label", LABEL + "=" + nonce, "--network", net,
             "--memory", "512m", "--publish", "127.0.0.1::5432",
             "--env", "POSTGRES_USER=" + role, "--env", "POSTGRES_DB=" + role,
             "--env", "POSTGRES_PASSWORD", binding.old.pre.POSTGRES],
            cwd=ROOT, env=dict(os.environ, POSTGRES_PASSWORD=password),
            stdin=subprocess.DEVNULL, capture_output=True, timeout=60, check=True)
        cid = proc.stdout.decode().strip()
        obj = owned()
        mounts = binding.old.info(before["production"]["db"][0])["Mounts"]
        require(len(obj["Mounts"]) == 1
                and obj["Mounts"][0]["Type"] == "volume"
                and obj["Mounts"][0]["Destination"] == "/var/lib/postgresql/data"
                and obj["Mounts"][0]["Name"] not in [m.get("Name") for m in mounts]
                and not obj["HostConfig"]["Privileged"], "Unsafe database mount")
        run("docker", "start", cid)
        obj = owned()
        ports = obj["NetworkSettings"]["Ports"]["5432/tcp"]
        require(len(ports) == 1 and ports[0]["HostIp"] == "127.0.0.1"
                and int(ports[0]["HostPort"]) > 1024
                and ports[0]["HostPort"] != "5433"
                and set(obj["NetworkSettings"]["Networks"]) == {name},
                "Unsafe database exposure")
        deadline = time.monotonic() + 60
        while True:
            result = subprocess.run(
                ["docker", "exec", cid, "pg_isready", "-h", "127.0.0.1",
                 "-U", role, "-d", role], capture_output=True, timeout=10)
            if result.returncode == 0:
                break
            require(time.monotonic() < deadline, "Database startup timeout")
            time.sleep(1)
        require(binding.r.sql(cid, role, "SELECT count(*) FROM pg_tables "
                             "WHERE schemaname='public'") == "0",
                "Private database not empty")
        url = f"postgresql://{role}:{password}@127.0.0.1:{ports[0]['HostPort']}/{role}"
        env = dict(os.environ, FP058_TEST_ROLE=role, FP058_DATABASE_URL=url,
                   FP058_TARGET=str(out), DATABASE_URL=url,
                   FRAMEPILOT_DATA_DIR=str(out / "data"),
                   OLLAMA_BASE_URL="http://127.0.0.1:11434", OLLAMA_MODEL="qwen3:4b",
                   FRAMEPILOT_ALLOW_REMOTE_OLLAMA="0", FRAMEPILOT_ALLOW_HOST_OLLAMA="0",
                   FRAMEPILOT_INFERENCE_CONCURRENCY="1", FRAMEPILOT_RENDER_CONCURRENCY="1",
                   FRAMEPILOT_INFERENCE_TIMEOUT_MS="300000", NEXT_TELEMETRY_DISABLED="1")

        def execute(label, args, timeout):
            print("=== " + label + " ===", flush=True)
            with (out / (label + ".log")).open("xb") as stream:
                child = subprocess.Popen(args, cwd=ROOT, env=env, stdin=subprocess.DEVNULL,
                                         stdout=stream, stderr=subprocess.STDOUT,
                                         start_new_session=True)
                try:
                    code = child.wait(timeout=timeout)
                except BaseException:
                    try:
                        os.killpg(child.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    child.wait(timeout=30)
                    raise
            require(code == 0, label + " failed; inspect private evidence log")
            checks[label] = True

        cli = ["pnpm", "--filter", "@framepilot/worker", "exec", "tsx",
               "src/measured-choreography-smoke.ts"]
        execute("actualWorkerPreparationAndRegeneration", cli + ["prepare"], 1800)
        server_log = (out / "studio.log").open("xb")
        server = subprocess.Popen(
            ["pnpm", "--filter", "@framepilot/studio", "exec", "next", "dev",
             "--hostname", "127.0.0.1", "--port", "3101"],
            cwd=ROOT, env=env, stdin=subprocess.DEVNULL, stdout=server_log,
            stderr=subprocess.STDOUT, start_new_session=True)
        deadline = time.monotonic() + 120
        while True:
            require(server.poll() is None and time.monotonic() < deadline,
                    "Private Studio startup failed")
            try:
                with urllib.request.urlopen("http://127.0.0.1:3101/projects", timeout=5) as response:
                    if response.status == 200:
                        break
            except OSError:
                time.sleep(1)
        execute("actualStudioBrowser", ["node", "scripts/fp058-integration-browser.mjs"], 600)
        execute("databasePersistence", cli + ["verify"], 180)
        for case in ("agent", "distributed"):
            directory = out / case
            props = directory / "render-props.json"
            manifest = json.loads(props.read_text())["manifest"]
            video = directory / "video.mp4"
            execute(case + "NativeRender", [
                "pnpm", "--filter", "@framepilot/video", "exec", "remotion", "render",
                "src/entry.ts", "FramePilot", str(video), "--props=" + str(props),
                "--public-dir=" + str(directory / "public"), "--codec=h264",
                "--audio-codec=aac", "--pixel-format=yuv420p", "--concurrency=1",
                "--disallow-parallel-encoding"], 900)
            probe = json.loads(run("ffprobe", "-v", "error", "-show_entries",
                "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames:format=duration",
                "-of", "json", str(video)))
            visual = next(s for s in probe["streams"] if s["codec_type"] == "video")
            audio = next(s for s in probe["streams"] if s["codec_type"] == "audio")
            require(len(probe["streams"]) == 2 and visual["codec_name"] == "h264"
                    and audio["codec_name"] == "aac"
                    and visual["width"] == manifest["format"]["width"]
                    and visual["height"] == manifest["format"]["height"]
                    and visual["avg_frame_rate"] == str(manifest["format"]["fps"]) + "/1"
                    and int(visual["nb_frames"]) == manifest["durationInFrames"]
                    and abs(float(probe["format"]["duration"]) -
                            manifest["durationInFrames"] / manifest["format"]["fps"]) <= .12,
                    "Frozen render metadata mismatch")
            save(directory / "ffprobe.json", probe)
            execute(case + "FullDecode", ["ffmpeg", "-nostdin", "-v", "error", "-xerror",
                "-i", str(video), "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-"], 180)
    except BaseException as error:
        failure = type(error).__name__ + ": " + str(error)
        print("Qualification interrupted:", failure, flush=True)
    finally:
        try:
            if server:
                try:
                    os.killpg(server.pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
                try:
                    server.wait(timeout=15)
                except subprocess.TimeoutExpired:
                    os.killpg(server.pid, signal.SIGKILL)
                    server.wait(timeout=15)
            if server_log:
                server_log.close()
            if cid:
                owned()
                run("docker", "rm", "-fv", cid)
            if net:
                obj = json.loads(run("docker", "network", "inspect", net))[0]
                require(obj["Id"] == net and obj["Labels"].get(LABEL) == nonce
                        and not obj.get("Containers"), "Unsafe network removal")
                run("docker", "network", "rm", net)
            checks["fixtureCleanup"] = True
            if generated.read_bytes() != original:
                require(run("git", "diff", "--name-only") == "apps/studio/next-env.d.ts",
                        "Unexpected source changes")
                generated.write_bytes(original)
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == head, "Source changed")
            require(run("git", "rev-parse", "origin/main") == head, "Remote source changed")
            checks["sourcePreserved"] = True
            after = binding.fingerprint()
            save(out / "production-after.json", after)
            require(after == before, "Production fingerprint changed")
            snap = after["production"]
            binding.old.wait_ready(snap["studio"][0], snap["worker"][0])
            binding.old.health()
            binding.build.fixture_clear()
            checks["productionUnchanged"] = True
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        passed = failure is None and len(checks) == 11 and all(checks.values())
        outcome = {"task": "FP-058", "commit": head, "passed": passed,
                   "failure": failure, "checks": checks,
                   "actualWorkerMediaPreparation": bool(checks.get("actualWorkerPreparationAndRegeneration")),
                   "actualBrowserToDatabase": bool(checks.get("databasePersistence")),
                   "nativeFrozenManifestExports": bool(checks.get("agentFullDecode") and checks.get("distributedFullDecode")),
                   "standardWorkerPublicationCertified": False,
                   "midInferenceCancellationCertified": False,
                   "brandedWorkerPublicationCertified": False,
                   "productionDeploymentPerformed": False}
        save(out / "outcome.json", outcome)
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.rglob("*")):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(binding.r.digest(path) + "  " + str(path.relative_to(out)) + "\n")
        print(json.dumps(outcome, indent=2), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", binding.r.digest(out / "SHA256SUMS"), flush=True)
        if passed:
            print("FP-058 INTEGRATED WORKER DATABASE BROWSER AND NATIVE EXPORT QUALIFICATION PASSED", flush=True)
        else:
            raise SystemExit(1)


if __name__ == "__main__":
    main()
