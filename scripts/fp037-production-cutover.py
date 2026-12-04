#!/usr/bin/env python3
"""Approved private FP-037 exact-image application cutover; no schema migration."""
import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
def load(name, file):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


static = load("fp037_static", "fp037-static-parity.py")
pre, build, security, compiled, r = static.pre, static.build, static.security, static.compiled, static.r
old_cutover = load("fp036_cutover_helpers", "fp036-production-cutover.py")
run, require, save, inspect = build.run, build.require, build.save, build.inspect
info, environment, service_id = old_cutover.info, old_cutover.environment, old_cutover.service_id
verify_service, runtime, safe_runtime = old_cutover.verify_service, old_cutover.runtime, old_cutover.safe_runtime
health, wait_ready = old_cutover.health, old_cutover.wait_ready
COMPOSE = build.recovery.COMPOSE
BACKUP = static.BACKUP
PARITY = ROOT / "tmp/fp037/static-parity-maqmfj3v"
ORIGIN = "http://127.0.0.1:3000"
LABEL = "framepilot.fp037.cutover"
SERVICES = ("studio", "worker")


def verify_parity(baseline, checkout):
    require(compiled.verified_manifest(PARITY) == 37, "Static evidence inventory mismatch")
    outcome = r.read(PARITY / "outcome.json")
    require(outcome["passed"] is True and outcome["failure"] is None
            and outcome["cleanupErrors"] == [] and outcome["retainedContainers"] == {}
            and outcome["staticIllustrationParityVerified"] is True
            and outcome["images"] == {"parent": build.PARENTS["worker"]["id"],
                                      "candidate": pre.APPROVED["worker"]}
            and outcome["candidateImages"] == pre.APPROVED
            and outcome["sourceCommit"] == build.SOURCE
            and outcome["qualificationCheckout"] == "7466ffc41d71a8df46457964ce4229750bcdd067"
            and outcome["backup"] == str(BACKUP)
            and outcome["backupManifestSha256"] == r.digest(BACKUP / "SHA256SUMS")
            and all(outcome[k] is False for k in ("additionalInference",
                "productionCutoverPerformed", "productionMigrationApplied")),
            "Static parity acceptance mismatch")
    require(baseline == r.read(PARITY / "production-before.json")
            == r.read(PARITY / "production-after.json"), "Static production baseline mismatch")
    comparisons = r.read(PARITY / "comparisons.json")
    require(comparisons == outcome["comparisons"]
            and set(comparisons) == set(static.ORIENTATIONS), "Static comparison inventory mismatch")
    for orientation in static.ORIENTATIONS:
        require(comparisons[orientation] == {
            k: {"frames": 60, "differentRgbFrames": [], "exactDecodedRgbParity": True}
            for k in ("legacyAbsentMotion", "explicitStatic")}, "Static parity not accepted")
        hashes = []
        for mode in ("parent", "candidate", "explicit"):
            path = PARITY / (orientation + "-" + mode + ".rgb.framemd5")
            frames = [line.rsplit(",", 1)[-1].strip() for line in path.read_text().splitlines()
                      if line and not line.startswith("#")]
            require(len(frames) == 60 and all(re.fullmatch(r"[a-f0-9]{32}", h) for h in frames),
                    "Static frame inventory mismatch")
            hashes.append(frames)
        require(hashes[0] == hashes[1] == hashes[2], "Static RGB frame evidence differs")
    run("git", "merge-base", "--is-ancestor", outcome["qualificationCheckout"], checkout)
    print("PASS: Static parity evidence, 240 frame comparisons.", flush=True)


