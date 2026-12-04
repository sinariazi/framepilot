#!/usr/bin/env python3
"""Approved private FP-036 production migration and coordinated app replacement."""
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
from urllib.parse import urlsplit

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
spec = importlib.util.spec_from_file_location(
    "rehearsal", ROOT / "scripts/fp036-predeploy-rehearsal.py")
r = importlib.util.module_from_spec(spec)
spec.loader.exec_module(r)
build, security, compiled = r.build, r.security, r.compiled
run, require, save, inspect = build.run, build.require, build.save, build.inspect
COMPOSE = build.recovery.COMPOSE
BACKUP = ROOT / "backups/fp036-predeploy-su6g16wd"
SOURCE = ROOT / "backups/fp036-predeploy-61kkkmnf"
ORIGIN = "http://127.0.0.1:3000"
LABEL = "framepilot.fp036.cutover"
SERVICES = ("studio", "worker")


def info(cid):
    return json.loads(run("docker", "inspect", cid))[0]


def environment(obj):
    entries = obj["Config"]["Env"]
    env = dict(item.split("=", 1) for item in entries)
    require(len(env) == len(entries), "Duplicate runtime environment key")
    return env


def service_id(service):
    cid = run(*COMPOSE, "ps", "-a", "-q", service)
    require(re.fullmatch(r"[a-f0-9]{64}", cid), "Missing unique Compose service")
    return cid


def verify_service(cid, service, image):
    obj = info(cid)
    labels = obj["Config"]["Labels"]
    require(obj["Id"] == cid and obj["Image"] == image
            and labels.get("com.docker.compose.project") == "framepilot"
            and labels.get("com.docker.compose.service") == service,
            "Unexpected Compose service identity: " + service)
    return obj


def mounts(obj):
    return sorted(obj["Mounts"], key=lambda item: item["Destination"])


def runtime(obj):
    config, host = obj["Config"], obj["HostConfig"]
    return {
        "config": {k: config.get(k) for k in ("User", "Cmd", "Entrypoint", "WorkingDir",
                                             "Healthcheck", "ExposedPorts")},
        "environment": environment(obj),
        "host": {k: host.get(k) for k in ("Init", "Memory", "ShmSize", "PortBindings",
                  "LogConfig", "SecurityOpt", "Privileged", "ReadonlyRootfs",
                  "CapAdd", "CapDrop", "RestartPolicy", "NetworkMode")},
        "mounts": mounts(obj),
        "networks": sorted(obj["NetworkSettings"]["Networks"]),
    }


def safe_runtime(obj, service):
    cfg, host, env = obj["Config"], obj["HostConfig"], environment(obj)
    require(cfg["User"] == "node" and host["Init"] is True and not host["Privileged"]
            and host["Memory"] == (2 if service == "studio" else 6) * 2**30
            and host["LogConfig"] == {"Type": "json-file", "Config": {
                "max-size": "10m", "max-file": "3"}}, "Unexpected runtime safeguards")
    require(env.get("FRAMEPILOT_DATA_DIR") == "/app/data"
            and env.get("FRAMEPILOT_CONTAINER_STUDIO") == "1"
            and env.get("FRAMEPILOT_ALLOW_HOST_OLLAMA") == "1"
            and env.get("FRAMEPILOT_ALLOW_REMOTE_OLLAMA", "0") == "0"
            and env.get("FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT", "0") == "0"
            and env.get("FRAMEPILOT_INFERENCE_CONCURRENCY") == "1"
            and env.get("FRAMEPILOT_RENDER_CONCURRENCY") == "1"
            and env.get("FRAMEPILOT_ALLOW_COMPOSE_TEST_DB", "0") == "0"
            and not any(k.startswith("FP_NATIVE_") for k in env),
            "Unsafe runtime flags")
    require(env.get("OLLAMA_BASE_URL") == "http://host.docker.internal:11434",
            "Unexpected model endpoint")
    url = urlsplit(env["DATABASE_URL"])
    require(url.scheme == "postgresql" and url.hostname == "db"
            and url.port == 5432 and url.username == "framepilot" and url.password
            and url.path == "/framepilot" and not url.query and not url.fragment,
            "Unexpected production database endpoint")
    require(len(obj["Mounts"]) == 4, "Unexpected application mounts")
    expected = {"/app/data": (ROOT / "data", True)}
    expected.update({"/app/" + p: (ROOT / p, False) for p in r.MODELS})
    for mount in obj["Mounts"]:
        dest = mount["Destination"]
        require(dest in expected and mount["Type"] == "bind"
                and Path(mount["Source"]).resolve() == expected[dest][0]
                and mount["RW"] == expected[dest][1], "Unexpected application mount")
    if service == "studio":
        require(host["PortBindings"] == {
            "3000/tcp": [{"HostIp": "127.0.0.1", "HostPort": "3000"}]},
            "Studio exposure changed")
    else:
        require(not host["PortBindings"] and host["ShmSize"] == 2**30,
                "Worker exposure/shared memory changed")


