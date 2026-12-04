#!/usr/bin/env python3
"""Exercise exact FP-037 patched images against a disposable mixed-scene workflow."""
import hashlib
import importlib.util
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
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
spec = importlib.util.spec_from_file_location(
    "patched_security", ROOT / "scripts/fp037-patched-security.py")
security = importlib.util.module_from_spec(spec)
spec.loader.exec_module(security)
build = security.build
run, require, save, inspect = build.run, build.require, build.save, build.inspect
SECURITY = ROOT / "tmp/fp037/patched-security-resume-cuqbivw1"
NATIVE = ROOT / "tmp/fp036/native-cli-verification-feany6f6"
ORIGIN = "http://127.0.0.1:3102"


def read(path):
    return json.loads(path.read_text())


def verified_manifest(directory):
    seen = set()
    for line in (directory / "SHA256SUMS").read_text().splitlines():
        digest, name = line.split("  ", 1)
        path = directory / name
        require(not Path(name).is_absolute() and ".." not in Path(name).parts
                and name not in seen and path.is_file() and not path.is_symlink()
                and path.resolve().is_relative_to(directory.resolve()),
                "Unsafe evidence manifest")
        require(hashlib.sha256(path.read_bytes()).hexdigest() == digest,
                "Evidence checksum mismatch: " + name)
        seen.add(name)
    require({"outcome.json", "production-before.json", "production-after.json"}.issubset(seen),
            "Incomplete evidence")
    return len(seen)


def port_clear():
    result = subprocess.run(["lsof", "-nP", "-iTCP:3102", "-sTCP:LISTEN"],
                            stdin=subprocess.DEVNULL, capture_output=True, timeout=10)
    require(result.returncode == 1 and not result.stdout and not result.stderr,
            "Test Studio port is occupied or inspection failed")


def http(path, status, headers=None, raw=False):
    request = urllib.request.Request(ORIGIN + path, headers=headers or {})
    try:
        response = urllib.request.urlopen(request, timeout=10)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        require(response.status == status, "Unexpected HTTP status: " + path)
        body = response.read()
        return body if raw else json.loads(body)


