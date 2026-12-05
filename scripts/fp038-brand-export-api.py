#!/usr/bin/env python3
"""FP-038 isolated Studio branded export delivery and restored migration qualification."""
import ast
import difflib
import importlib.util
import signal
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
    "binding", ROOT / "scripts/fp038-brand-binding.py")
binding = importlib.util.module_from_spec(spec)
spec.loader.exec_module(binding)
old, r, build = binding.old, binding.r, binding.build
run, require, save = binding.run, binding.require, binding.save
fingerprint = binding.fingerprint
LABEL = "framepilot.fp038.brand-export-api"
BACKUP = ROOT / "backups/fp037-predeploy-3ki61pbx"
ACCEPTED = ROOT / "tmp/fp037/production-cutover-yf18x32b"
TABLES = {"brand_preset_versions", "revision_brand_presets", "frozen_brand_plans",
          "brand_render_attempts", "brand_exports", "brand_media_results"}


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
    base = "6a2d9da4b1f9883695cdb495e37eee271a4da07b"
    prior = ROOT / "tmp/fp038-slice4c1-80_spcoa"
    require(old.compiled.verified_manifest(prior) == 16, "Prior API evidence mismatch")
    s = r.read(prior / "outcome.json")
    require(s["passed"] is True and s["qualificationCheckout"] == base
            and s["failure"] is None and not s["cleanupErrors"] and not s["retained"]
            and len(s["sourceChecks"]) == 7 and all(s["sourceChecks"].values())
            and s["productionUnchanged"] is True
            and s["result"] == {"fresh": r.read(prior / "fresh-result.json"),
                                "upgrade": r.read(prior / "upgrade-result.json")}
            and r.read(prior / "production-before.json") == r.read(prior / "production-after.json"),
            "Prior branded production API evidence incomplete")
    changed = set(run("git", "diff", "--name-only", base, head).splitlines())
    require(changed == {"packages/schemas/src/brand-api.ts",
                        "packages/storage/src/brand-render-queue.ts", "apps/studio/lib/local-api.ts",
                        "apps/studio/lib/media-response.ts", "apps/studio/lib/local-api.test.ts",
                        "apps/worker/src/brand-export-api-smoke.ts",
                        "scripts/fp038-brand-export-api.py", "docs/brand-presets.md", "todo.md"},
            "Unexpected implementation scope")
    require(len(list((ROOT / "packages/storage/migrations").glob("*.sql"))) == 17,
            "Unexpected migration count")
    for path in (ROOT / "scripts").glob("*.py"):
        ast.parse(path.read_text(), filename=str(path))
    run("git", "diff", "--check")
    patches = []
    for name in sorted(changed):
        if not name.endswith((".ts", ".tsx", ".md")):
            continue
        previous = (ROOT / name).read_bytes()
        formatted = subprocess.check_output(
            ["pnpm", "exec", "prettier", "--stdin-filepath", name],
            cwd=ROOT, input=previous, timeout=60)
        if previous != formatted:
            patches.extend(difflib.unified_diff(
                previous.decode().splitlines(keepends=True),
                formatted.decode().splitlines(keepends=True),
                fromfile="a/" + name, tofile="b/" + name))
    if patches:
        folder = Path(tempfile.mkdtemp(prefix="FP038-4c2-FORMATTING-", dir=ROOT / "tmp"))
        patch = folder / "FP038-4c2-formatting.patch"
        patch.write_text("".join(patches))
        require(not run("git", "status", "--porcelain"), "Source changed")
        print("Formatting corrections required; no tracked files changed.", flush=True)
        print("REQUIRED ATTACHMENT:", patch.name, flush=True)
        print("Attachment folder:", folder, flush=True)
        subprocess.run(["open", str(folder)], check=True)
        sys.exit(2)
    print("PASS: Accepted branded production API evidence and unchanged migrations.", flush=True)
    before = fingerprint()
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
            and not run("docker", "network", "ls", "-q", "--filter", "label=" + LABEL),
            "Existing fixture requires inspection")
    build.fixture_clear()
    build.resources(20)
    out = Path(tempfile.mkdtemp(prefix="fp038-slice4c2-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    results, cleanup, retained = {}, [], {}
    checks = {}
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
                ["pnpm", "--filter", "@framepilot/worker", "exec", "tsx",
                 "src/brand-export-api-smoke.ts"], cwd=ROOT,
                env=dict(os.environ, FP038_TEST_ROLE=role, FP038_TEST_MODE=mode, FP038_TARGET=str(out),
                         FP038_DATABASE_URL=f"postgresql://{role}:{password}@127.0.0.1:{port}/{role}"),
                stdin=subprocess.DEVNULL, capture_output=True, timeout=180)
            # Accept only explicitly structured, bounded diagnostic fields.
            # Never persist raw stdout/stderr from a failed database process.
            if proc.returncode:
                diagnostic = {"stage": "unavailable", "code": "UNKNOWN",
                              "line": None, "column": None}
                for line in proc.stderr.decode(errors="replace").splitlines():
                    if not line.startswith("FP038_DIAGNOSTIC "):
                        continue
                    try:
                        candidate = json.loads(line[len("FP038_DIAGNOSTIC "):])
                        if (isinstance(candidate, dict) and set(candidate) == set(diagnostic)
                                and isinstance(candidate["stage"], str)
                                and re.fullmatch(r"[a-z-]{1,40}", candidate["stage"])
                                and isinstance(candidate["code"], str)
                                and re.fullmatch(r"[A-Z0-9_]{1,20}", candidate["code"])
                                and all(candidate[k] is None or
                                        (type(candidate[k]) is int and 1 <= candidate[k] <= 99999)
                                        for k in ("line", "column"))):
                            diagnostic = candidate
                    except (ValueError, TypeError):
                        continue
                save(out / (mode + "-diagnostic.json"), diagnostic)
                print("SAFE DATABASE DIAGNOSTIC:", json.dumps(diagnostic), flush=True)
                raise RuntimeError("Private brand export API smoke failed: " + mode + " (exit "
                                   + str(proc.returncode) + "), stage=" + diagnostic["stage"]
                                   + ", code=" + diagnostic["code"]
                                   + ", line=" + str(diagnostic["line"]))
            payload = json.loads(proc.stdout)
            require(payload["status"] == "verified" and payload["mode"] == mode
                    and payload["applied"] == (list(range(1,18)) if mode == "fresh" else [13,14,15,16,17])
                    and payload["repeatMigration"] == [], "Incomplete migration result")
            if mode == "fresh":
                require(all(payload[k] is True for k in ("approvedBindingRequired",
                        "approvedApiSubmission", "exactPresetDigestFenced", "preparedPlanReadback",
                        "unrelatedFrozenPlanRejected", "renderApiSubmission", "duplicateRenderRejected",
                        "renderStatusAndCancellation", "completedExportIdentity", "legacyExportNamespaceIsolated",
                        "cancellationFenced", "atomicBrandFreezeVerified", "brandRenderHandoffVerified",
                        "legacyRenderBlocked", "reconnectVerified", "publicationRollbackVerified",
                        "brandedExportDetailVerified", "allEightFilesDelivered", "allEightRangesVerified",
                        "rangeValidatorsVerified", "streamCancellationVerified", "tamperedBytesRejected",
                        "missingFilesRejected", "linksRejected", "unrelatedExportHidden",
                        "exportReconnectVerified"))
                        and payload["actualVideoDecodePerformed"] is False
                        and payload["inferencePerformed"] is False,
                        "Incomplete Studio branded production API qualification")
            actual = r.database_inventory(cid, role)
            actual_ledger = r.ledger(cid, role)
            require([entry["version"] for entry in actual_ledger] == list(range(1,18)),
                    "Unexpected test migration ledger")
            if mode == "fresh":
                require(actual["brand_preset_versions"]["rows"] == 2
                        and actual["revision_brand_presets"]["rows"] == 1
                        and actual["frozen_brand_plans"]["rows"] == 2
                        and actual["brand_media_results"]["rows"] == 1
                        and actual["brand_render_attempts"]["rows"] == 2
                        and actual["brand_exports"]["rows"] == 2
                        and actual["workflow_scene_media"]["rows"] == 2
                        and all(actual[k]["rows"] == 0 for k in (
                            "frozen_manifests", "render_attempts", "exports")),
                        "Unexpected branded production API inventory")
            else:
                require(set(actual) == set(tables) | TABLES
                        and all(actual[k]["rows"] == 0 for k in TABLES)
                        and all(actual[k] == v for k,v in tables.items() if k != "framepilot_migrations")
                        and actual_ledger[:-5] == ledger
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
        for name, args in (
            ("format", ["pnpm", "format:check"]),
            ("typecheck", ["pnpm", "typecheck"]),
            ("focused", ["pnpm", "exec", "vitest", "run",
                         "apps/studio/lib/local-api.test.ts",
                         "apps/studio/lib/media-response.test.ts",
                         "packages/storage/src/brand-media.test.ts",
                         "packages/storage/src/queue.test.ts",
                         "packages/schemas/src/api-contracts.test.ts"]),
            ("full-tests", ["pnpm", "test"]),
            ("lint", ["pnpm", "lint"]),
            ("visual-metrics", ["node", "--test",
                                "packages/video/scripts/visual-metrics.test.mjs"]),
            ("evidence-tests", ["python3", "-B", "-m", "unittest", "discover",
                                "-s", "scripts", "-p", "test_fp038_source_evidence.py", "-v"]),
        ):
            print("\n=== " + name + " ===", flush=True)
            log = out / (name + ".log")
            with log.open("wb") as stream:
                child = subprocess.Popen(args, cwd=ROOT, stdin=subprocess.DEVNULL,
                                         stdout=stream, stderr=subprocess.STDOUT,
                                         start_new_session=True)
                try:
                    code = child.wait(timeout=300)
                except BaseException:
                    try:
                        os.killpg(child.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    child.wait(timeout=30)
                    raise
                finally:
                    stream.flush()
                    print(log.read_text(errors="replace"), flush=True)
            require(code == 0, name + " failed")
            checks[name] = True
        require(not run("git", "status", "--porcelain"), "Source changed")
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
            snapshot = after["production"]
            old.wait_ready(snapshot["studio"][0], snapshot["worker"][0])
            old.health()
            build.fixture_clear()
            require(run("git", "rev-parse", "origin/main") == head, "Remote advanced")
            save(out / "resources-after.json", build.resources(18))
        except BaseException as error:
            cleanup.append(str(error))
        passed = (failure is None and not cleanup and not retained
                  and len(checks) == 7 and set(results) == {"fresh", "upgrade"})
        save(out / "outcome.json", {"passed": passed, "failure": failure, "cleanupErrors": cleanup,
             "retained": retained, "result": results, "qualificationCheckout": head,
             "sourceChecks": checks, "syntheticTransportFixturesOnly": True,
             "productionUnchanged": (out / "production-after.json").is_file()
                 and r.read(out / "production-after.json") == before,
             "productionMigrationPerformed": False, "productionDeploymentPerformed": False,
             "additionalInference": False})
        with (out / "SHA256SUMS").open("w") as manifest:
            for path in sorted(out.rglob("*")):
                if path.name != "SHA256SUMS" and path.is_file() and not path.is_symlink():
                    manifest.write(r.digest(path) + "  " + str(path.relative_to(out)) + "\n")
        print("Evidence directory:", out, flush=True)
    subprocess.run(["shasum", "-a", "256", "-c", "SHA256SUMS"], cwd=out, check=True)
    print(json.dumps(r.read(out / "outcome.json"), indent=2), flush=True)
    for mode in ("fresh", "upgrade"):
        diagnostic_path = out / (mode + "-diagnostic.json")
        if diagnostic_path.is_file():
            diagnostic = r.read(diagnostic_path)
            line = diagnostic["line"]
            if isinstance(line, int):
                source = (ROOT / "apps/worker/src/brand-export-api-smoke.ts").read_text().splitlines()
                for number in range(max(1, line-5), min(len(source), line+5)+1):
                    print((">>> " if number == line else "    ") + str(number) + ": " + source[number-1])
    require(passed, "Brand export API qualification incomplete")
    print("FP-038 SLICE 4C2 SOURCE AND DATABASE QUALIFICATION VERIFIED; PRODUCTION UNCHANGED", flush=True)


if __name__ == "__main__":
    main()