def main():
    require(sys.argv[1:] == ["--apply-approved-fp037"],
            "Explicit approved cutover flag required")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Expected local Apple Silicon Docker Desktop")
    require(not any(os.environ.get(k) for k in ("COMPOSE_FILE", "COMPOSE_ENV_FILES",
                                               "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES"))
            and not any((ROOT / name).exists() or (ROOT / name).is_symlink()
                        for name in ("compose.override.yaml", "compose.override.yml",
                                     "docker-compose.override.yaml", "docker-compose.override.yml")),
            "Unexpected Compose override")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain")
            and head == run("git", "rev-parse", "origin/main"), "Expected clean synchronized main")
    require(not run("git", "diff", "--name-only", build.SOURCE,
                    head, "--", "apps", "packages", "examples", "Dockerfile", "compose.yaml",
                    ".dockerignore", ".npmrc", "pnpm-lock.yaml", "package.json", "pnpm-workspace.yaml"),
            "Runtime source differs from qualified candidate")
    baseline = build.recovery.production_snapshot()
    candidates = security.verify_source(baseline)
    require(security.EXPECTED == pre.APPROVED and baseline["db"][1] == pre.POSTGRES,
            "Approved image binding differs")
    build.accepted_evidence(baseline)
    build.verified_manifest(compiled.SECURITY, 9)
    reviewed = r.read(compiled.SECURITY / "outcome.json")
    require(all(reviewed[k] is True for k in ("passed", "retainedSecurityEvidenceVerified",
            "targetedFixesScannerVerified", "resourceGatePassed", "productionUnchanged"))
            and reviewed["candidateImages"] == pre.APPROVED
            and reviewed["sourceCommit"] == build.SOURCE
            and baseline == r.read(compiled.SECURITY / "production-before.json")
            == r.read(compiled.SECURITY / "production-after.json"),
            "Retained security qualification mismatch")
    for orientation, directory in pre.RUNTIME.items():
        compiled.verified_manifest(directory)
        pre.check_runtime_outcome(r.read(directory / "outcome.json"), orientation)
        require(baseline == r.read(directory / "production-before.json")
                == r.read(directory / "production-after.json"), "Runtime baseline mismatch")
    static.verify_backup(baseline)
    verify_parity(baseline, head)
    accepted = r.read(BACKUP / "outcome.json")
    require(accepted["result"]["historicalFiles"] > 0
            and accepted["result"]["historicalFiles"] == accepted["result"]["historicalRanges"]
            == accepted["result"]["additionalRangeChecksPerType"],
            "Incomplete backup historical coverage")
    fingerprints = r.read(BACKUP / "backup-fingerprints.json")
    require(set(fingerprints) == {"database.dump", "media.tar.gz"}, "Archive inventory mismatch")
    for name, fingerprint in fingerprints.items():
        require(r.digest(BACKUP / name) == fingerprint, "Backup archive changed")
    tables = r.read(BACKUP / "database-inventory.json")
    sequences = r.read(BACKUP / "sequence-inventory.json")
    files = r.read(BACKUP / "media-inventory.json")
    old_ledger = r.read(BACKUP / "migration-ledger.json")
    ids = r.read(BACKUP / "record-ids.json")
    model_hashes = r.read(BACKUP / "model-fingerprints.json")
    env_hash = r.read(BACKUP / "environment-fingerprint.json")["sha256"]
    historical = r.read(BACKUP / "historical-before.json")
    require(tables == r.read(BACKUP / "restored-database-inventory.json")
            and sequences == r.read(BACKUP / "restored-sequence-inventory.json")
            and old_ledger == r.read(BACKUP / "restored-ledger.json")
            and [entry["version"] for entry in old_ledger] == list(range(1,13))
            and historical == r.read(BACKUP / "historical-restored.json")
            and r.media_inventory(BACKUP / "restored-media") == files,
            "Restored evidence mismatch")
    require(build.recovery.production_snapshot() == baseline
            and baseline == r.read(BACKUP / "production-before.json")
            == r.read(BACKUP / "production-after.json"), "Production baseline changed")
    db = baseline["db"][0]
    db_before = verify_service(db, "db", baseline["db"][1])
    require(len(db_before["Mounts"]) == 1 and db_before["Mounts"][0]["Type"] == "volume"
            and db_before["Mounts"][0]["Destination"] == "/var/lib/postgresql/data",
            "Production DB volume mismatch")
    old = {service: verify_service(baseline[service][0], service, build.PARENTS[service]["id"])
           for service in SERVICES}
    require({k: (db_before if k == "db" else old[k])["Mounts"]
             for k in ("db", *SERVICES)} == r.read(BACKUP / "production-mounts.json"),
            "Production mounts differ from backup")
    for service in SERVICES:
        safe_runtime(old[service], service)
        require(inspect(candidates[service]["tag"])["Id"] == security.EXPECTED[service]
                and inspect(build.PARENTS[service]["tag"])["Id"] == baseline[service][1]
                and inspect("framepilot-" + service + ":latest")["Id"] == baseline[service][1],
                "Candidate/rollback/alias identity mismatch")
    # Inspect resolved Compose in memory only. Never print passwords.
    proc = subprocess.run([*COMPOSE, "config", "--format", "json"], cwd=ROOT,
                          stdin=subprocess.DEVNULL, capture_output=True, timeout=30)
    require(proc.returncode == 0, "Compose configuration inspection failed")
    config = json.loads(proc.stdout)
    for service in SERVICES:
        declared = config["services"][service]["environment"]
        actual = environment(old[service])
        require(all(actual.get(k) == str(v) for k, v in declared.items())
                and set(k for k in actual if k.startswith(("FRAMEPILOT_", "FP_NATIVE_",
                        "OLLAMA_", "DATABASE_URL"))) == set(declared),
                "Compose environment differs from deployed configuration")
        service_config = config["services"][service]
        require(service_config.get("image") in (None, "framepilot-" + service,
                                                  "framepilot-" + service + ":latest"),
                "Unexpected Compose service image")
    del config, proc
    networks = set(db_before["NetworkSettings"]["Networks"])
    require(len(networks) == 1 and all(set(old[s]["NetworkSettings"]["Networks"]) == networks
                for s in SERVICES), "Unexpected production network")
    network = next(iter(networks))
    net = json.loads(run("docker", "network", "inspect", network))[0]
    require(net["Labels"].get("com.docker.compose.project") == "framepilot"
            and set(net["Containers"]) == {baseline[k][0] for k in ("db", *SERVICES)}
            and "db" in db_before["NetworkSettings"]["Networks"][network]["Aliases"],
            "Unexpected Compose network membership")
    build.fixture_clear()
    security.scout_idle()
    for label in (LABEL, pre.LABEL, static.LABEL):
        require(not run("docker", "ps", "-aq", "--filter", "label=" + label)
                and not run("docker", "network", "ls", "-q", "--filter", "label=" + label),
                "Retained fixture: " + label)
    compiled.port_clear()
    build.resources(20)
    media = ROOT / "data"
    require(not (media / ".native-illustration.lock").exists()
            and not (media / ".native-illustration.lock").is_symlink(), "Native lock present")

    def verify_data():
        actual = r.database_inventory(db, "framepilot")
        ledger = r.ledger(db, "framepilot")
        require(actual == tables and ledger == old_ledger
                and actual["native_workload_reservation"]["rows"] == 0,
                "Production database changed since backup")
        pre.check_reservations(db, "framepilot")
        require(r.sequence_inventory(db, "framepilot") == sequences
                and r.inventory_ids(db, "framepilot") == ids
                and r.media_inventory(media) == files
                and {p: r.digest(ROOT / p) for p in r.MODELS} == model_hashes
                and r.digest(ROOT / ".env") == env_hash, "Production data/configuration changed")
        r.idle(db, "framepilot")
        return actual, ledger

    verify_data()
    health_before = health()
    require(r.historical(ORIGIN, ids, media) == historical, "Production historical API changed")
    boundary_count = pre.boundaries(ORIGIN, ids, media)
    require(boundary_count == accepted["result"]["additionalRangeChecksPerType"],
            "Historical boundary coverage differs")
    out = Path(tempfile.mkdtemp(prefix="production-cutover-", dir=ROOT / "tmp/fp037"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", baseline)
    save(out / "health-before.json", health_before)
    save(out / "backup-binding.json", {"directory": str(BACKUP),
         "manifestSha256": r.digest(BACKUP / "SHA256SUMS"), "archives": fingerprints})
    save(out / "static-binding.json", {"directory": str(PARITY),
         "manifestSha256": r.digest(PARITY / "SHA256SUMS"), "frameComparisons": 240})
    save(out / "database-before.json", tables)
    save(out / "sequence-inventory.json", sequences)
    save(out / "migration-ledger.json", old_ledger)
    phase = "pre-mutation"
    maintenance = False
    failure = None
    cleanup = []
    result = None

    def checkpoint(name):
        nonlocal phase
        phase = name
        save(out / "phase.json", {"phase": phase})
        print("Phase:", phase, flush=True)

    def stop_app(cid, service):
        obj = verify_service(cid, service, info(cid)["Image"])
        require(obj["Image"] in {baseline[service][1], security.EXPECTED[service]},
                "Refusing unexpected application image")
        if obj["State"]["Running"]:
            run("docker", "stop", "--time", "45", cid, timeout=70)
        require(not info(cid)["State"]["Running"], "Application stop failed")

    try:
        # The approved backup is still exact. Any subsequent change refuses mutation.
        require(build.recovery.production_snapshot() == baseline, "Production changed before cutover")
        maintenance = True
        checkpoint("stopping-original-applications")
        stop_app(baseline["studio"][0], "studio")
        r.idle(db, "framepilot")
        stop_app(baseline["worker"][0], "worker")
        r.exclusive(db, "framepilot")
        verify_data()
        build.recovery.listener_clear()
        require(inspect(build.PARENTS["studio"]["tag"])["Id"] == baseline["studio"][1]
                and inspect(build.PARENTS["worker"]["tag"])["Id"] == baseline["worker"][1],
                "Rollback tags unavailable")
        checkpoint("unchanged-schema-and-backup-verified")
        actual, ledger = verify_data()
        require(actual == tables and ledger == old_ledger, "Data changed before alias switch")
        for service in SERVICES:
            require(inspect(candidates[service]["tag"])["Id"] == pre.APPROVED[service]
                    and inspect("framepilot-" + service + ":latest")["Id"] == baseline[service][1],
                    "Candidate or alias changed before cutover")
        require(info(db)["Mounts"] == db_before["Mounts"], "DB mounts changed")
        save(out / "database-before-switch.json", actual)
        checkpoint("switching-application-aliases")
        for service in SERVICES:
            run("docker", "image", "tag", security.EXPECTED[service],
                "framepilot-" + service + ":latest")
            require(inspect("framepilot-" + service + ":latest")["Id"] ==
                    security.EXPECTED[service], "Alias switch failed")
        checkpoint("recreating-applications")
        run(*COMPOSE, "up", "-d", "--no-deps", "--no-build", "--pull", "never",
            "--force-recreate", "studio", "worker", timeout=180)
        deployed = {s: service_id(s) for s in SERVICES}
        for service in SERVICES:
            obj = verify_service(deployed[service], service, security.EXPECTED[service])
            require(deployed[service] != baseline[service][0] and obj["State"]["Running"],
                    "Application was not recreated")
            safe_runtime(obj, service)
            require(runtime(obj) == runtime(old[service]), "Application runtime parity failed: " + service)
        wait_ready(deployed["studio"], deployed["worker"])
        checkpoint("deployed-regression")
        health_after = health()
        save(out / "health-after.json", health_after)
        with r.request(ORIGIN, "/api/v1/capabilities/illustration-edit") as response:
            require(json.load(response) == {"enabled": False}, "Illustration editing enabled")
        with r.request(ORIGIN, "/api/v1/illustrations", 404):
            pass
        for path in ("/api/health", "/api/v1/projects"):
            with r.request(ORIGIN, path, 403, {"Origin": "http://evil.example"}):
                pass
            with r.request(ORIGIN, path, 403, {"Sec-Fetch-Site": "cross-site"}):
                pass
        with r.request(ORIGIN, "/api/v1/projects?limit=101", 400):
            pass
        with r.request(ORIGIN, "/api/v1/exports/" + ids["exports"][0]["id"] +
                       "/files/invalid.bin", 404):
            pass
        after_history = r.historical(ORIGIN, ids, media)
        require(after_history == historical, "Historical API changed after deployment")
        save(out / "historical-after.json", after_history)
        require(pre.boundaries(ORIGIN, ids, media) == boundary_count,
                "Deployed historical boundary coverage differs")
        time.sleep(5)
        actual, ledger = verify_data()
        require(actual == r.read(out / "database-before-switch.json")
                and ledger == r.read(out / "migration-ledger.json"), "Deployed database changed")
        save(out / "database-after.json", actual)
        after = build.recovery.production_snapshot()
        require(after["db"] == baseline["db"] and after["database"] == baseline["database"]
                and info(db)["Mounts"] == db_before["Mounts"], "Original DB identity/data changed")
        for service in SERVICES:
            require(after[service] == [deployed[service], security.EXPECTED[service]]
                    and after["aliases"]["framepilot-" + service + ":latest"] == security.EXPECTED[service]
                    and inspect(build.PARENTS[service]["tag"])["Id"] == baseline[service][1]
                    and inspect(candidates[service]["tag"])["Id"] == security.EXPECTED[service],
                    "Deployed/rollback image identity changed")
        require(after["aliases"]["postgres:16"] == baseline["aliases"]["postgres:16"]
                and info(db)["State"].get("Health", {}).get("Status") == "healthy",
                "PostgreSQL alias or health changed")
        save(out / "production-after.json", after)
        require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL),
                "Cutover fixture retained")
        require(r.digest(BACKUP / "SHA256SUMS") == r.read(out / "backup-binding.json")["manifestSha256"]
                and r.digest(PARITY / "SHA256SUMS") == r.read(out / "static-binding.json")["manifestSha256"],
                "Evidence binding changed")
        resources = build.resources(18)
        save(out / "resources-after.json", resources)
        require(not run("git", "status", "--porcelain")
                and run("git", "rev-parse", "HEAD") == head, "Source changed")
        result = {"migrationApplied": [], "migrationVersion": 12, "databaseMigrationPerformed": False,
                  "candidateImages": security.EXPECTED, "originalDatabasePreserved": True,
                  "originalTablesPreserved": len(tables), "sequencesPreserved": len(sequences),
                  "mediaFilesPreserved": sum(not v.get("directory") for v in files.values()), "historicalFilesVerified": after_history["verifiedFiles"],
                  "historicalRangesVerified": after_history["verifiedRanges"],
                  "additionalRangeChecksPerType": boundary_count, "staticFrameComparisons": 240,
                  "illustrationEditingEnabled": False, "nativeReservations": 0,
                  "activeJobs": 0, "rollbackImagesPreserved": True}
        checkpoint("accepted")
    except BaseException as error:
        failure = str(error)
        print("CUTOVER FAILED:", failure, flush=True)
        if maintenance:
            # Fail closed. Never restore production or assume old contract compatibility.
            for service in SERVICES:
                try:
                    cid = service_id(service)
                    stop_app(cid, service)
                except BaseException as err:
                    cleanup.append("Stop " + service + ": " + str(err))
    finally:
        if failure is not None:
            # Record actual stopped/new identities without printing container environment.
            observed = {}
            for service in ("db", *SERVICES):
                try:
                    obj = info(service_id(service))
                    observed[service] = {"id": obj["Id"], "image": obj["Image"],
                                         "running": obj["State"]["Running"]}
                except BaseException as err:
                    cleanup.append("Inspect " + service + ": " + str(err))
            save(out / "failure-services.json", observed)
        save(out / "outcome.json", {"passed": failure is None and result is not None
                                    and not cleanup, "phase": phase, "failure": failure,
                                    "cleanupErrors": cleanup, "result": result,
                                    "additionalInference": False,
                                    "automaticRestorePerformed": False,
                                    "productionMigrationApplied": False,
                                    "publicDistributionAuthorized": False})
        with (out / "SHA256SUMS").open("w") as manifest:
            for path in sorted(out.iterdir()):
                if path.name != "SHA256SUMS" and path.is_file() and not path.is_symlink():
                    manifest.write(r.digest(path) + "  " + path.name + "\n")
        print("Evidence directory:", out, flush=True)
        if cleanup:
            print("Cleanup errors:", cleanup, flush=True)
    require(failure is None and result is not None and not cleanup,
            "Cutover incomplete; preserve evidence and inspect actual identities/data before recovery")
    print(json.dumps(result, indent=2), flush=True)
    print("FP-037 PRODUCTION CUTOVER VERIFIED; MIGRATION 12 UNCHANGED", flush=True)


if __name__ == "__main__":
    main()
