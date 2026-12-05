#!/usr/bin/env python3
"""Isolated animation authoring browser and PostgreSQL qualification."""
import importlib.util
import json
import os
import secrets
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
LABEL = "framepilot.fp057.editor"


def main():
    require(run("uname", "-m") == "arm64"
            and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected environment")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected clean main")
    binding.build.fixture_clear()
    binding.build.resources(20)
    before = binding.fingerprint()
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
            and not run("docker", "network", "ls", "-q", "--filter",
                        "label=" + LABEL), "Existing qualification fixture")
    out = Path(tempfile.mkdtemp(prefix="fp057-slice5c-", dir=ROOT / "tmp"))
    save(out / "production-before.json", before)
    print("Evidence directory:", out, flush=True)
    generated = ROOT / "apps/studio/next-env.d.ts"
    original = generated.read_bytes()
    checks = {}
    failure = None
    cid = net = None
    nonce = secrets.token_hex(8)
    role = "fp057_" + nonce
    name = "fp057-editor-" + nonce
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
        # The existing Playwright config intercepts API calls and runs on
        # port 3101 with DATABASE_URL empty and inference disabled.
        subprocess.run(["pnpm", "exec", "playwright", "test",
                        "e2e/studio-object-animation.spec.ts",
                        "--output", str(out / "browser-results")],
                       cwd=ROOT, stdin=subprocess.DEVNULL, check=True, timeout=600)
        checks["browserFixtures"] = True
        binding.build.resources(20)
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
        result = subprocess.run(
            ["pnpm", "--filter", "@framepilot/storage", "exec", "tsx",
             "src/object-animation-smoke.ts"], cwd=ROOT,
            env=dict(os.environ, FP057_TEST_ROLE=role, FP057_DATABASE_URL=url),
            stdin=subprocess.DEVNULL, capture_output=True, timeout=180)
        require(result.returncode == 0
                and result.stdout.decode().strip() == "FP-057 POSTGRES PERSISTENCE PASSED",
                "Isolated PostgreSQL persistence test failed")
        print(result.stdout.decode().strip(), flush=True)
        checks["postgresPersistence"] = True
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
            if generated.read_bytes() != original:
                require(run("git", "diff", "--name-only") == "apps/studio/next-env.d.ts",
                        "Unexpected source changes")
                generated.write_bytes(original)
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == head, "Source changed")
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
        passed = failure is None and len(checks) == 5
        outcome = {"task": "FP-057", "slice": "5c", "commit": head,
                   "passed": passed, "failure": failure, "checks": checks,
                   "browserUsesApiFixtures": True,
                   "livePlayerSeekCertified": bool(checks.get("browserFixtures")),
                   "silentFixtureAudio": True,
                   "nativeVideoCertified": False,
                   "postgresUsesWorkflowService": True,
                   "actualBrowserToDatabaseCertified": False,
                   "productionDeploymentPerformed": False,
                   "additionalInference": False}
        save(out / "outcome.json", outcome)
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.rglob("*")):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(binding.r.digest(path) + "  " + str(path.relative_to(out)) + "\n")
        print(json.dumps(outcome, indent=2), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", binding.r.digest(out / "SHA256SUMS"), flush=True)
        if passed:
            print("FP-057 SLICE 5c QUALIFICATION PASSED", flush=True)
        else:
            raise SystemExit(1)


if __name__ == "__main__":
    main()
