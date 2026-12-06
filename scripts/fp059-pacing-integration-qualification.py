#!/usr/bin/env python3
"""FP-059 private PostgreSQL, real Studio and Worker, intercepted Ollama only."""
import fcntl
import sys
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
    "postcutover", ROOT / "scripts/fp059-postcutover.py")
post = importlib.util.module_from_spec(spec)
spec.loader.exec_module(post)
binding = post.binding
run, require, save = post.run, post.require, post.save
LABEL = "framepilot.fp059.pacing-integration"
PRIOR = ROOT / "tmp/fp059-container-holdout-wn_zy_dg"
PRIOR_HASH = "afbba9b66801fa845170b7b62bc3fb167db154a473c126b477d066c8d89a71e6"
BASE = "b41680c637e08c6b3279ad708e1c1dedf9859d87"
FAILED = ROOT / "tmp/fp059-pacing-integration-ylps4sxf"
FAILED_HASH = "aaaa87c902bdfbf7d727c87ded6963b789d44346ceb1b29a8a9cdd3e4578de84"


def main():
    require(sys.argv[1:] == ["--simulate-local-documentary"], "Explicit isolated qualification required")
    require(not any(os.environ.get(k) for k in ("COMPOSE_FILE", "COMPOSE_ENV_FILES", "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES")), "Unexpected Compose environment")
    require(run("uname", "-m") == "arm64"
            and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected environment")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected clean main")
    require(len(post.b.verify_manifest(PRIOR, PRIOR_HASH)) == 12, "Prior evidence changed")
    prior = post.r.read(PRIOR / "outcome.json")
    require(prior["passed"] and prior["newHostedRequests"] == 0
            and prior["workerImage"] == post.ready.IMAGES["worker"]
            and not prior["productionPacingPolicyActivated"], "Prior qualification not accepted")
    require(len(post.b.verify_manifest(FAILED, FAILED_HASH)) == 11, "Failed attempt evidence changed")
    failed = post.r.read(FAILED / "outcome.json")
    require(not failed["passed"] and failed["checks"]["actualStudioSubmission"]
            and failed["checks"]["productionUnchanged"] and failed["checks"]["fixtureCleanup"]
            and not failed["actualWorkerPublication"] and failed["realHostedRequests"] == 0
            and failed["realLocalModelRequests"] == 0
            and (FAILED / "production-before.json").read_bytes()
                == (FAILED / "production-after.json").read_bytes(),
            "Failed attempt boundary differs")
    observed, deployed = post.accepted_evidence()
    require(not run("git", "diff", "--name-only", BASE, head, "--",
                    "packages", "apps/studio", "Dockerfile", "compose.yaml",
                    "pnpm-lock.yaml", "pnpm-workspace.yaml"), "Qualified runtime source changed")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 3101))
    binding.build.fixture_clear()
    binding.build.resources(20)
    before = post.production_fingerprint(observed, deployed)
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
            and not run("docker", "network", "ls", "-q", "--filter",
                        "label=" + LABEL), "Existing qualification fixture")
    out = Path(tempfile.mkdtemp(prefix="fp059-pacing-integration-", dir=ROOT / "tmp"))
    save(out / "production-before.json", before)
    print("Evidence directory:", out, flush=True)
    generated = ROOT / "apps/studio/next-env.d.ts"
    original = generated.read_bytes()
    checks = {"priorEvidence": True}
    password = ""
    server = None
    server_log = None
    failure = None
    cid = net = None
    nonce = secrets.token_hex(8)
    role = "fp059_" + nonce
    name = "fp059-pacing-integration-" + nonce
    password = secrets.token_hex(24)
    production_ids = [before[k]["id"] for k in ("db", "studio", "worker")]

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
        mounts = binding.old.info(before["db"]["id"])["Mounts"]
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
        env = dict(os.environ, FP059_TEST_ROLE=role, FP059_DATABASE_URL=url,
                   FP059_TARGET=str(out), DATABASE_URL=url,
                   FRAMEPILOT_DATA_DIR=str(out / "data"),
                   OLLAMA_BASE_URL="http://127.0.0.1:1", OLLAMA_MODEL="qwen3:4b",
                   FRAMEPILOT_ALLOW_REMOTE_OLLAMA="0", FRAMEPILOT_ALLOW_HOST_OLLAMA="0",
                   FRAMEPILOT_INFERENCE_CONCURRENCY="1", FRAMEPILOT_RENDER_CONCURRENCY="1",
                   FRAMEPILOT_INFERENCE_TIMEOUT_MS="300000", NEXT_TELEMETRY_DISABLED="1")

        # Explicitly override .env values; no real inference transport is used.
        env["AI_GATEWAY_API_KEY"] = ""
        env["FRAMEPILOT_ENABLE_HOSTED_GENERATION"] = "0"
        env["FRAMEPILOT_ENABLE_CALIBRATED_PACING"] = "1"
        env["FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT"] = "0"
        env["FRAMEPILOT_CONTAINER_STUDIO"] = "0"
        env["KOKORO_PYTHON_PATH"] = str(ROOT / "models/kokoro/.venv/bin/python")
        env.pop("FP061_AUTHORIZE_HOSTED", None)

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
            if code != 0:
                print((out / (label + ".log")).read_text()[-12000:], flush=True)
            require(code == 0, label + " failed; inspect private evidence log")
            checks[label] = True

        cli = ["pnpm", "--filter", "@framepilot/worker", "exec", "tsx",
               "src/documentary-pacing-smoke.ts"]
        execute("privateDatabaseSeed", cli + ["seed"], 180)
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
        execute("actualStudioSubmission", ["node", "scripts/fp059-pacing-integration-browser.mjs", "submit"], 180)
        execute("actualWorkerPublication", cli + ["verify"], 300)
        execute("actualStudioReload", ["node", "scripts/fp059-pacing-integration-browser.mjs", "verify"], 180)
        report = json.loads((out / "report.json").read_text())
        require(report["passed"] is True and report["simulatedChatRequests"] == 17
                and report["realHostedRequests"] == 0 and report["scenes"] == 64
                and report["checkpointSectionsObserved"] == list(range(9)),
                "Invalid private qualification report")
        print(json.dumps(report, indent=2), flush=True)
    except BaseException as error:
        failure = type(error).__name__ + (": " + str(error) if isinstance(error, RuntimeError) else "")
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
                obj = owned()
                volumes = obj["Mounts"]
                require(len(volumes) == 1 and volumes[0]["Type"] == "volume"
                        and volumes[0]["Destination"] == "/var/lib/postgresql/data"
                        and volumes[0]["Name"] not in [m.get("Name") for m in binding.old.info(before["db"]["id"])["Mounts"]]
                        and run("docker", "ps", "-aq", "--no-trunc", "--filter", "volume=" + volumes[0]["Name"]) == cid,
                        "Unsafe fixture volume cleanup")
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
            after = post.production_fingerprint(observed, deployed)
            save(out / "production-after.json", after)
            require(after == before, "Production fingerprint changed")
            require(len(post.b.verify_manifest(PRIOR, PRIOR_HASH)) == 12, "Prior evidence changed")
            require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
                    and not run("docker", "network", "ls", "-q", "--filter", "label=" + LABEL),
                    "Fixture remains")
            checks["productionUnchanged"] = True
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        # Remove fixture database credentials from reviewable text logs before hashing.
        for path in out.glob("*.log"):
            text = path.read_text(errors="replace")
            if password and password in text:
                path.write_text(text.replace(password, "[fixture-password]"))
        passed = failure is None and len(checks) == 8 and all(checks.values())
        outcome = {"task": "FP-059", "commit": head, "passed": passed,
                   "failure": failure, "checks": checks,
                   "actualBrowserToDatabase": bool(checks.get("actualStudioSubmission") and checks.get("actualStudioReload")),
                   "actualWorkerPublication": bool(checks.get("actualWorkerPublication")),
                   "simulatedOllamaOnly": True,
                   "realHostedRequests": 0,
                   "realLocalModelRequests": 0,
                   "productionPacingPolicyActivated": False,
                   "editorialApproval": False,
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
            print("FP-059 PRIVATE STUDIO AND WORKER QUALIFICATION PASSED", flush=True)
        else:
            raise SystemExit(1)


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
