#!/usr/bin/env python3
"""Private API-handler and real render-queue qualification. No new inference."""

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
from pathlib import Path

from fp036_listener import parse_listeners

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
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
        text=True, capture_output=True, timeout=10,
    )
    require(result.returncode in (0, 1) and not result.stderr.strip(),
            f"Unable to inspect listener: {result.stderr.strip()}")
    require((result.returncode == 0) == bool(result.stdout.strip()),
            "Inconsistent listener command result")
    return result.stdout


def listeners():
    return parse_listeners(listener_output())


def browser_port_clear():
    result = subprocess.run(
        ["lsof", "-nP", "-iTCP:3102", "-sTCP:LISTEN"],
        stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=10,
    )
    require(result.returncode == 1 and not result.stdout.strip()
            and not result.stderr.strip(), "Browser qualification port 3102 not clear")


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

require(sys.argv[1:] in ([], ["--browser"], ["--coordination"]), "Expected no arguments, --browser or --coordination")
browser_mode = sys.argv[1:] == ["--browser"]
coordination_mode = sys.argv[1:] == ["--coordination"]
if browser_mode:
    browser_port_clear()
require(run("uname", "-m") == "arm64", "Expected Apple Silicon")
require(run("git", "branch", "--show-current") == "main", "Expected main")
require(not run("git", "status", "--short"), "Working tree not clean")
require(not listeners(), "ComfyUI is not stopped")
require(run("ollama", "ps").splitlines()[1:] == [], "Ollama model loaded")
baseline = production()
initial = resources()
require(initial["diskFreeGiB"] >= 18, "Insufficient disk space")
require(initial["memoryFreePercent"] >= 25 and initial["swapUsedMiB"] <= 6144,
        "Render-only resource gate failed; close applications or reboot")
parent = (ROOT / "tmp/fp036").resolve()
require(parent.is_relative_to(ROOT.resolve()), "Unsafe evidence root")
out = Path(tempfile.mkdtemp(prefix="publication-verification-", dir=parent))
print("Evidence directory:", out, flush=True)
save(out / "production-before.json", baseline)
save(out / "resources-before.json", initial)
nonce = secrets.token_hex(8)
role = "fp036_" + nonce
label = "framepilot.fp036.publication=" + nonce
container = None
client = None
failure = None
samples = []
qualified = False