def health():
    with r.request(ORIGIN, "/api/health") as response:
        payload = json.load(response)
    checks = {item["id"]: item["status"] for item in payload["checks"]}
    require(len(checks) == len(payload["checks"]) == 10
            and checks.get("storage") == "warning"
            and all(status == "ok" for key, status in checks.items() if key != "storage")
            and payload["status"] == "degraded"
            and payload["limits"]["inferenceConcurrency"] == 1
            and payload["limits"]["renderConcurrency"] == 1,
            "Unexpected health diagnostics")
    return payload


def wait_ready(studio, worker):
    r.wait_studio(studio, ORIGIN)
    deadline = time.monotonic() + 120
    while True:
        s, w = info(studio), info(worker)
        require(s["State"]["Running"] and w["State"]["Running"],
                "Application stopped during readiness")
        if (s["State"].get("Health", {}).get("Status") == "healthy"
                and "Workflow worker ready." in run("docker", "logs", worker)):
            return
        require(time.monotonic() < deadline, "Application readiness timeout")
        time.sleep(2)


def main():
    require(sys.argv[1:] == ["--apply-approved-fp036"],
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
    require(not run("git", "diff", "--name-only", "637d5b42cb45c617461a5a772bc73caa61317cad",
                    head, "--", "apps", "packages", "Dockerfile", "compose.yaml",
                    "pnpm-lock.yaml", "package.json", "pnpm-workspace.yaml"),
            "Runtime source differs from qualified candidate")
    require(compiled.verified_manifest(BACKUP) == 27
            and compiled.verified_manifest(SOURCE) == 20
            and compiled.verified_manifest(compiled.SECURITY) == 44
            and compiled.verified_manifest(r.PRIOR) == 159, "Prior evidence mismatch")
    candidates = security.verify_source()
    accepted = r.read(BACKUP / "outcome.json")
    require(accepted["passed"] and accepted["failure"] is None
            and accepted["cleanupErrors"] == [] and accepted["retainedContainers"] == {}
            and accepted["retainedNetwork"] is None
            and not accepted["productionMigrationApplied"]
            and not accepted["productionCutoverPerformed"]
            and accepted["result"] == {
                "publicTablesVerified": 17, "publicSequencesVerified": 1,
                "reusedVerifiedBackup": True, "mediaFilesVerified": 807,
                "historicalProjects": 10, "historicalRevisions": 26, "historicalExports": 15,
                "historicalFiles": 120, "historicalRanges": 120,
                "restoredMigration": 11, "rehearsedMigration": 12, "repeatMigration": [],
                "candidateImages": security.EXPECTED}, "Rehearsal not accepted")
    reuse = r.read(BACKUP / "backup-reuse.json")
    require(reuse["source"] == str(SOURCE)
            and reuse["sourceManifestSha256"] == r.digest(SOURCE / "SHA256SUMS")
            and not reuse["productionServicesStopped"] and not reuse["newProductionDumpCreated"],
            "Backup provenance mismatch")
    fingerprints = r.read(BACKUP / "backup-fingerprints.json")
    require(set(fingerprints) == {"database.dump", "media.tar.gz"}, "Archive inventory mismatch")
    for name, fingerprint in fingerprints.items():
        require(r.digest(BACKUP / name) == r.digest(SOURCE / name) == fingerprint,
                "Backup archive changed")
    tables = r.read(BACKUP / "database-inventory.json")
    sequences = r.read(BACKUP / "sequence-inventory.json")
    files = r.read(BACKUP / "media-inventory.json")
    old_ledger = r.read(BACKUP / "migration-ledger.json")
    rehearsed = r.read(BACKUP / "migrated-database-inventory.json")
    rehearsal_ledger = r.read(BACKUP / "migrated-ledger.json")
    ids = r.read(BACKUP / "record-ids.json")
    model_hashes = r.read(BACKUP / "model-fingerprints.json")
    env_hash = r.read(BACKUP / "environment-fingerprint.json")["sha256"]
    historical = r.read(BACKUP / "historical-before.json")
    require(tables == r.read(BACKUP / "restored-database-inventory.json")
            and sequences == r.read(BACKUP / "restored-sequence-inventory.json")
            == r.read(BACKUP / "migrated-sequence-inventory.json")
            and historical == r.read(BACKUP / "historical-restored.json")
            and r.media_inventory(BACKUP / "restored-media") == files,
            "Restored evidence mismatch")
    baseline = build.recovery.production_snapshot()
    require(baseline == r.read(BACKUP / "production-before.json")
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
    for label in (LABEL, r.LABEL, "framepilot.fp036.compiled",
                  "framepilot.fp036.native-cli", "framepilot.fp036.publication"):
        require(not run("docker", "ps", "-aq", "--filter", "label=" + label),
                "Retained fixture: " + label)
    require(not run("docker", "network", "ls", "-q", "--filter", "label=" + r.LABEL),
            "Retained rehearsal network")
    compiled.port_clear()
    build.resources(20)
    media = ROOT / "data"
    require(not (media / ".native-illustration.lock").exists()
            and not (media / ".native-illustration.lock").is_symlink(), "Native lock present")

    def verify_data(migrated=False):
        actual = r.database_inventory(db, "framepilot")
        ledger = r.ledger(db, "framepilot")
        if migrated:
            require(set(actual) == set(rehearsed)
                    and all(actual[k] == v for k,v in rehearsed.items()
                            if k != "framepilot_migrations")
                    and actual["native_workload_reservation"]["rows"] == 0
                    and ledger[:-1] == old_ledger
                    and ledger[-1]["version"] == 12
                    and ledger[-1]["sha256"] == rehearsal_ledger[-1]["sha256"],
                    "Migrated database data differs from rehearsal")
        else:
            require(actual == tables and ledger == old_ledger
                    and r.sql(db, "framepilot",
                    "SELECT to_regclass('public.native_workload_reservation') IS NULL") == "t",
                    "Production database changed since backup")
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
    out = Path(tempfile.mkdtemp(prefix="production-cutover-", dir=ROOT / "tmp/fp036"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", baseline)
    save(out / "health-before.json", health_before)
    save(out / "backup-binding.json", {"directory": str(BACKUP),
         "manifestSha256": r.digest(BACKUP / "SHA256SUMS"), "archives": fingerprints})
    phase = "pre-mutation"
    maintenance = False
    failure = None
    cleanup = []
    result = None
    nonce = secrets.token_hex(8)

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

    def migrate(step, expected):
        env = {"DATABASE_URL": environment(old["worker"])["DATABASE_URL"],
               "OLLAMA_BASE_URL": "http://127.0.0.1:1",
               "FRAMEPILOT_ALLOW_HOST_OLLAMA": "0", "FRAMEPILOT_ALLOW_REMOTE_OLLAMA": "0",
               "FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT": "0"}
        command = ["docker", "run", "--rm", "--pull=never", "--network", network,
                   "--name", "fp036-cutover-" + nonce + "-" + str(step),
                   "--label", LABEL + "=" + nonce, "--memory", "1g",
                   "--entrypoint", "node", "--workdir", "/app/packages/storage"]
        for key in env:
            command += ["--env", key]
        command += [security.EXPECTED["worker"], "--import", "tsx",
                    "/app/packages/storage/src/cli.ts", "migrate"]
        proc = subprocess.run(command, cwd=ROOT, env=dict(os.environ, **env),
                              stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=90)
        (out / f"migration-{step}.log").write_text(proc.stdout + proc.stderr)
        require(proc.returncode == 0 and json.loads(proc.stdout) ==
                {"applied": expected, "status": "migrated"}, "Production migration command failed")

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
        checkpoint("migration-12-starting")
        migrate(1, [12])
        r.exclusive(db, "framepilot")
        verify_data(True)
        checkpoint("migration-12-applied")
        migrate(2, [])
        r.exclusive(db, "framepilot")
        actual, ledger = verify_data(True)
        save(out / "database-after-migration.json", actual)
        save(out / "migration-ledger.json", ledger)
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
        time.sleep(5)
        actual, ledger = verify_data(True)
        require(actual == r.read(out / "database-after-migration.json")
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
                "Migration runner retained")
        resources = build.resources(18)
        save(out / "resources-after.json", resources)
        require(not run("git", "status", "--porcelain"), "Source changed")
        result = {"migrationApplied": [12], "repeatMigration": [],
                  "candidateImages": security.EXPECTED, "originalDatabasePreserved": True,
                  "originalTablesPreserved": len(tables), "sequencesPreserved": len(sequences),
                  "mediaFilesPreserved": 807, "historicalFilesVerified": after_history["verifiedFiles"],
                  "historicalRangesVerified": after_history["verifiedRanges"],
                  "illustrationEditingEnabled": False, "nativeReservations": 0,
                  "activeJobs": 0, "rollbackImagesPreserved": True}
        checkpoint("accepted")
    except BaseException as error:
        failure = str(error)
        print("CUTOVER FAILED:", failure, flush=True)
        if maintenance:
            # Fail closed. Never revert migration or restore production automatically.
            for service in SERVICES:
                try:
                    cid = service_id(service)
                    stop_app(cid, service)
                except BaseException as err:
                    cleanup.append("Stop " + service + ": " + str(err))
    finally:
        save(out / "outcome.json", {"passed": failure is None and result is not None
                                    and not cleanup, "phase": phase, "failure": failure,
                                    "cleanupErrors": cleanup, "result": result,
                                    "additionalInference": False,
                                    "automaticRestorePerformed": False,
                                    "publicDistributionAuthorized": False})
        with (out / "SHA256SUMS").open("w") as manifest:
            for path in sorted(out.iterdir()):
                if path.name != "SHA256SUMS" and path.is_file() and not path.is_symlink():
                    manifest.write(r.digest(path) + "  " + path.name + "\n")
        print("Evidence directory:", out, flush=True)
        if cleanup:
            print("Cleanup errors:", cleanup, flush=True)
    require(failure is None and result is not None and not cleanup,
            "Cutover incomplete; preserve evidence and inspect migration ledger before recovery")
    print(json.dumps(result, indent=2), flush=True)
    print("FP-036 PRODUCTION CUTOVER VERIFIED", flush=True)


if __name__ == "__main__":
    main()
