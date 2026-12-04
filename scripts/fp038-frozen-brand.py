#!/usr/bin/env python3
"""FP-038 isolated frozen brand plan and restored migration qualification."""
import importlib.util
import json
import os
import re
import secrets
import subprocess
import sys
import tempfile
import time
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
spec = importlib.util.spec_from_file_location(
    "fp037_cutover", ROOT / "scripts/fp037-production-cutover.py")
old = importlib.util.module_from_spec(spec)
spec.loader.exec_module(old)
r, build = old.r, old.build
run, require, save = old.run, old.require, old.save
LABEL = "framepilot.fp038.frozen"
BACKUP = ROOT / "backups/fp037-predeploy-3ki61pbx"
ACCEPTED = ROOT / "tmp/fp037/production-cutover-yf18x32b"
PRIOR = ROOT / "tmp/fp038-slice2a-cz2cgddk"
PRIOR_SOURCE = ROOT / "tmp/fp038-slice2a-source-xLzPiKWn"
TABLES = {"brand_preset_versions", "revision_brand_presets", "frozen_brand_plans"}


SOURCE_FILES = {"focused-tests.log", "format.log", "full-tests.log", "lint.log",
                "outcome.json", "typecheck.log", "visual-metrics.log"}


def verify_source_evidence(directory):
    """Verify source-only evidence without requiring database-only artifacts."""
    seen = set()
    manifest = directory / "SHA256SUMS"
    require(manifest.is_file() and not manifest.is_symlink(),
            "Unsafe source evidence manifest")
    for line in manifest.read_text().splitlines():
        checksum, name = line.split("  ", 1)
        require(name in SOURCE_FILES and name not in seen
                and re.fullmatch(r"[a-f0-9]{64}", checksum),
                "Unexpected source evidence entry")
        path = directory / name
        require(path.is_file() and not path.is_symlink()
                and path.resolve().parent == directory.resolve(),
                "Unsafe source evidence file")
        require(r.digest(path) == checksum, "Source evidence checksum mismatch: " + name)
        seen.add(name)
    require(seen == SOURCE_FILES, "Incomplete source-only evidence")
    outcome = r.read(directory / "outcome.json")
    require(outcome["task"] == "FP-038" and outcome["slice"] == "2a"
            and outcome["commit"] == "f43e555bcdbc5af5d752ff37b8653c8df3b151db"
            and all(outcome[k] is True for k in (
                "passed", "formatPassed", "focusedTestsPassed", "fullRegressionPassed",
                "visualComparatorTestsPassed", "lintPassed", "typecheckPassed",
                "freshMigrationVerified", "upgradeMigrationVerified",
                "immutableVersionHistoryVerified", "concurrentAppendVerified",
                "productionUnchanged"))
            and all(outcome[k] is False for k in (
                "productionMigrationPerformed", "productionDeploymentPerformed",
                "additionalInference", "draftIntegrationImplemented",
                "studioIntegrationImplemented", "rendererIntegrationImplemented")),
            "Prior source qualification not accepted")
    return outcome


def fingerprint():
    snap = build.recovery.production_snapshot()
    require(snap["db"][1] == old.pre.POSTGRES
            and all(snap[k][1] == old.pre.APPROVED[k] for k in ("studio", "worker")),
            "Unexpected production identities")
    db = snap["db"][0]
    old.pre.check_reservations(db, "framepilot")
    r.idle(db, "framepilot")
    ledger = r.ledger(db, "framepilot")
    require([entry["version"] for entry in ledger] == list(range(1, 13)),
            "Production must remain on migration 12")
    return {"production": snap, "database": r.database_inventory(db, "framepilot"),
            "sequences": r.sequence_inventory(db, "framepilot"), "ledger": ledger,
            "media": r.media_inventory(ROOT / "data"),
            "configuration": r.digest(ROOT / ".env"),
            "models": {p: r.digest(ROOT / p) for p in old.pre.MODELS}}


