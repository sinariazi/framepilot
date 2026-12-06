#!/usr/bin/env python3
"""FP-059 actual documentary generation and recovery in private PostgreSQL."""
import importlib.util
import json
import os
import secrets
import signal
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
LABEL = "framepilot.fp059.generation"
PRIOR = ROOT / "tmp/fp058-integration-s95swa15"
PRIOR_HASH = "314426527896d2a8f78e1ab882536cfd9595217e9253d56273798c24712a1065"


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
    recovery_dir = None
    recovery_name = os.environ.get("FP059_RESUME_EVIDENCE")
    recovery_hash = os.environ.get("FP059_RESUME_SHA256")
    if recovery_name or recovery_hash:
        require(recovery_name and recovery_hash and len(recovery_hash) == 64
                and all(c in "0123456789abcdef" for c in recovery_hash),
                "Incomplete recovery evidence identity")
        recovery_dir = (ROOT / "tmp" / recovery_name).resolve(strict=True)
        require(recovery_dir.parent == (ROOT / "tmp").resolve()
                and recovery_dir.name == recovery_name
                and recovery_name.startswith("fp059-generation-"),
                "Recovery must be a private FP-059 evidence directory")
        sums = recovery_dir / "SHA256SUMS"
        require(binding.r.digest(sums) == recovery_hash, "Recovery manifest changed")
        members = {}
        for line in sums.read_text().splitlines():
            digest, member = line.split("  ", 1)
            path = recovery_dir / member
            require(not path.is_symlink() and path.resolve().is_relative_to(recovery_dir)
                    and path.is_file() and member not in members
                    and binding.r.digest(path) == digest, "Recovery member changed")
            members[member] = digest
        require({"outcome.json", "interrupted-generation.json", "production-after.json"}
                <= members.keys(), "Recovery evidence incomplete")
        result = json.loads((recovery_dir / "outcome.json").read_text())
        require(result["task"] == "FP-059" and result["passed"] is False
                and all(result["checks"].get(key) is True for key in
                        ("priorEvidence", "fixtureCleanup", "modelReleased",
                         "sourcePreserved", "productionUnchanged")),
                "Recovery evidence is not an isolated failed qualification")
        record = json.loads((recovery_dir / "interrupted-generation.json").read_text())
        require(record["kind"] == "documentary-checkpoint"
                and 1 <= len(record["data"]["sections"]) <= 8,
                "No completed documentary sections to restore")
        print("Verified recovery checkpoint sections:",
              len(record["data"]["sections"]), flush=True)
    binding.build.fixture_clear()
    binding.build.resources(20)
    before = binding.fingerprint()
    require(before == json.loads((PRIOR / "production-after.json").read_text()),
            "Production baseline changed")
    if recovery_dir:
        require(before == json.loads((recovery_dir / "production-after.json").read_text()),
                "Recovery production baseline changed")
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
            and not run("docker", "network", "ls", "-q", "--filter",
                        "label=" + LABEL), "Existing qualification fixture")
    out = Path(tempfile.mkdtemp(prefix="fp059-generation-", dir=ROOT / "tmp"))
    save(out / "production-before.json", before)
    print("Evidence directory:", out, flush=True)
    checks = {"priorEvidence": True}
    failure = None
    cid = net = None
    nonce = secrets.token_hex(8)
    role = "fp059_" + nonce
    name = "fp059-generation-" + nonce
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
        env = dict(os.environ, FP059_TEST_ROLE=role, FP059_DATABASE_URL=url,
                   FP059_TARGET=str(out), DATABASE_URL=url,
                   FRAMEPILOT_DATA_DIR=str(out / "data"),
                   OLLAMA_BASE_URL="http://127.0.0.1:11434", OLLAMA_MODEL="qwen3:4b",
                   FRAMEPILOT_ALLOW_REMOTE_OLLAMA="0", FRAMEPILOT_ALLOW_HOST_OLLAMA="0",
                   FRAMEPILOT_INFERENCE_CONCURRENCY="1", FRAMEPILOT_RENDER_CONCURRENCY="1",
                   FRAMEPILOT_INFERENCE_TIMEOUT_MS="300000", NEXT_TELEMETRY_DISABLED="1")

        # Explicitly clear any inherited recovery file. Only verified evidence
        # can enter the isolated fixture.
        env.pop("FP059_RECOVERY_FILE", None)
        if recovery_dir:
            env["FP059_RECOVERY_FILE"] = str(recovery_dir / "interrupted-generation.json")
            save(out / "recovery-source.json", {
                "directory": recovery_dir.name,
                "manifestSha256": recovery_hash,
                "sections": len(record["data"]["sections"]),
            })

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
                print((out / (label + ".log")).read_text()[-16000:], flush=True)
            require(code == 0, label + " failed; inspect private evidence log")
            checks[label] = True

        execute("actualDocumentaryGenerationAndRecovery", [
            "pnpm", "--filter", "@framepilot/worker", "exec", "tsx",
            "src/documentary-smoke.ts"], 7200)
        report = json.loads((out / "report.json").read_text())
        require(report["passed"] is True and report["actualWorker"] is True
                and report["scenes"] == 64 and report["plannedDurationSec"] == 900
                and report["retainedSections"] >= 1, "Documentary qualification report invalid")
        print(json.dumps(report, indent=2), flush=True)
    except BaseException as error:
        failure = type(error).__name__ + ": " + str(error)
        print("Qualification interrupted:", failure, flush=True)
    finally:
        try:
            if cid:
                owned()
                run("docker", "rm", "-fv", cid)
            if net:
                obj = json.loads(run("docker", "network", "inspect", net))[0]
                require(obj["Id"] == net and obj["Labels"].get(LABEL) == nonce
                        and not obj.get("Containers"), "Unsafe network removal")
                run("docker", "network", "rm", net)
            checks["fixtureCleanup"] = True
            deadline = time.monotonic() + 90
            while len(run("ollama", "ps").splitlines()) > 1:
                require(time.monotonic() < deadline, "Model still loaded")
                time.sleep(2)
            checks["modelReleased"] = True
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
        passed = failure is None and len(checks) == 6 and all(checks.values())
        outcome = {"task": "FP-059", "commit": head, "passed": passed,
                   "restoredFromEvidence": recovery_dir is not None,
                   "failure": failure, "checks": checks,
                   "actualWorkerGenerationAndRecovery": bool(checks.get("actualDocumentaryGenerationAndRecovery")),
                   "measuredAudioCertified": False,
                   "nativeVideoCertified": False,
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
            print("FP-059 ACTUAL DOCUMENTARY GENERATION AND RECOVERY PASSED", flush=True)
        else:
            raise SystemExit(1)


if __name__ == "__main__":
    main()