def main():
    require(len(sys.argv) == 2 and sys.argv[1] in ("landscape", "portrait"),
            "Usage: fp037-compiled-runtime.py landscape|portrait")
    orientation = sys.argv[1]
    width, height = (1920, 1080) if orientation == "landscape" else (1080, 1920)
    require(run("uname", "-m") == "arm64", "Expected Apple Silicon")
    require(run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain")
            and run("git", "rev-parse", "HEAD") == run("git", "rev-parse", "origin/main"),
            "Expected synchronized clean main")
    require(run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Expected local Docker Desktop")
    checkout = run("git", "rev-parse", "HEAD")
    require(not run("git", "diff", "--name-only", build.SOURCE, checkout, "--",
                    "apps", "packages", "examples", "Dockerfile", ".dockerignore",
                    "compose.yaml", "package.json", "pnpm-lock.yaml",
                    "pnpm-workspace.yaml", ".npmrc"), "Runtime source changed")
    baseline = build.recovery.production_snapshot()
    candidates = security.verify_source(baseline)
    build.accepted_evidence(baseline)
    binding = build.verified_manifest(SECURITY, 9)
    build.verified_manifest(NATIVE, 94)
    reviewed = read(SECURITY / "outcome.json")
    require(all(reviewed[k] is True for k in (
                "passed", "retainedSecurityEvidenceVerified", "targetedFixesScannerVerified",
                "resourceGatePassed", "productionUnchanged"))
            and reviewed["candidateImages"] == security.EXPECTED
            and reviewed["sourceCommit"] == build.SOURCE
            and all(reviewed[k] is False for k in (
                "rescanned", "riskDispositionApproved", "productionDeploymentAuthorized",
                "liveCompiledRuntimeQualified", "productionCutoverPerformed", "additionalInference")),
            "Retained security qualification not accepted")
    require(baseline == read(SECURITY / "production-before.json")
            == read(SECURITY / "production-after.json"), "Production baseline mismatch")
    build.fixture_clear()
    security.scout_idle()
    port_clear()
    build.resources(25)
    out = Path(tempfile.mkdtemp(prefix="compiled-" + orientation + "-", dir=ROOT / "tmp/fp037"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", baseline)
    save(out / "security-binding.json", binding)
    nonce = secrets.token_hex(8)
    role = "fp037_" + nonce
    label_key = "framepilot.fp037.compiled"
    label = label_key + "=" + nonce
    network_name = "fp037-compiled-" + nonce
    network = None
    containers = {}
    browser = None
    failure = None
    result = None
    samples = []
    owner = out / "operator-owner.json"
    reserved = released = False
    data = out / "data"
    data.mkdir()
    (out / "temp").mkdir()
    password = secrets.token_hex(24)
    host_env = None
    app_env = None

    def info(cid):
        return json.loads(run("docker", "inspect", cid))[0]

    def owned(cid):
        require(cid not in [baseline[k][0] for k in ("db", "studio", "worker")],
                "Production container refused")
        obj = info(cid)
        require(obj["Id"] == cid and obj["Config"]["Labels"].get(label_key) == nonce,
                "Disposable container ownership mismatch")
        return obj

    def start(kind, image, args, env, keys):
        require(kind not in containers, "Duplicate disposable role")
        command = ["docker", "run", "--detach", "--pull=never",
                   "--name", network_name + "-" + kind, "--label", label,
                   "--network", network_name, *args]
        for key in keys:
            command += ["--env", key]
        command.append(image)
        proc = subprocess.run(command, cwd=ROOT, env=dict(os.environ, **env),
                              stdin=subprocess.DEVNULL, capture_output=True,
                              text=True, timeout=90)
        require(proc.returncode == 0, "Disposable container start failed: " + kind)
        cid = proc.stdout.strip()
        require(re.fullmatch(r"[a-f0-9]{64}", cid), "Invalid disposable container ID")
        containers[kind] = cid
        obj = owned(cid)
        require(obj["Image"] == image and set(obj["NetworkSettings"]["Networks"]) == {network_name},
                "Disposable image or network mismatch")
        return cid

    def stop(kind):
        cid = containers[kind]
        obj = owned(cid)
        (out / (kind + ".log")).write_text(run("docker", "logs", cid, timeout=30))
        require(all(m["Type"] == "bind" and Path(m["Source"]).resolve() == data.resolve()
                    or m["Type"] == "bind" and m["RW"] is False and
                    Path(m["Source"]).resolve() in model_paths
                    or kind == "db" and m["Type"] == "volume"
                    and m["Destination"] == "/var/lib/postgresql/data"
                    for m in obj["Mounts"]), "Unexpected disposable mount")
        if kind == "db":
            require(len(obj["Mounts"]) == 1, "Unexpected private database mounts")
            volume = obj["Mounts"][0]
            require(volume["Type"] == "volume"
                    and re.fullmatch(r"[a-f0-9]{64}", volume["Name"]),
                    "Expected exclusive anonymous database volume")
            require(run("docker", "ps", "-aq", "--no-trunc", "--filter",
                        "volume=" + volume["Name"]) == cid,
                    "Database volume is not exclusive")
        if obj["State"]["Running"]:
            run("docker", "stop", "--time", "45" if kind == "worker" else "10",
                cid, timeout=70)
        args = ["docker", "rm"]
        if kind == "db":
            args.append("-v")
        run(*args, cid, timeout=90)
        del containers[kind]

    def sql(query):
        require(owned(containers["db"])["State"]["Running"], "Private database stopped")
        return run("docker", "exec", containers["db"], "psql", "-X", "-q", "-A", "-t",
                   "-U", role, "-d", role, "-v", "ON_ERROR_STOP=1", "-c", query)

    def cli(*args):
        process = subprocess.run(["pnpm", "--filter", "@framepilot/worker", "exec", "tsx",
                                  "src/native-illustration-cli.ts", *args],
                                 cwd=ROOT, env=host_env, stdin=subprocess.DEVNULL,
                                 capture_output=True, text=True, timeout=30)
        require(process.returncode == 0, "Private native operator command failed")
        return json.loads(process.stdout)

    def queue():
        return json.loads(sql("""BEGIN READ ONLY;
SELECT json_build_object('database',current_database(),'role',current_user,
'migrations',(SELECT json_agg(version ORDER BY version) FROM framepilot_migrations),
'reservations',(SELECT count(*) FROM native_workload_reservation),
'jobs',(SELECT coalesce(json_agg(json_build_object('id',id,'status',status,
'attempt',attempt,'progress',progress) ORDER BY id),'[]'::json)
FROM jobs WHERE input->>'kind'='render'),
'activeJobs',(SELECT count(*) FROM jobs WHERE status IN ('queued','running')),
'manifests',(SELECT count(*) FROM frozen_manifests),
'exports',(SELECT count(*) FROM exports),
'renderAttempts',(SELECT count(*) FROM render_attempts)); COMMIT;"""))

    model_paths = {
        (ROOT / p).resolve() for p in ("models/kokoro/kokoro-v1.0.onnx",
        "models/kokoro/voices-v1.0.bin", "models/whisper/ggml-base.en.bin")
    }

    def app(kind, enabled):
        service = "worker" if kind == "worker" else "studio"
        opts = ["--init", "--memory", "6g" if service == "worker" else "2g",
                "--mount", f"type=bind,src={data},dst=/app/data"]
        for path in sorted(model_paths):
            require(path.is_file() and path.is_relative_to(ROOT / "models"),
                    "Missing local speech model")
            dest = "/app/" + str(path.relative_to(ROOT))
            opts += ["--mount", f"type=bind,src={path},dst={dest},readonly"]
        if service == "worker":
            opts += ["--shm-size", "1g", "--stop-timeout", "45"]
        else:
            opts += ["--publish", "127.0.0.1:3102:3000"]
        env = dict(app_env, FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT=enabled)
        cid = start(kind, security.EXPECTED[service], opts, env, env.keys())
        obj = owned(cid)
        require(obj["Config"]["User"] == "node"
                and obj["Config"]["Cmd"] == inspect(candidates[service]["tag"])["Config"]["Cmd"],
                "Unexpected candidate user or command")
        require(obj["HostConfig"]["Memory"] == (6 if service == "worker" else 2)*2**30,
                "Candidate memory limit mismatch")
        require(len(obj["Mounts"]) == 4, "Unexpected candidate mounts")
        for mount in obj["Mounts"]:
            require(mount["Type"] == "bind" and (
                mount["Destination"] == "/app/data" and
                Path(mount["Source"]).resolve() == data.resolve() and mount["RW"]
                or Path(mount["Source"]).resolve() in model_paths and not mount["RW"]),
                "Unexpected candidate mount")
        if service == "worker":
            require(obj["HostConfig"]["ShmSize"] == 2**30
                    and not obj["HostConfig"]["PortBindings"], "Worker boundary mismatch")
        else:
            require(obj["HostConfig"]["PortBindings"] == {
                "3000/tcp": [{"HostIp": "127.0.0.1", "HostPort": "3102"}]},
                "Studio boundary mismatch")
        return cid

    def wait_studio(cid):
        deadline = time.monotonic() + 90
        while True:
            require(owned(cid)["State"]["Running"], "Candidate Studio stopped")
            try:
                request = urllib.request.urlopen(ORIGIN + "/projects", timeout=5)
                with request:
                    if request.status == 200:
                        return
            except (OSError, urllib.error.URLError):
                pass
            require(time.monotonic() < deadline, "Candidate Studio startup timeout")
            time.sleep(2)

    try:
        network = run("docker", "network", "create", "--driver", "bridge",
                      "--label", label, network_name)
        net = json.loads(run("docker", "network", "inspect", network))[0]
        require(net["Id"] == network and net["Labels"].get(label_key) == nonce
                and not net.get("Containers"), "Unexpected private network")
        db = start("db", baseline["db"][1],
                   ["--memory", "512m", "--publish", "127.0.0.1::5432",
                    "--network-alias", "qualification-db"],
                   {"POSTGRES_USER": role, "POSTGRES_DB": role,
                    "POSTGRES_PASSWORD": password},
                   ["POSTGRES_USER", "POSTGRES_DB", "POSTGRES_PASSWORD"])
        binding = run("docker", "port", db, "5432/tcp")
        match = re.fullmatch(r"127\.0\.0\.1:(\d+)", binding)
        require(match and 1024 <= int(match[1]) <= 65535 and match[1] != "5433",
                "Unsafe private database binding")
        deadline = time.monotonic() + 60
        while True:
            ready = subprocess.run(["docker", "exec", db, "pg_isready", "-h",
                                    "127.0.0.1", "-U", role, "-d", role],
                                   stdin=subprocess.DEVNULL, capture_output=True, timeout=10)
            if ready.returncode == 0:
                break
            require(time.monotonic() < deadline, "Private database startup timeout")
            time.sleep(1)
        require(sql("SELECT current_database() || '|' || current_user") == role + "|" + role,
                "Private database identity mismatch")
        require(sql("SELECT count(*) FROM pg_tables WHERE schemaname='public'") == "0",
                "Private database not empty")
        host_url = f"postgresql://{role}:{password}@127.0.0.1:{match[1]}/{role}"
        container_url = f"postgresql://{role}:{password}@qualification-db:5432/{role}"
        app_env = {
            "DATABASE_URL": container_url, "FRAMEPILOT_DATA_DIR": "/app/data",
            "OLLAMA_BASE_URL": "http://127.0.0.1:1", "OLLAMA_MODEL": "qwen3:4b",
            "FRAMEPILOT_ALLOW_HOST_OLLAMA": "0", "FRAMEPILOT_ALLOW_REMOTE_OLLAMA": "0",
            "FRAMEPILOT_CONTAINER_STUDIO": "1", "FRAMEPILOT_INFERENCE_CONCURRENCY": "1",
            "FRAMEPILOT_RENDER_CONCURRENCY": "1",
        }
        host_env = dict(app_env, PATH=os.environ["PATH"], HOME=os.environ["HOME"],
                        TMPDIR=str(out / "temp"), DATABASE_URL=host_url,
                        FRAMEPILOT_DATA_DIR=str(data), FRAMEPILOT_CONTAINER_STUDIO="0",
                        FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT="0",
                        FP037_TARGET=str(out), FP037_DATABASE_NONCE=nonce,
                        FP037_BROWSER_QUALIFICATION="1", FP037_COMPILED_QUALIFICATION="1",
                        FP037_ORIENTATION=orientation,
                        FP_NATIVE_ILLUSTRATION_ENABLED="1", FP_NATIVE_OPERATOR_ENABLED="1",
                        FP_NATIVE_DATABASE_URL=host_url, FP_NATIVE_DATA_DIR=str(data),
                        NODE_DISABLE_COMPILE_CACHE="1")
        seed = subprocess.run(["pnpm", "--filter", "@framepilot/worker", "exec", "tsx",
                               "../../scripts/fp037-mixed-seed.mjs"],
                              cwd=ROOT, env=host_env, stdin=subprocess.DEVNULL,
                              capture_output=True, text=True, timeout=60)
        (out / "seed.log").write_text(seed.stdout + seed.stderr)
        require(seed.returncode == 0, "Private fixture seeding failed")
        seed_record = read(out / "browser-seed.json")
        initial = queue()
        require(seed_record["orientation"] == orientation and seed_record["durationInFrames"] == 720
                and seed_record["sceneCount"] == 12, "Invalid mixed seed")
        require(initial["database"] == initial["role"] == role
                and initial["migrations"] == list(range(1,13))
                and initial["activeJobs"] == initial["reservations"] == 0
                and initial["manifests"] == 1, "Private seed state mismatch")
        save(out / "queue-before.json", initial)
        # Only the disposable media root is shared; original fixtures untouched.
        # Parent evidence directory stays 0700. Make seed bytes readable by node
        # on Linux and the private media root writable across the host bind.
        for path in data.rglob("*"):
            require(not path.is_symlink(), "Unexpected fixture symlink")
            path.chmod(0o755 if path.is_dir() else 0o644)
        data.chmod(0o777)
        studio_off = app("studio-disabled", "0")
        wait_studio(studio_off)
        require(http("/api/v1/capabilities/illustration-edit", 200) == {"enabled": False},
                "Disabled candidate capability mismatch")
        http("/api/v1/illustrations", 404)
        http("/api/v1/projects", 403, {"Origin": "http://evil.example"})
        stop("studio-disabled")
        port_clear()
        studio = app("studio", "1")
        wait_studio(studio)
        require(http("/api/v1/capabilities/illustration-edit", 200) == {"enabled": True},
                "Enabled candidate capability mismatch")
        http("/api/v1/projects?limit=101", 400)
        http("/api/v1/projects", 403, {"Origin": "http://evil.example"})
        http("/api/v1/projects", 403, {"Sec-Fetch-Site": "cross-site"})
        require(hashlib.sha256(http("/api/v1/assets/" + seed_record["imageId"]
                + "/illustration/" + seed_record["imageHash"], 200, raw=True)).hexdigest()
                == seed_record["imageHash"], "Candidate image bytes mismatch")
        # No provider is launched. The exact owner record is private, not printed.
        build.recovery.listener_clear()
        reserved = True
        require(cli("reserve", str(owner)) == {"status": "native-reservation-acquired"},
                "Private reservation failed")
        worker = app("worker", "0")
        deadline = time.monotonic() + 60
        while "Workflow worker ready." not in run("docker", "logs", worker):
            require(owned(worker)["State"]["Running"] and time.monotonic() < deadline,
                    "Candidate Worker startup failed")
            time.sleep(1)
        print("PASS: Real candidate Studio and Worker running.", flush=True)
        host_env["FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT"] = "1"
        with (out / "browser.log").open("w") as log:
            browser = subprocess.Popen(["pnpm", "exec", "playwright", "test",
                                        "--config", "e2e/fp037-live.config.ts"],
                                       cwd=ROOT, env=host_env, stdin=subprocess.DEVNULL,
                                       stdout=log, stderr=subprocess.STDOUT,
                                       start_new_session=True)
            deadline = time.monotonic() + 660
            observations = []
            next_sample = 0
            while browser.poll() is None:
                require(time.monotonic() < deadline, "Browser qualification timeout")
                require(owned(studio)["State"]["Running"] and owned(worker)["State"]["Running"],
                        "Candidate stopped during qualification")
                if time.monotonic() >= next_sample:
                    pressure = run("memory_pressure", timeout=15)
                    swap = run("sysctl", "vm.swapusage")
                    free = re.search(r"System-wide memory free percentage:\s*(\d+)%", pressure)
                    used = re.search(r"used\s*=\s*([\d.]+)\s*([MGT])", swap)
                    require(free and used, "Cannot interpret resource diagnostics")
                    sample = {"memoryFreePercent": int(free[1]),
                              "swapUsedMiB": float(used[1]) * {
                                  "M": 1, "G": 1024, "T": 1048576}[used[2]],
                              "diskFreeGiB": round(shutil.disk_usage(ROOT).free / 2**30, 2)}
                    samples.append(sample)
                    save(out / "resource-samples.json", samples)
                    require(sample["memoryFreePercent"] >= 10
                            and sample["swapUsedMiB"] <= 8192
                            and sample["diskFreeGiB"] >= 18, "Render resource limit reached")
                    require(not run("ollama", "ps").splitlines()[1:], "Ollama model loaded")
                    build.recovery.listener_clear()
                    next_sample = time.monotonic() + 10
                current = queue()
                if not released and current["jobs"]:
                    require(len(current["jobs"]) == 1 and current["reservations"] == 1
                            and current["jobs"][0]["status"] == "queued"
                            and current["jobs"][0]["attempt"] == current["jobs"][0]["progress"] == 0,
                            "Worker did not defer reserved job")
                    observations.append(current)
                    if len(observations) == 3:
                        save(out / "queue-deferred.json", observations)
                        build.recovery.listener_clear()
                        require(cli("release", str(owner), "--confirm-native-stopped")
                                == {"status": "native-reservation-released"},
                                "Private reservation release failed")
                        released = True
                        print("PASS: Candidate Worker deferred attempt zero; exact owner released.",
                              flush=True)
                time.sleep(1)
            require(browser.returncode == 0, "Compiled browser qualification failed")
        print((out / "browser.log").read_text(), flush=True)
        report = read(out / "browser-outcome.json")
        require(released and report["passed"] and report["compiledCandidateMode"]
                and report["verifiedSnapshots"] == 5 and report["verifiedExportFiles"] == 8
                and report["sceneCount"] == report["previewScenesVerified"] == 12
                and report["orientation"] == orientation and report["durationInFrames"] == 720
                and report["syntheticAudio"] is True
                and report["renderAttempts"] == 1 and not report["additionalInference"],
                "Unexpected compiled browser outcome")
        final = queue()
        require(final["reservations"] == final["activeJobs"] == 0
                and final["manifests"] == 5 and final["exports"] == final["renderAttempts"] == 1
                and final["jobs"] == [{"id": report["renderJobId"], "status": "completed",
                                       "attempt": 1, "progress": 100}], "Final queue state mismatch")
        save(out / "queue-after.json", final)
        persisted = json.loads(sql("SELECT json_agg(manifest ORDER BY id) FROM frozen_manifests"))
        expected = read(out / "browser-snapshots.json")
        require(len(persisted) == len(expected) == 5 and
                {m["id"]: m for m in persisted} == {m["id"]: m for m in expected},
                "Immutable snapshot contents differ from database")
        save(out / "persisted-manifests.json", persisted)
        video = data / "exports" / report["exportId"] / "video.mp4"
        require(video.is_file() and video.read_bytes() == (out / "browser-video.mp4").read_bytes(),
                "Browser MP4 differs from stored export")
        run("ffmpeg", "-v", "error", "-xerror", "-i", video, "-f", "null", "-", timeout=90)
        probe = json.loads(run("ffprobe", "-v", "error", "-count_frames", "-show_streams", "-show_format",
                               "-of", "json", video))
        save(out / "decoded-export.json", probe)
        streams = probe["streams"]
        v = next(s for s in streams if s["codec_type"] == "video")
        audio = next(s for s in streams if s["codec_type"] == "audio")
        require(len(streams) == 2 and v["codec_name"] == "h264"
                and (v["width"], v["height"]) == (width, height)
                and v["avg_frame_rate"] == "30/1" and int(v["nb_read_frames"]) == 720
                and audio["codec_name"] == "aac"
                and abs(float(probe["format"]["duration"]) - 24) <= .12,
                "Decoded mixed export does not match frozen timeline")
        hashes = run("ffmpeg", "-v", "error", "-xerror", "-i", video,
                     "-map", "0:v:0", "-f", "framemd5", "-", timeout=120)
        (out / "decoded-frames.md5").write_text(hashes + "\n")
        frames = [line.rsplit(",", 1)[-1].strip() for line in hashes.splitlines()
                  if line and not line.startswith("#")]
        require(len(frames) == 720, "Decoded frame inventory mismatch")
        distinct = [len(set(frames[k:k+60])) for k in range(0,720,60)]
        require(all(distinct[k] >= 10 for k in (0, 8, 9, 10, 11)),
                "Camera/character motion not demonstrated by decoded frames")
        run("ffmpeg", "-v", "error", "-xerror", "-i", video, "-map", "0:v:0",
            "-vf", r"select=eq(mod(n\,60)\,59)", "-fps_mode", "vfr",
            "-start_number", "1", out / "render-scene-%02d.png", timeout=120)
        require(len(list(out.glob("render-scene-*.png"))) == 12, "Missing rendered scene samples")
        save(out / "decoded-scene-summary.json", {"orientation": orientation,
             "frames": len(frames), "distinctFramesPerScene": distinct,
             "sceneSamples": 12, "syntheticAudio": True})
        result = {"browser": report, "finalQueue": final, "fullDecodePassed": True,
                  "reservationDeferred": True, "exactOwnerReleased": True,
                  "candidateImages": security.EXPECTED,
                  "orientation": orientation, "sceneCount": 12, "frames": 720,
                  "immutableSnapshotsVerified": True, "distinctFramesPerScene": distinct}
    except BaseException as error:
        failure = str(error)
        print("COMPILED QUALIFICATION FAILED:", failure, flush=True)
    finally:
        if browser is not None and browser.poll() is None:
            try:
                os.killpg(browser.pid, signal.SIGTERM)
                browser.wait(timeout=10)
            except (ProcessLookupError, subprocess.TimeoutExpired):
                try:
                    os.killpg(browser.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                browser.wait(timeout=10)
        cleanup = []
        # Stop only owned fixtures; retain the private DB if ownership ambiguous.
        for kind in ("worker", "studio", "studio-disabled", "db"):
            if kind not in containers:
                continue
            if kind == "db" and reserved and not released:
                cleanup.append("Unresolved private reservation; DB retained.")
                continue
            try:
                stop(kind)
            except BaseException as error:
                cleanup.append(str(error))
        if network and not containers:
            try:
                net = json.loads(run("docker", "network", "inspect", network))[0]
                require(net["Id"] == network and net["Labels"].get(label_key) == nonce
                        and not net.get("Containers"), "Private network ownership mismatch")
                run("docker", "network", "rm", network)
            except BaseException as error:
                cleanup.append(str(error))
        try:
            after = build.recovery.production_snapshot()
            save(out / "production-after.json", after)
            require(after == baseline, "Production changed")
            for service, candidate in candidates.items():
                require(inspect(candidate["tag"])["Id"] == security.EXPECTED[service],
                        "Candidate changed")
            if not containers:
                port_clear()
            build.fixture_clear()
            save(out / "resources-after.json", build.resources(18))
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == checkout, "Source changed")
        except BaseException as error:
            cleanup.append(str(error))
        save(out / "resource-samples.json", samples)
        save(out / "retained-fixture.json", {"containers": containers,
                                             "network": network if containers else None})
        save(out / "outcome.json", {"passed": failure is None and not cleanup and result is not None,
                                    "failure": failure, "cleanupErrors": cleanup, "result": result,
                                    "orientation": orientation,
                                    "sourceCommit": build.SOURCE,
                                    "qualificationCheckout": checkout,
                                    "additionalInference": False,
                                    "riskDispositionApproved": False,
                                    "productionCutoverPerformed": False,
                                    "productionDeploymentAuthorized": False})
        with (out / "SHA256SUMS").open("w") as manifest:
            for path in sorted(out.rglob("*")):
                if path.name != "SHA256SUMS" and path.is_file() and not path.is_symlink():
                    manifest.write(hashlib.sha256(path.read_bytes()).hexdigest()
                                   + "  " + str(path.relative_to(out)) + "\n")
        print("Evidence directory:", out, flush=True)
        if cleanup:
            print("Cleanup errors:", cleanup, flush=True)
    require(failure is None and not cleanup and result is not None, "Compiled qualification incomplete")
    print("FP-037 MIXED COMPILED STUDIO AND WORKER VERIFIED; NO DEPLOYMENT", flush=True)


if __name__ == "__main__":
    main()