def database_cleanup():
    ids = run("docker", "ps", "-aq", "--no-trunc", "--filter", "label=" + label)
    if ids:
        require(re.fullmatch(r"[a-f0-9]{64}", ids), "Unexpected disposable DB identity")
        require(ids not in [baseline[k][0] for k in ("studio", "worker", "db")],
                "Refusing production cleanup")
        info = json.loads(run("docker", "inspect", ids))[0]
        require(info["Config"]["Labels"].get("framepilot.fp036.publication") == nonce,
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
         "--name", "fp036-publication-" + nonce, "--label", label,
         "--memory=512m", "--publish", "127.0.0.1::5432",
         "--env", "POSTGRES_USER=" + role, "--env", "POSTGRES_DB=" + role,
         "--env", "POSTGRES_PASSWORD", image],
        env=db_env, stdin=subprocess.DEVNULL, capture_output=True,
        text=True, check=True, timeout=60,
    ).stdout.strip()
    require(re.fullmatch(r"[a-f0-9]{64}", container), "Invalid disposable DB ID")
    info = json.loads(run("docker", "inspect", container))[0]
    require(info["Image"] == baseline["db"][1] and
            info["Config"]["Labels"].get("framepilot.fp036.publication") == nonce,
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
    (out / "temp").mkdir()
    env = {
        "PATH": os.environ["PATH"],
        "HOME": os.environ["HOME"],
        "TMPDIR": str(out / "temp"),
        "FP036_TARGET": str(out),
        "FP036_DATABASE_NONCE": nonce,
        "DATABASE_URL": f"postgresql://{role}:{password}@127.0.0.1:{match[1]}/{role}",
        "FRAMEPILOT_DATA_DIR": str(out / "data"),
        "FRAMEPILOT_RENDER_CONCURRENCY": "1",
        "FRAMEPILOT_INFERENCE_CONCURRENCY": "1",
        "FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT": "0",
        "FRAMEPILOT_CONTAINER_STUDIO": "0",
        "FRAMEPILOT_ALLOW_REMOTE_OLLAMA": "0",
        "FRAMEPILOT_ALLOW_HOST_OLLAMA": "0",
        "OLLAMA_BASE_URL": "http://127.0.0.1:1",
        "OLLAMA_MODEL": "qwen3:4b",
        "FFMPEG_PATH": shutil.which("ffmpeg") or "ffmpeg",
        "FFPROBE_PATH": shutil.which("ffprobe") or "ffprobe",
        "NODE_DISABLE_COMPILE_CACHE": "1",
    }
    del password, db_env
    require(not listeners(), "Unexpected ComfyUI listener")
    if browser_mode:
        env["FP036_BROWSER_QUALIFICATION"] = "1"
    if coordination_mode:
        env["FP036_COORDINATION_QUALIFICATION"] = "1"
    with (out / "publication.log").open("w") as log:
        client = subprocess.Popen(
            ["pnpm", "--filter", "@framepilot/worker", "exec", "tsx",
             "src/native-coordination-db-smoke.ts" if coordination_mode else "src/illustration-workflow-smoke.ts",
             *(["browser-seed"] if browser_mode else [])],
            cwd=ROOT, env=env, stdin=subprocess.DEVNULL,
            stdout=log, stderr=subprocess.STDOUT, start_new_session=True,
        )
        deadline = time.monotonic() + 420
        while client.poll() is None:
            require(time.monotonic() < deadline, "Publication qualification timed out")
            sample = resources()
            samples.append(sample)
            require(sample["memoryFreePercent"] >= 10 and sample["diskFreeGiB"] >= 18
                    and sample["swapUsedMiB"] <= 8192,
                    "Render-only resource limit reached")
            try:
                client.wait(timeout=10)
            except subprocess.TimeoutExpired:
                pass
        require(client.returncode == 0, "Publication qualification failed; inspect publication.log")
    print((out / "publication.log").read_text(), flush=True)
    if browser_mode:
        env["FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT"] = "1"
        with (out / "browser.log").open("w") as log:
            client = subprocess.Popen(
                ["pnpm", "exec", "playwright", "test",
                 "--config", "e2e/fp036-live.config.ts"],
                cwd=ROOT, env=env, stdin=subprocess.DEVNULL,
                stdout=log, stderr=subprocess.STDOUT, start_new_session=True,
            )
            deadline = time.monotonic() + 420
            while client.poll() is None:
                require(time.monotonic() < deadline, "Browser qualification timed out")
                sample = resources()
                samples.append(sample)
                require(sample["memoryFreePercent"] >= 10 and sample["diskFreeGiB"] >= 18
                        and sample["swapUsedMiB"] <= 8192,
                        "Browser resource limit reached")
                try:
                    client.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    pass
            require(client.returncode == 0, "Browser qualification failed; inspect browser.log")
        print((out / "browser.log").read_text(), flush=True)
        report = json.loads((out / "browser-outcome.json").read_text())
        require(report["passed"] and report["browserQualified"] and
                report["verifiedSnapshots"] == 4 and report["verifiedExportFiles"] == 8
                and report["renderAttempts"] == 1 and not report["additionalInference"]
                and not report["deploymentAuthorized"], "Unexpected browser qualification report")
    elif coordination_mode:
        report = json.loads((out / "coordination-outcome.json").read_text())
        require(report["passed"] and report["migrationsApplied"] == 12
                and report["survivedSessionClose"] and report["wrongOwnerRejected"]
                and report["deferredJobAttempt"] == 0 and report["queuedAndRunningBlockNative"]
                and report["claimResumedAfterRelease"] and report["finalReservations"] == 0
                and report["ownerCrashRecoveryVerified"]
                and report["nativeStatusCliVerified"]
                and report["operatorReservationCliVerified"]
                and not report["additionalInference"] and not report["deploymentAuthorized"],
                "Unexpected coordination report")
        recovery = json.loads((out / "crash-recovery-outcome.json").read_text())
        require(recovery["passed"] and recovery["ownerKilled"]
                and recovery["survivedOwnerCrash"] and recovery["wrongOwnerRejected"]
                and recovery["queueDeferredAfterCrash"]
                and recovery["explicitReleaseAfterOwnedExit"]
                and recovery["workerCompletedAfterRelease"]
                and recovery["deferredAttempt"] == 0 and recovery["finalAttempt"] == 1
                and recovery["handlerCalls"] == 1
                and not recovery["additionalInference"]
                and not recovery["productionDeploymentAuthorized"],
                "Unexpected owner crash recovery report")
        operator = json.loads((out / "operator-reservation-outcome.json").read_text())
        require(all(operator[key] is True for key in (
                    "passed", "explicitOptInRequired", "durableOwnerRecord",
                    "duplicateRecordRejected", "competingReservationRejected",
                    "wrongOwnerRejected", "missingShutdownConfirmationRejected",
                    "generationLockBlockedRelease", "listenerBlockedRelease",
                    "exactReleaseVerified", "repeatReleaseRejected"))
                and operator["deferredAttempt"] == 0
                and operator["resumedAttempt"] == 1
                and operator["finalReservations"] == 0
                and not operator["additionalInference"]
                and not operator["productionDeploymentAuthorized"],
                "Unexpected operator reservation report")
    else:
        report = json.loads((out / "publication-outcome.json").read_text())
        require(report["passed"] and report["apiHandlerQualified"] and
                report["verifiedSnapshots"] == 4 and report["verifiedExportFiles"] == 8
                and report["renderAttempts"] == 1 and not report["additionalInference"]
                and not report["browserQualified"] and not report["deploymentAuthorized"],
                "Unexpected qualification report")
    qualified = True
except BaseException as error:
    failure = error
    # Avoid exposing random database credentials through subprocess exceptions.
    print("PUBLICATION FAILED:", type(error).__name__, flush=True)
finally:
    cleanup = []
    try:
        stop(client)
    except BaseException as error:
        cleanup.append(type(error).__name__)
    try:
        database_cleanup()
    except BaseException as error:
        cleanup.append(type(error).__name__)
    try:
        require(not listeners(), "ComfyUI listener appeared")
        require(run("ollama", "ps").splitlines()[1:] == [], "Ollama model loaded")
        after = production()
        save(out / "production-after.json", after)
        require(after == baseline, "Production changed")
        if browser_mode:
            browser_port_clear()
            generated = "apps/studio/next-env.d.ts"
            changed = run("git", "status", "--porcelain")
            if changed == "M " + generated:
                require(not run("git", "diff", "--cached", "--name-only"), "Unexpected staged changes")
                require(run("git", "hash-object", generated).startswith("a419cbe"),
                        "Unexpected generated Next.js declaration; preserved")
                run("git", "restore", "--source=HEAD", "--worktree", "--", generated)
        require(not run("git", "status", "--short"), "Working tree changed")
        save(out / "resources-after.json", resources())
    except BaseException as error:
        cleanup.append(type(error).__name__)
    save(out / "resource-samples.json", samples)
    save(out / "outcome.json", {
        "passed": qualified and failure is None and not cleanup,
        "failure": type(failure).__name__ if failure else None,
        "cleanupErrors": cleanup,
        "apiHandlerAndRenderQualified": qualified and not coordination_mode,
        "coordinationQualified": qualified and coordination_mode,
        "browserQualified": qualified and browser_mode,
        "additionalInference": False,
        "productionDeploymentAuthorized": False,
    })
    with (out / "SHA256SUMS").open("w") as manifest:
        for path in sorted(out.rglob("*")):
            if path.name != "SHA256SUMS" and path.is_file() and not path.is_symlink():
                manifest.write(f"{digest(path)}  {path.relative_to(out)}\n")
    print("Evidence directory:", out, flush=True)
    if cleanup:
        print("Cleanup/verification errors:", cleanup, flush=True)
if not qualified or failure or cleanup:
    raise SystemExit(1)
if coordination_mode:
    print("FP-036 REAL NATIVE WORKLOAD RESERVATION VERIFIED")
    print("Production preserved; native execution integration not qualified.")
elif browser_mode:
    print("FP-036 REAL STUDIO BROWSER AND WORKER QUEUE VERIFIED")
    print("Production preserved; deployment not qualified.")
else:
    print("FP-036 REAL ILLUSTRATION API HANDLER AND WORKER QUEUE VERIFIED")
    print("Production preserved; browser and deployment not qualified.")
