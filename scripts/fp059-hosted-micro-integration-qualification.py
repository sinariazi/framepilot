#!/usr/bin/env python3
"""FP-059 private PostgreSQL, real Studio and Worker, intercepted hosted responses only."""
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
    "micro_local", ROOT / "scripts/fp059-micro-local-resume.py")
local = importlib.util.module_from_spec(spec)
spec.loader.exec_module(local)
release = local.release
run, require = local.run, local.require
LABEL = "framepilot.fp059.hosted-micro-integration"
BASE = "440d13d0172602f920cb184085691995d6911957"
ALLOWED = {"apps/worker/src/hosted-micro-documentary-smoke.ts"}

def save(path, value):
    with path.open("x") as handle:
        json.dump(value, handle, indent=2)
        handle.write("\n")


def prior_integration():
    prior = ROOT / "tmp/fp059-micro-integration-lq1rhxhh"
    manifest = prior / "SHA256SUMS"
    require(local.digest(manifest) == "fdc57412ce369fc039f8396f6f9e42cf30f92b092cdd837f14e9f2deba83ae54",
            "Previously qualified integration manifest changed")
    entries = manifest.read_text().splitlines()
    require(len(entries) == 18, "Prior integration inventory differs")
    for entry in entries:
        digest, name = entry.split("  ", 1)
        member = prior / name
        require(member.is_file() and member.resolve() == member
                and member.parent == prior and local.digest(member) == digest,
                "Prior integration evidence changed")


def main():
    require(sys.argv[1:] == ["--simulate-hosted-documentary"], "Explicit isolated qualification required")
    require(not any(os.environ.get(k) for k in ("COMPOSE_FILE", "COMPOSE_ENV_FILES", "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES")), "Unexpected Compose environment")
    require(run("uname", "-m") == "arm64"
            and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected environment")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected clean main")
    local.manifest()
    prior_integration()
    run("git", "merge-base", "--is-ancestor", BASE, head)
    require(set(run("git", "diff", "--name-only", BASE, head, "--",
                    "apps", "packages", "examples", "package.json", "pnpm-lock.yaml",
                    "pnpm-workspace.yaml", ".npmrc", "Dockerfile", ".dockerignore",
                    "compose.yaml", "tsconfig.json", "tsconfig.e2e.json",
                    "vitest.config.ts", "eslint.config.mjs").splitlines()) <= ALLOWED,
            "Qualified runtime source changed")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 3101))
    release.live.post.binding.build.fixture_clear()
    sample = local.resource_sample()
    print("Resource sample:", sample, flush=True)
    require(local.sufficient(sample), "Local resource gate failed")
    before = local.identities()
    db = before["db"][0]
    release.r.idle(db, "framepilot")
    release.old.pre.check_reservations(db, "framepilot")
    require(run("ollama", "ps").splitlines()[1:] == [], "Ollama model already loaded")
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
            and not run("docker", "network", "ls", "-q", "--filter",
                        "label=" + LABEL), "Existing qualification fixture")
    out = Path(tempfile.mkdtemp(prefix="fp059-hosted-micro-integration-", dir=ROOT / "tmp"))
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
    name = "fp059-hosted-micro-integration-" + nonce
    password = secrets.token_hex(24)
    production_ids = [before[k][0] for k in ("db", "studio", "worker")]

    def owned():
        obj = release.old.info(cid)
        require(obj["Id"] == cid and cid not in production_ids
                and obj["Image"] == release.old.pre.POSTGRES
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
             "--env", "POSTGRES_PASSWORD", release.old.pre.POSTGRES],
            cwd=ROOT, env=dict(os.environ, POSTGRES_PASSWORD=password),
            stdin=subprocess.DEVNULL, capture_output=True, timeout=60, check=True)
        cid = proc.stdout.decode().strip()
        obj = owned()
        mounts = release.old.info(before["db"][0])["Mounts"]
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
        require(release.r.sql(cid, role, "SELECT count(*) FROM pg_tables "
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
        # Never pass the actual Gateway credential to fixture children.
        env["AI_GATEWAY_API_KEY"] = "fixture-only-not-a-real-gateway-key"
        env["FRAMEPILOT_ENABLE_HOSTED_GENERATION"] = "1"
        env["FRAMEPILOT_ENABLE_HOSTED_RECOVERY"] = "1"
        env["FRAMEPILOT_ENABLE_CALIBRATED_PACING"] = "1"
        env["FRAMEPILOT_ENABLE_MICRO_DOCUMENTARY"] = "1"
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
               "src/hosted-micro-documentary-smoke.ts"]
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
        execute("actualStudioSubmission", ["node", "scripts/fp059-hosted-micro-integration-browser.mjs", "submit"], 180)
        execute("actualWorkerPublication", cli + ["verify"], 300)
        execute("actualStudioReload", ["node", "scripts/fp059-hosted-micro-integration-browser.mjs", "verify"], 180)
        report = json.loads((out / "report.json").read_text())
        require(report["passed"] is True and report["simulatedChatRequests"] == 195
                and report["simulatedRejectedResponses"] == 2
                and report["simulatedSpacingWaits"] == 194
                and report["firstAttemptJournalPreserved"]
                and report["cumulativeUsage"]["requests"] == 195
                and report["cumulativeUsage"]["budgetNanoUsd"] == 2_500_000_000
                and report["cumulativeUsage"]["reservedNanoUsd"] <= 2_500_000_000
                and report["cumulativeUsage"]["unknownRequests"] == 0
                and not report["cumulativeUsage"]["blocked"]
                and report["realHostedRequests"] == report["realLocalModelRequests"] == 0
                and report["scenes"] == 64 and report["acceptedStages"] == 193
                and report["interruptedAtStage"] == 11
                and report["sameJobRecovery"] and report["staleLeaseRejected"]
                and report["staleSnapshotRejected"],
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
                        and volumes[0]["Name"] not in [m.get("Name") for m in release.old.info(before["db"][0])["Mounts"]]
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
            after = local.identities()
            save(out / "production-after.json", after)
            require(after == before, "Production service identities changed")
            release.r.idle(db, "framepilot")
            release.old.pre.check_reservations(db, "framepilot")
            local.manifest()
            prior_integration()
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
                   "simulatedGatewayOnly": True,
                   "hostedSpacingAcceleratedInFixtureOnly": True,
                   "realHostedRequests": 0,
                   "realLocalModelRequests": 0,
                   "productionPacingPolicyActivated": False,
                   "editorialApproval": False,
                   "productionDeploymentPerformed": False}
        save(out / "outcome.json", outcome)
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.rglob("*")):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(release.r.digest(path) + "  " + str(path.relative_to(out)) + "\n")
        print(json.dumps(outcome, indent=2), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", release.r.digest(out / "SHA256SUMS"), flush=True)
        if passed:
            print("FP-059 PRIVATE HOSTED MICRO RECOVERY QUALIFICATION PASSED", flush=True)
        else:
            raise SystemExit(1)


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