def main():
    require(not sys.argv[1:], "No arguments expected")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Expected local Apple Silicon Docker Desktop")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected synchronized clean main")
    for directory, count in ((BACKUP, 23), (ACCEPTED, 15)):
        require(old.compiled.verified_manifest(directory) == count, "Retained evidence mismatch")
        require(r.read(directory / "outcome.json")["passed"] is True, "Prior outcome not accepted")
    source = ROOT / "tmp/fp038-slice3c1-source-BatFqfBC"
    exports = ROOT / "tmp/fp038-slice3c1-export-eZrfRE3Y"
    build.verified_manifest(source, 11)
    build.verified_manifest(exports, 37)
    s, e = r.read(source / "outcome.json"), r.read(exports / "outcome.json")
    require(s["passed"] is True and e["passed"] is True
            and s["commit"] == e["qualificationCheckout"] == "f4dc2135c7b0d4273fc73b726b2f526f26733281"
            and s["actualMp4ExportsVerified"] == 4 and s["decodedVideoFramesVerified"] == 1200
            and Path(s["exportEvidence"]).resolve() == exports.resolve()
            and r.digest(exports / "SHA256SUMS") == s["exportManifestSha256"]
            and s["productionUnchanged"] is True, "Prior export evidence incomplete")
    print("PASS: Accepted branded exports and source evidence verified.", flush=True)
    require(not run("git", "diff", "--name-only", "f4dc213", head, "--",
                    "apps", "packages/video", "packages/timeline", "packages/schemas",
                    "Dockerfile", "compose.yaml", "package.json", "pnpm-lock.yaml"),
            "Unexpected runtime scope change")
    before = fingerprint()
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
            and not run("docker", "network", "ls", "-q", "--filter", "label=" + LABEL),
            "Existing fixture requires inspection")
    build.fixture_clear()
    build.resources(20)
    out = Path(tempfile.mkdtemp(prefix="fp038-slice3c2a-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    results, cleanup, retained = {}, [], {}
    failure = None

    def qualify(mode):
        nonce = secrets.token_hex(8)
        role, name = "fp038_" + nonce, "fp038-preset-" + nonce
        password = secrets.token_hex(24)
        network = None
        cid = None
        try:
            network = run("docker", "network", "create", "--driver", "bridge",
                          "--label", LABEL + "=" + nonce, name)
            retained[mode + "-network"] = network
            net = json.loads(run("docker", "network", "inspect", network))[0]
            require(net["Id"] == network and net["Labels"].get(LABEL) == nonce
                    and not net.get("Containers"), "Unexpected private network")
            proc = subprocess.run(
                ["docker", "create", "--pull=never", "--name", name,
                 "--label", LABEL + "=" + nonce, "--network", network,
                 "--memory", "512m", "--publish", "127.0.0.1::5432",
                 "--env", "POSTGRES_USER=" + role, "--env", "POSTGRES_DB=" + role,
                 "--env", "POSTGRES_PASSWORD", old.pre.POSTGRES],
                cwd=ROOT, env=dict(os.environ, POSTGRES_PASSWORD=password),
                stdin=subprocess.DEVNULL, capture_output=True, timeout=60)
            require(proc.returncode == 0, "Private database creation failed")
            cid = proc.stdout.decode().strip()
            require(re.fullmatch(r"[a-f0-9]{64}", cid), "Invalid private container ID")
            retained[mode + "-container"] = cid

            def owned():
                obj = old.info(cid)
                require(cid not in [before["production"][k][0] for k in ("db", "studio", "worker")]
                        and obj["Id"] == cid and obj["Image"] == old.pre.POSTGRES
                        and obj["Config"]["Labels"].get(LABEL) == nonce
                        and obj["Name"] == "/" + name, "Private container ownership mismatch")
                return obj

            obj = owned()
            production_mounts = old.info(before["production"]["db"][0])["Mounts"]
            require(len(obj["Mounts"]) == 1 and obj["Mounts"][0]["Type"] == "volume"
                    and obj["Mounts"][0]["Destination"] == "/var/lib/postgresql/data"
                    and obj["Mounts"][0]["Name"] not in [m.get("Name") for m in production_mounts]
                    and not obj["HostConfig"]["Privileged"], "Unsafe private database mount")
            run("docker", "start", cid)
            obj = owned()
            bindings = obj["NetworkSettings"]["Ports"]["5432/tcp"]
            require(len(bindings) == 1 and bindings[0]["HostIp"] == "127.0.0.1"
                    and int(bindings[0]["HostPort"]) > 1024
                    and int(bindings[0]["HostPort"]) != 5433
                    and set(obj["NetworkSettings"]["Networks"]) == {name},
                    "Unsafe test database exposure")
            port = bindings[0]["HostPort"]
            deadline = time.monotonic() + 60
            while True:
                ready = subprocess.run(["docker", "exec", cid, "pg_isready", "-h",
                                        "127.0.0.1", "-U", role, "-d", role],
                                       stdin=subprocess.DEVNULL, capture_output=True, timeout=10)
                if ready.returncode == 0:
                    break
                require(time.monotonic() < deadline, "Private database startup timeout")
                time.sleep(1)
            require(r.sql(cid, role, "SELECT current_database() || '|' || current_user") ==
                    role + "|" + role and
                    r.sql(cid, role, "SELECT count(*) FROM pg_tables WHERE schemaname='public'") == "0",
                    "Test database is not empty")
            if mode == "upgrade":
                archive = BACKUP / "database.dump"
                require(r.digest(archive) == r.read(BACKUP / "backup-fingerprints.json")[archive.name],
                        "Backup archive changed")
                with archive.open("rb") as stream:
                    restored = subprocess.run(
                        ["docker", "exec", "-i", cid, "pg_restore", "--single-transaction",
                         "--exit-on-error", "--no-owner", "--no-acl", "-U", role, "-d", role],
                        stdin=stream, capture_output=True, timeout=120)
                require(restored.returncode == 0, "Private restore failed")
                tables = r.database_inventory(cid, role)
                sequences = r.sequence_inventory(cid, role)
                ledger = r.ledger(cid, role)
                require(tables == r.read(BACKUP / "database-inventory.json")
                        and sequences == r.read(BACKUP / "sequence-inventory.json")
                        and ledger == r.read(BACKUP / "migration-ledger.json"),
                        "Restored migration-12 fingerprints differ")
                save(out / "upgrade-before.json", {"tables": tables, "sequences": sequences,
                                                   "ledger": ledger})
            proc = subprocess.run(
                ["pnpm", "--filter", "@framepilot/storage", "exec", "tsx",
                 "src/frozen-brand-smoke.ts"], cwd=ROOT,
                env=dict(os.environ, FP038_TEST_ROLE=role, FP038_TEST_MODE=mode,
                         FP038_DATABASE_URL=f"postgresql://{role}:{password}@127.0.0.1:{port}/{role}"),
                stdin=subprocess.DEVNULL, capture_output=True, timeout=180)
            # Do not persist uncontrolled database error text or connection credentials.
            if proc.returncode:
                raise RuntimeError("Private brand binding smoke failed: " + mode + " (exit "
                                   + str(proc.returncode) + ")")
            payload = json.loads(proc.stdout)
            require(payload["status"] == "verified" and payload["mode"] == mode
                    and payload["applied"] == (list(range(1,16)) if mode == "fresh" else [13,14,15])
                    and payload["repeatMigration"] == [], "Incomplete migration result")
            if mode == "fresh":
                require(all(payload[k] is True for k in ("exactHistoricalVersion",
                        "activeAndPendingGuards", "optimisticConcurrency", "atomicRollback",
                        "themeDriftRejected", "approvedBindingImmutable", "exactForkInheritance",
                        "forkIsolation", "prematureMediaBlocked", "noMediaOrFrozenWrites",
                        "immutableBrandPlan", "idempotentConcurrentFreeze", "exactPresetAndApprovedContent",
                        "missingOrDifferentAssetRejected", "changedPlanIdConflict",
                        "newerPresetDoesNotChangeSnapshot", "directForgedBindingRejected", "legacyRoutingBlocked")),
                        "Incomplete binding smoke results")
            actual = r.database_inventory(cid, role)
            actual_ledger = r.ledger(cid, role)
            require([entry["version"] for entry in actual_ledger] == list(range(1,16)),
                    "Unexpected test migration ledger")
            if mode == "fresh":
                require(actual["brand_preset_versions"]["rows"] == 3
                        and actual["frozen_brand_plans"]["rows"] == 1
                        and actual["revision_brand_presets"]["rows"] == 2
                        and actual["frozen_manifests"]["rows"] == 0
                        and actual["workflow_scene_media"]["rows"] == 0,
                        "Unexpected binding fixture inventory")
            else:
                require(set(actual) == set(tables) | TABLES
                        and all(actual[k]["rows"] == 0 for k in TABLES)
                        and all(actual[k] == v for k,v in tables.items() if k != "framepilot_migrations")
                        and actual_ledger[:-3] == ledger
                        and r.sequence_inventory(cid, role) == sequences,
                        "Migration changed historical data")
                payload["historicalTablesPreserved"] = len(tables) - 1
                payload["priorMigrationEntriesPreserved"] = 12
                payload["sequencesPreserved"] = len(sequences)
            save(out / (mode + "-after.json"), {"tables": actual, "ledger": actual_ledger})
            save(out / (mode + "-result.json"), payload)
            results[mode] = payload
            print(json.dumps(payload, indent=2), flush=True)
        finally:
            if cid:
                try:
                    owned()
                    run("docker", "rm", "-fv", cid, timeout=90)
                    retained.pop(mode + "-container", None)
                except BaseException as error:
                    cleanup.append("Remove test container: " + type(error).__name__)
            if network:
                try:
                    net = json.loads(run("docker", "network", "inspect", network))[0]
                    require(net["Id"] == network and net["Labels"].get(LABEL) == nonce
                            and not net.get("Containers"), "Unsafe network removal")
                    run("docker", "network", "rm", network)
                    retained.pop(mode + "-network", None)
                except BaseException as error:
                    cleanup.append("Remove test network: " + type(error).__name__)

    try:
        for mode in ("fresh", "upgrade"):
            build.resources(18)
            qualify(mode)
            require(not cleanup and not retained, "Fixture cleanup failed")
    except BaseException as error:
        failure = str(error)
        print("QUALIFICATION FAILED:", failure, flush=True)
    finally:
        try:
            after = fingerprint()
            save(out / "production-after.json", after)
            require(before == after, "Production fingerprint changed")
            require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
                    and not run("docker", "network", "ls", "-q", "--filter", "label=" + LABEL),
                    "Disposable infrastructure retained")
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == head, "Source changed")
            save(out / "resources-after.json", build.resources(18))
        except BaseException as error:
            cleanup.append(str(error))
        passed = failure is None and not cleanup and not retained and set(results) == {"fresh", "upgrade"}
        save(out / "outcome.json", {"passed": passed, "failure": failure, "cleanupErrors": cleanup,
             "retained": retained, "result": results, "qualificationCheckout": head,
             "productionMigrationPerformed": False, "productionDeploymentPerformed": False,
             "additionalInference": False})
        with (out / "SHA256SUMS").open("w") as manifest:
            for path in sorted(out.iterdir()):
                if path.name != "SHA256SUMS" and path.is_file() and not path.is_symlink():
                    manifest.write(r.digest(path) + "  " + path.name + "\n")
        print("Evidence directory:", out, flush=True)
    require(passed, "Frozen brand plan database qualification incomplete")
    print("FP-038 SLICE 3C2A DATABASE QUALIFICATION VERIFIED; PRODUCTION UNCHANGED", flush=True)


if __name__ == "__main__":
    main()
