#!/usr/bin/env python3
"""Verify migrations on isolated fresh and restored databases using exact images."""
import importlib.util
import json
import os
import re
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
run, require, save, r = binding.run, binding.require, binding.save, binding.r
BASE = "5829348540d6c9d5fc92334cff7b2ac53d64dc4e"
LABEL = "framepilot.fp061.migration"
IMAGES = {
    "studio": "sha256:7334ba92b3fffb18676b4edf58edb3a532f9ef934bde3f688047b32779c0608c",
    "worker": "sha256:4d996d0a5a70000d3addba648f7e34b4dddf913ce844cd00ee03c1767362e96a",
}
EVIDENCE = {
    "fp061-candidates-zqs2ojgb": "67674dc555e6b10a5be58b93380a0514e49f84330f7ad8f61c0854d140b66bc2",
    "fp061-security-yc7vlc_b": "43a1dfb978471fa5150fa7d702d0fa7a0a4010e5213d783252c26b7d709af1cc",
}
NEW = {"brand_preset_versions", "revision_brand_presets", "frozen_brand_plans",
       "brand_render_attempts", "brand_exports", "brand_media_results"}


def main():
    require(run("uname", "-m") == "arm64"
            and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected Docker environment")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected synchronized clean main")
    require(not run("git", "diff", "--name-only", BASE, head, "--",
                    "apps", "packages", "Dockerfile", ".dockerignore", "compose.yaml",
                    "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc"),
            "Candidate runtime source changed")
    for name, digest in EVIDENCE.items():
        path = ROOT / "tmp" / name
        require(r.digest(path / "SHA256SUMS") == digest, "Evidence manifest changed")
        subprocess.run(["shasum", "-a", "256", "-c", "SHA256SUMS"],
                       cwd=path, check=True, stdin=subprocess.DEVNULL, timeout=120)
        record = r.read(path / "outcome.json")
        require(record["commit"] == BASE and record["passed"] is True
                and record["productionUnchanged"] is True
                and record["productionDeploymentPerformed"] is False
                and record["productionMigrationPerformed"] is False
                and record["realHostedRequests"] == 0, "Prior outcome not accepted")
    cand = r.read(ROOT / "tmp/fp061-candidates-zqs2ojgb/candidate-images.json")
    require({k: v["id"] for k, v in cand.items()} == IMAGES, "Candidate evidence changed")
    for service, identity in IMAGES.items():
        obj = json.loads(run("docker", "image", "inspect", identity))[0]
        require(obj["Id"] == identity and obj["Architecture"] == "arm64"
                and obj["Config"]["User"] == "node"
                and obj["Config"]["Labels"]["org.opencontainers.image.revision"] == BASE,
                "Incorrect candidate image: " + service)
    backup = binding.BACKUP
    require(binding.old.compiled.verified_manifest(backup) == 23
            and r.read(backup / "outcome.json")["passed"] is True, "Backup not accepted")
    archive = backup / "database.dump"
    require(r.digest(archive) == r.read(backup / "backup-fingerprints.json")[archive.name],
            "Backup digest mismatch")
    binding.build.fixture_clear()
    binding.build.resources(18)
    before = binding.fingerprint()
    require(before == r.read(ROOT / "tmp/fp061-security-yc7vlc_b/production-after.json"),
            "Production baseline changed")
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
            and not run("docker", "network", "ls", "-q", "--filter", "label=" + LABEL),
            "Existing rehearsal fixture")
    out = Path(tempfile.mkdtemp(prefix="fp061-migration-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    results, cleanup = {}, []
    failure = None

    def qualify(mode):
        nonce = secrets.token_hex(8)
        name = "fp061-migrate-" + nonce
        role = "fp061_" + nonce
        password = secrets.token_hex(24)
        label = LABEL + "=" + nonce
        net = None
        containers = {}
        db_image = before["production"]["db"][1]

        def owned(cid, image, kind):
            obj = json.loads(run("docker", "inspect", cid))[0]
            require(obj["Id"] == cid and obj["Image"] == image
                    and cid not in [v[0] for v in before["production"].values()
                                    if isinstance(v, list) and v]
                    and obj["Name"] == "/" + name + "-" + kind
                    and obj["Config"]["Labels"].get(LABEL) == nonce
                    and not obj["HostConfig"]["Privileged"]
                    and not obj["HostConfig"]["PortBindings"],
                    "Unsafe fixture identity")
            return obj

        def create(kind, image, options, env, command=()):
            proc = subprocess.run(
                ["docker", "create", "--pull=never", "--name", name + "-" + kind,
                 "--label", label, "--network", net, *options,
                 *[arg for key in env for arg in ("--env", key)], image, *command],
                env=dict(os.environ, **env), stdin=subprocess.DEVNULL,
                capture_output=True, timeout=60, check=True)
            cid = proc.stdout.decode().strip()
            require(re.fullmatch(r"[a-f0-9]{64}", cid), "Invalid fixture container ID")
            containers[kind] = (cid, image)
            return cid

        def remove(kind):
            cid, image = containers[kind]
            obj = owned(cid, image, kind)
            if kind == "db":
                require(len(obj["Mounts"]) == 1, "Unexpected database mounts")
                mount = obj["Mounts"][0]
                require(mount["Type"] == "volume"
                        and mount["Destination"] == "/var/lib/postgresql/data"
                        and re.fullmatch(r"[a-f0-9]{64}", mount["Name"])
                        and run("docker", "ps", "-aq", "--no-trunc", "--filter",
                                "volume=" + mount["Name"]) == cid,
                        "Database volume not exclusive")
                run("docker", "rm", "-fv", cid, timeout=90)
            else:
                require(not obj["Mounts"], "Unexpected migration container mount")
                run("docker", "rm", "-f", cid, timeout=90)
            del containers[kind]

        def migrate(service, step, expected):
            kind = service + "-" + step
            env = {"DATABASE_URL": f"postgresql://{role}:{password}@rehearsal-db:5432/{role}",
                   "FRAMEPILOT_ENABLE_HOSTED_GENERATION": "0", "AI_GATEWAY_API_KEY": "",
                   "OLLAMA_BASE_URL": "http://127.0.0.1:1",
                   "FRAMEPILOT_ALLOW_HOST_OLLAMA": "0",
                   "FRAMEPILOT_ALLOW_REMOTE_OLLAMA": "0"}
            cid = create(kind, IMAGES[service],
                         ["--memory", "1g", "--entrypoint", "node", "--workdir", "/app/packages/storage",
                          "--cap-drop", "ALL", "--security-opt", "no-new-privileges"],
                         env, ("--import", "tsx", "src/cli.ts", "migrate"))
            obj = owned(cid, IMAGES[service], kind)
            require(not obj["Mounts"] and obj["Config"]["User"] == "node",
                    "Unsafe migration container")
            def safe_output(raw):
                if isinstance(raw, bytes):
                    raw = raw.decode("utf-8", errors="replace")
                return (raw or "").replace(env["DATABASE_URL"], "[private database URL]").replace(
                    password, "[private password]")

            diagnostic = out / (mode + "-" + kind + "-diagnostics.json")
            try:
                proc = subprocess.run(["docker", "start", "-a", cid],
                                      stdin=subprocess.DEVNULL, capture_output=True, timeout=180)
            except subprocess.TimeoutExpired as error:
                save(diagnostic, {"timedOut": True, "stdout": safe_output(error.stdout),
                                  "stderr": safe_output(error.stderr)})
                raise RuntimeError("Candidate migration timed out: " + kind) from None
            state = owned(cid, IMAGES[service], kind)["State"]
            details = {"commandExitCode": proc.returncode, "containerExitCode": state["ExitCode"],
                       "oomKilled": state["OOMKilled"], "stateError": safe_output(state["Error"]),
                       "stdout": safe_output(proc.stdout), "stderr": safe_output(proc.stderr)}
            save(diagnostic, details)
            if proc.returncode or state["ExitCode"] or state["OOMKilled"]:
                print(kind, json.dumps(details, indent=2), flush=True)
                raise RuntimeError("Candidate migration failed: " + kind)
            require(state["Status"] == "exited", "Migration process did not exit")
            data = [json.loads(line) for line in proc.stdout.decode().splitlines()
                    if line.startswith("{")]
            require(len(data) == 1 and data[0] == {"applied": expected, "status": "migrated"},
                    "Unexpected migration output")
            save(out / (mode + "-" + kind + ".json"), data[0])
            remove(kind)
            return data[0]

        try:
            net = run("docker", "network", "create", "--internal", "--driver", "bridge",
                      "--label", label, name)
            obj = json.loads(run("docker", "network", "inspect", net))[0]
            require(obj["Id"] == net and obj["Internal"] is True
                    and obj["Labels"].get(LABEL) == nonce and not obj.get("Containers"),
                    "Unsafe private network")
            db = create("db", db_image,
                        ["--memory", "512m", "--network-alias", "rehearsal-db"],
                        {"POSTGRES_USER": role, "POSTGRES_DB": role,
                         "POSTGRES_PASSWORD": password})
            obj = owned(db, db_image, "db")
            mounts = obj["Mounts"]
            prod_mounts = binding.old.info(before["production"]["db"][0])["Mounts"]
            require(len(mounts) == 1 and mounts[0]["Type"] == "volume"
                    and mounts[0]["Destination"] == "/var/lib/postgresql/data"
                    and mounts[0]["Name"] not in [m.get("Name") for m in prod_mounts],
                    "Unexpected database mount")
            run("docker", "start", db)
            deadline = time.monotonic() + 60
            while True:
                ready = subprocess.run(["docker", "exec", db, "pg_isready", "-h",
                                        "127.0.0.1", "-U", role, "-d", role],
                                       stdin=subprocess.DEVNULL, capture_output=True, timeout=10)
                if ready.returncode == 0:
                    break
                require(time.monotonic() < deadline, "Private database startup timeout")
                time.sleep(1)
            require(r.sql(db, role, "SELECT current_database() || '|' || current_user")
                    == role + "|" + role and r.sql(db, role,
                    "SELECT count(*) FROM pg_tables WHERE schemaname='public'") == "0",
                    "Restore target is not empty")
            if mode == "upgrade":
                with archive.open("rb") as stream:
                    subprocess.run(["docker", "exec", "-i", db, "pg_restore",
                                    "--single-transaction", "--exit-on-error",
                                    "--no-owner", "--no-acl", "-U", role, "-d", role],
                                   stdin=stream, capture_output=True, timeout=180, check=True)
                tables = r.database_inventory(db, role)
                sequences = r.sequence_inventory(db, role)
                ledger = r.ledger(db, role)
                require(tables == r.read(backup / "database-inventory.json")
                        and sequences == r.read(backup / "sequence-inventory.json")
                        and ledger == r.read(backup / "migration-ledger.json")
                        and [entry["version"] for entry in ledger] == list(range(1, 13)),
                        "Restored backup mismatch")
                save(out / "upgrade-before.json",
                     {"tables": tables, "sequences": sequences, "ledger": ledger})
            primary = "worker" if mode == "fresh" else "studio"
            secondary = "studio" if mode == "fresh" else "worker"
            applied = list(range(1, 18)) if mode == "fresh" else list(range(13, 18))
            migrate(primary, "apply", applied)
            actual = r.database_inventory(db, role)
            actual_seq = r.sequence_inventory(db, role)
            actual_ledger = r.ledger(db, role)
            require([entry["version"] for entry in actual_ledger] == list(range(1, 18))
                    and all(entry["sha256"] == r.digest(next(
                        (ROOT / "packages/storage/migrations").glob(
                            f'{entry["version"]:03d}_*.sql'))) for entry in actual_ledger),
                    "Migration ledger hash mismatch")
            require(NEW.issubset(actual) and all(actual[k]["rows"] == 0 for k in NEW),
                    "Unexpected new table contents")
            if mode == "upgrade":
                require(set(actual) == set(tables) | NEW
                        and all(actual[k] == v for k, v in tables.items()
                                if k != "framepilot_migrations")
                        and actual_seq == sequences and actual_ledger[:12] == ledger,
                        "Historical table, sequence or ledger changed")
            else:
                require(all(v["rows"] == 0 for k, v in actual.items()
                            if k != "framepilot_migrations"), "Fresh database contains data")
            migrate(secondary, "repeat", [])
            require(actual == r.database_inventory(db, role)
                    and actual_seq == r.sequence_inventory(db, role)
                    and actual_ledger == r.ledger(db, role), "Repeated migration changed data")
            r.idle(db, role)
            binding.old.pre.check_reservations(db, role)
            save(out / (mode + "-after.json"),
                 {"tables": actual, "sequences": actual_seq, "ledger": actual_ledger})
            result = {"applied": applied, "repeatMigration": [], "tables": len(actual),
                      "sequences": len(actual_seq), "newEmptyTables": sorted(NEW),
                      "primaryImage": IMAGES[primary], "repeatImage": IMAGES[secondary]}
            if mode == "upgrade":
                result.update(historicalTablesPreserved=len(tables) - 1,
                              historicalSequencesPreserved=len(sequences),
                              historicalLedgerEntriesPreserved=12)
            results[mode] = result
            print(mode, json.dumps(result), flush=True)
        finally:
            for kind in reversed(list(containers)):
                try:
                    remove(kind)
                except BaseException as error:
                    cleanup.append(kind + ": " + type(error).__name__)
            if net and not containers:
                try:
                    obj = json.loads(run("docker", "network", "inspect", net))[0]
                    require(obj["Id"] == net and obj["Labels"].get(LABEL) == nonce
                            and not obj.get("Containers"), "Unsafe network removal")
                    run("docker", "network", "rm", net)
                except BaseException as error:
                    cleanup.append("network: " + type(error).__name__)

    try:
        for mode in ("fresh", "upgrade"):
            binding.build.resources(18)
            qualify(mode)
            require(not cleanup, "Fixture cleanup failed")
    except BaseException as error:
        failure = str(error) if isinstance(error, RuntimeError) else type(error).__name__
        print("Rehearsal failed:", failure, flush=True)
    finally:
        unchanged = False
        try:
            after = binding.fingerprint()
            save(out / "production-after.json", after)
            unchanged = after == before
            require(unchanged, "Production changed")
            require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
                    and not run("docker", "network", "ls", "-q", "--filter", "label=" + LABEL),
                    "Fixture remains")
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == head, "Source changed")
        except BaseException as error:
            cleanup.append(str(error))
        passed = failure is None and not cleanup and set(results) == {"fresh", "upgrade"}
        save(out / "outcome.json", {"task": "FP-061", "commit": head,
             "candidateBuildCommit": BASE, "candidateImages": IMAGES,
             "passed": passed, "failure": failure, "cleanupErrors": cleanup,
             "results": results, "productionUnchanged": unchanged,
             "productionMigrationPerformed": False, "productionDeploymentPerformed": False,
             "realHostedRequests": 0, "historicalApiReadbackPassed": False,
             "riskDispositionApproved": False, "attestationsVerified": False})
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.iterdir()):
                if path.is_file() and path.name != "SHA256SUMS":
                    manifest.write(r.digest(path) + "  " + path.name + "\n")
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", r.digest(out / "SHA256SUMS"), flush=True)
    require(passed, "Migration rehearsal incomplete")


if __name__ == "__main__":
    main()
