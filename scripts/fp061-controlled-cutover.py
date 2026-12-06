#!/usr/bin/env python3
"""Approved local FP-061 cutover; retain original database and fail closed."""
import fcntl
import importlib.util
import json
import os
import re
import secrets
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("rollback", ROOT / "scripts/fp061-backup-rollback.py")
b = importlib.util.module_from_spec(spec)
spec.loader.exec_module(b)
ready, binding, run, require, save, r, old = b.ready, b.binding, b.run, b.require, b.save, b.r, b.old
ROLE, NEXT, PREVIOUS, FAILED = b.ROLE, b.NEXT, b.PREVIOUS, b.FAILED
NAMES = {ROLE, NEXT, PREVIOUS, FAILED, "postgres"}
BACKUP = ROOT / "backups/fp061-maintenance-tlilachx"
MANIFEST = "77f3bfd6f1ddbca8ea57d232182b57282232c380b39e0f88a8e786e958f47190"
LABEL = "framepilot.fp061.cutover"
COMPOSE = ["docker", "compose", "--project-name", "framepilot", "--profile", "app", "--profile", "worker"]
ENV = dict(os.environ, FRAMEPILOT_ENABLE_HOSTED_GENERATION="0", AI_GATEWAY_API_KEY="",
           FRAMEPILOT_ALLOW_REMOTE_OLLAMA="0")
ORIGIN = "http://127.0.0.1:3000"


def db_sql(cid, database, query):
    require(database in NAMES, "Unexpected database name")
    return run("docker", "exec", cid, "psql", "-X", "-q", "-A", "-t",
               "-U", ROLE, "-d", database, "-v", "ON_ERROR_STOP=1", "-c", query)


def database_inventory(cid, database):
    require(db_sql(cid, database, "SELECT current_database() || '|' || current_user") ==
            database + "|" + ROLE, "Database identity mismatch")
    names = json.loads(db_sql(cid, database, """SELECT coalesce(json_agg(tablename ORDER BY tablename),
'[]'::json) FROM pg_tables WHERE schemaname='public'"""))
    require(names and all(re.fullmatch(r"[a-z][a-z0-9_]*", n) for n in names),
            "Unexpected database table inventory")
    statements = ["BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY", "SET LOCAL TIME ZONE 'UTC'"]
    for name in names:
        statements.append(
            f"SELECT json_build_object('table','{name}','rows',count(*),'sha256',"
            "encode(sha256(convert_to(coalesce(string_agg(row_to_json(t)::text,"
            "chr(10) ORDER BY row_to_json(t)::text COLLATE \"C\"),''),'UTF8')),'hex')) "
            f"FROM public.{name} t")
    statements.append("COMMIT")
    rows = [json.loads(line) for line in db_sql(cid, database, "; ".join(statements)).splitlines()]
    require(len(rows) == len(names), "Incomplete database fingerprint")
    return {row["table"]: {"rows": row["rows"], "sha256": row["sha256"]} for row in rows}


def sequence_inventory(cid, database):
    # pg_dump includes sequence definitions and SEQUENCE SET records.
    # Inspect without invoking nextval/setval. Exclude owner names because
    # the isolated restore deliberately uses a different database role.
    definitions = json.loads(db_sql(cid, database, """SELECT coalesce(json_agg(
json_build_object('name',sequencename,'type',data_type::text,
'start',start_value,'min',min_value,'max',max_value,'increment',increment_by,
'cycle',cycle,'cache',cache_size) ORDER BY sequencename),'[]'::json)
FROM pg_sequences WHERE schemaname='public'"""))
    result = {}
    for definition in definitions:
        name = definition["name"]
        require(re.fullmatch(r"[a-z][a-z0-9_]*", name) and name not in result,
                "Unexpected sequence identifier")
        state = json.loads(db_sql(cid, database,
            f"SELECT json_build_object('lastValue',last_value,'isCalled',is_called) "
            f"FROM public.\"{name}\""))
        require(type(state["lastValue"]) is int and type(state["isCalled"]) is bool,
                "Unexpected sequence state")
        result[name] = {"definition": definition, "state": state}
    return result


def ledger(cid, database):
    return json.loads(db_sql(cid, database, """SELECT json_agg(row_to_json(t) ORDER BY version)
FROM framepilot_migrations t"""))



def data(cid, database):
    return {"database": database_inventory(cid, database),
            "sequences": sequence_inventory(cid, database), "ledger": ledger(cid, database)}


def compose(*args, timeout=180):
    proc = subprocess.run([*COMPOSE, *args], cwd=ROOT, env=ENV,
                          stdin=subprocess.DEVNULL, capture_output=True, timeout=timeout)
    require(proc.returncode == 0, "Compose operation failed: " + args[0])
    return proc.stdout.decode().strip()


def main():
    require(sys.argv[1:] == ["--apply-approved-local-cutover"],
            "Explicit approved maintenance cutover flag required")
    require(date.today() < date(2027, 1, 5), "Security exception requires review")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected Docker environment")
    require(not any(os.environ.get(k) for k in ("COMPOSE_FILE", "COMPOSE_ENV_FILES",
                                               "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES")),
            "Unexpected Compose environment")
    require(not any((ROOT / n).exists() or (ROOT / n).is_symlink() for n in (
        "compose.override.yaml", "compose.override.yml",
        "docker-compose.override.yaml", "docker-compose.override.yml")),
            "Unexpected Compose override")
    head = run("git", "rev-parse", "HEAD")
    require(head == run("git", "rev-parse", "origin/main")
            and run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain"), "Expected synchronized clean main")
    require(not run("git", "diff", "--name-only", ready.BASE, head, "--",
                    "apps", "packages", "examples", "Dockerfile", ".dockerignore", "compose.yaml",
                    "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc"),
            "Candidate runtime source changed")
    for name, (digest, commit) in ready.EVIDENCE.items():
        path = ROOT / "tmp" / name
        b.verify_manifest(path, digest)
        record = r.read(path / "outcome.json")
        require(record["commit"] == commit and record["passed"] is True
                and record["productionUnchanged"] is True
                and not record["productionDeploymentPerformed"]
                and not record["productionMigrationPerformed"]
                and record["realHostedRequests"] == 0, "Unaccepted prior evidence")
    b.verify_manifest(b.READINESS, b.READINESS_HASH)
    require(b.verify_manifest(BACKUP, MANIFEST) == {
        "backup-fingerprints.json", "backup-summary.json", "database-archive-list.txt",
        "database.dump", "media.tar.gz", "migration-diagnostics.json", "outcome.json",
        "production-after.json", "production-before.json", "readiness-binding.json", "swap-proof.json"},
        "Unexpected backup manifest")
    accepted = r.read(BACKUP / "outcome.json")
    require(accepted["commit"] == "87e406e5a3d3ac42bb0e3d77307757cc4d855c2c"
            and accepted["passed"] is True and accepted["riskDispositionApproved"] is True
            and accepted["candidateImages"] == ready.IMAGES and accepted["productionUnchanged"] is True
            and accepted["cleanupErrors"] == [] and accepted["realHostedRequests"] == 0
            and all(accepted["results"][key] is True for key in (
                "freshBackupCreated", "freshDatabaseRestoreVerified", "mediaRecoveryVerified",
                "atomicForwardSwapVerified", "atomicRollbackVerified", "originalDatabaseOidPreserved",
                "rollbackApiVerified", "originalServicesResumed")), "Backup qualification not accepted")
    archives = r.read(BACKUP / "backup-fingerprints.json")
    require(set(archives) == {"database.dump", "media.tar.gz"} and
            all(r.digest(BACKUP / k) == v for k, v in archives.items()), "Backup archives changed")
    before = binding.fingerprint()
    require(before == r.read(BACKUP / "production-before.json")
            == r.read(BACKUP / "production-after.json")
            == r.read(b.READINESS / "production-fingerprint.json"),
            "Production changed since accepted backup; fresh qualification required")
    original = {key: before[key] for key in ("database", "sequences", "ledger")}
    snap = before["production"]
    db = snap["db"][0]
    db_obj = old.verify_service(db, "db", snap["db"][1])
    require(db_obj["State"]["Health"]["Status"] == "healthy"
            and len(db_obj["Mounts"]) == 1 and db_obj["Mounts"][0]["Type"] == "volume"
            and db_obj["Mounts"][0]["Destination"] == "/var/lib/postgresql/data"
            and db_obj["HostConfig"]["PortBindings"] ==
                {"5432/tcp": [{"HostIp": "127.0.0.1", "HostPort": "5433"}]},
            "Unexpected database boundary")
    networks = set(db_obj["NetworkSettings"]["Networks"])
    require(len(networks) == 1, "Unexpected production network")
    network = next(iter(networks))
    net = json.loads(run("docker", "network", "inspect", network))[0]
    require(net["Labels"].get("com.docker.compose.project") == "framepilot"
            and set(net["Containers"]) == {snap[k][0] for k in ("db", "studio", "worker")}
            and "db" in db_obj["NetworkSettings"]["Networks"][network]["Aliases"],
            "Unexpected production network membership")
    cfg = json.loads(compose("config", "--format", "json"))["services"]
    require(set(cfg) == {"db", "studio", "worker"}, "Unexpected Compose service inventory")
    old_env = {}
    for service in ready.IMAGES:
        require(binding.build.inspect(ready.IMAGES[service])["Id"] == ready.IMAGES[service]
                and binding.build.inspect(snap[service][1])["Id"] == accepted["rollbackImages"][service]
                == snap[service][1]
                and binding.build.inspect("framepilot-" + service + ":latest")["Id"] == snap[service][1],
                "Candidate/rollback/alias mismatch")
        obj = old.verify_service(snap[service][0], service, snap[service][1])
        old.safe_runtime(obj, service)
        require(obj["State"]["Running"] and set(obj["NetworkSettings"]["Networks"]) == networks,
                "Original application is not ready")
        old_env[service] = old.environment(obj)
        declared = cfg[service]["environment"]
        require(all(old_env[service].get(k) == str(v) for k, v in declared.items()
                    if k not in ("FRAMEPILOT_ENABLE_HOSTED_GENERATION", "AI_GATEWAY_API_KEY"))
                and declared.get("FRAMEPILOT_ENABLE_HOSTED_GENERATION", "0") == "0"
                and not declared.get("AI_GATEWAY_API_KEY")
                and declared.get("FRAMEPILOT_ALLOW_REMOTE_OLLAMA", "0") == "0"
                and cfg[service].get("image") in (None, "framepilot-" + service,
                                                  "framepilot-" + service + ":latest")
                and cfg[service].get("init") is True
                and not cfg[service].get("privileged", False), "Unsafe Compose environment")
    require(cfg["db"]["image"] == "postgres:16", "Unexpected database image")
    require(cfg["studio"]["ports"] == [{"mode": "ingress", "host_ip": "127.0.0.1",
             "target": 3000, "published": "3000", "protocol": "tcp"}]
            or (len(cfg["studio"]["ports"]) == 1
                and cfg["studio"]["ports"][0]["host_ip"] == "127.0.0.1"
                and str(cfg["studio"]["ports"][0]["published"]) == "3000"
                and cfg["studio"]["ports"][0]["target"] == 3000),
            "Unexpected Studio exposure")
    require(not cfg["worker"].get("ports"), "Worker exposes a port")
    binding.build.fixture_clear()
    binding.build.resources(18)
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL),
            "Prior cutover fixture remains")
    media = ROOT / "data"
    require(not (media / ".native-illustration.lock").exists()
            and not (media / ".native-illustration.lock").is_symlink(), "Native lock present")
    historic = r.read(binding.BACKUP / "historical-before.json")
    ids = r.inventory_ids(db, ROLE)
    require(r.historical(ORIGIN, ids, media) == historic, "Pre-cutover historical API mismatch")
    require(old.pre.boundaries(ORIGIN, ids, media) == 120, "Pre-cutover boundary mismatch")

    def oids():
        return json.loads(db_sql(db, "postgres", "SELECT json_object_agg(datname,oid::int) "
                   "FROM pg_database WHERE datname IN ('framepilot','fp061_shadow',"
                   "'fp061_previous','fp061_migrated')"))

    def db_metadata():
        return json.loads(db_sql(db, "postgres", "SELECT jsonb_object_agg(datname,"
            "to_jsonb(d)-'oid'-'datname'-'datfrozenxid'-'datminmxid') FROM pg_database d "
            "WHERE datname IN ('framepilot','fp061_shadow','fp061_previous','fp061_migrated')"))

    def no_clients():
        require(db_sql(db, "postgres", "SELECT count(*) FROM pg_stat_activity WHERE "
                       "datname IN ('framepilot','fp061_shadow','fp061_previous','fp061_migrated')") == "0",
                "Database clients active during maintenance")

    def swap(target, displaced):
        require((target, displaced) in ((NEXT, PREVIOUS), (PREVIOUS, FAILED)), "Unexpected swap plan")
        no_clients()
        db_sql(db, "postgres", f'BEGIN; ALTER DATABASE "{ROLE}" RENAME TO "{displaced}"; '
               f'ALTER DATABASE "{target}" RENAME TO "{ROLE}"; COMMIT;')

    def unchanged_files():
        return (r.media_inventory(media) == before["media"]
                and r.digest(ROOT / ".env") == before["configuration"]
                and {p: r.digest(ROOT / p) for p in r.MODELS} == before["models"])

    def db_boundary():
        obj = old.verify_service(db, "db", snap["db"][1])
        require(obj["State"]["Running"] and obj["Mounts"] == db_obj["Mounts"]
                and obj["HostConfig"]["PortBindings"] == db_obj["HostConfig"]["PortBindings"],
                "Original DB container boundary changed")

    def stop_apps():
        for service in ("studio", "worker"):
            cid = old.service_id(service)
            obj = old.info(cid)
            require(obj["Image"] in {snap[service][1], ready.IMAGES[service]},
                    "Refusing unexpected application image")
            old.verify_service(cid, service, obj["Image"])
            if obj["State"]["Running"]:
                run("docker", "stop", "--time", "45", cid, timeout=70)
            require(not old.info(cid)["State"]["Running"], "Application did not stop")

    def deploy(images):
        for service, image in images.items():
            run("docker", "image", "tag", image, "framepilot-" + service + ":latest")
            require(binding.build.inspect("framepilot-" + service + ":latest")["Id"] == image,
                    "Application alias switch failed")
        compose("up", "-d", "--no-deps", "--no-build", "--pull", "never",
                "--force-recreate", "studio", "worker")
        deployed = {service: old.service_id(service) for service in images}
        for service, cid in deployed.items():
            obj = old.verify_service(cid, service, images[service])
            old.safe_runtime(obj, service)
            env = old.environment(obj)
            require(obj["State"]["Running"] and set(obj["NetworkSettings"]["Networks"]) == networks
                    and env.get("FRAMEPILOT_ENABLE_HOSTED_GENERATION", "0") == "0"
                    and not env.get("AI_GATEWAY_API_KEY")
                    and env.get("FRAMEPILOT_ALLOW_REMOTE_OLLAMA", "0") == "0"
                    and all(env.get(k) == str(v) for k, v in cfg[service]["environment"].items()),
                    "Deployed application runtime boundary differs")
        old.wait_ready(deployed["studio"], deployed["worker"])
        return deployed

    def readback():
        observed = r.historical(ORIGIN, ids, media)
        require(observed == historic and old.pre.boundaries(ORIGIN, ids, media) == 120,
                "Historical API or range readback mismatch")
        with r.request(ORIGIN, "/api/health") as response:
            health = json.load(response)
        require(health["status"] in ("healthy", "degraded")
                and health["limits"]["inferenceConcurrency"] == 1
                and health["limits"]["renderConcurrency"] == 1,
                "Unexpected runtime health")
        return {"projects": len(observed["projects"]), "revisions": len(observed["revisions"]),
                "exports": len(observed["exports"]), "verifiedFiles": observed["verifiedFiles"],
                "verifiedRanges": observed["verifiedRanges"], "apiHash": b.digest_json(observed),
                "healthStatus": health["status"]}

    initial = oids()
    require(set(initial) == {ROLE}, "Reserved database names already exist; do not rerun")
    metadata = db_metadata()[ROLE]
    require(db_sql(db, "postgres", "SELECT count(*) FROM pg_db_role_setting WHERE setdatabase = "
                   + str(initial[ROLE])) == "0", "Database-specific role settings require review")
    out = Path(tempfile.mkdtemp(prefix="fp061-cutover-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    save(out / "backup-binding.json", {"directory": str(BACKUP), "manifestSha256": MANIFEST,
                                         "archives": archives})
    phase = "pre-mutation"
    failure = None
    cleanup = []
    maintenance = False
    migrated = None
    upgraded = None
    forward = None
    migration_cid = None
    rollback = False
    result = None

    def checkpoint(value):
        nonlocal phase
        phase = value
        # Persist an atomic phase record before each irreversible boundary.
        temporary = out / "phase.next"
        save(temporary, {"phase": phase, "originalDatabaseOids": initial,
                         "shadowDatabaseOids": migrated, "forwardDatabaseOids": forward})
        temporary.replace(out / "phase.json")
        print("Phase:", phase, flush=True)

    def remove_migration():
        nonlocal migration_cid
        if migration_cid is not None:
            obj = old.info(migration_cid)
            require(obj["Id"] == migration_cid and obj["Image"] == ready.IMAGES["studio"]
                    and obj["Config"]["Labels"].get(LABEL) == out.name
                    and not obj["Mounts"] and not obj["HostConfig"]["PortBindings"],
                    "Migration container ownership mismatch")
            run("docker", "rm", "-f", migration_cid, timeout=90)
            migration_cid = None

    try:
        require(binding.fingerprint() == before and oids() == initial, "Baseline changed")
        checkpoint("quiescing-applications")
        maintenance = True
        stop_apps()
        no_clients()
        db_boundary()
        require(data(db, ROLE) == original and unchanged_files(), "Data changed after quiescence")
        b.verify_manifest(BACKUP, MANIFEST)
        checkpoint("creating-shadow")
        db_sql(db, "postgres", f'CREATE DATABASE "{NEXT}" TEMPLATE template0 OWNER "{ROLE}"')
        migrated = oids()
        require(set(migrated) == {ROLE, NEXT} and migrated[ROLE] == initial[ROLE]
                and migrated[NEXT] != initial[ROLE], "Shadow OID mismatch")
        require(db_metadata()[NEXT] == metadata, "Shadow database metadata differs")
        require(db_sql(db, NEXT, "SELECT count(*) FROM pg_tables WHERE schemaname='public'") == "0",
                "Shadow database is not empty")
        b.transfer(["docker", "exec", "-i", db, "pg_restore", "--single-transaction",
                    "--exit-on-error", "--no-owner", "--no-acl", "-U", ROLE, "-d", NEXT],
                   BACKUP / "database.dump", False)
        require(data(db, NEXT) == original and data(db, ROLE) == original,
                "Shadow restoration differs")
        checkpoint("migrating-shadow")
        url = urlsplit(old_env["studio"]["DATABASE_URL"])
        shadow_url = urlunsplit(url._replace(path="/" + NEXT))
        env = dict(ENV, DATABASE_URL=shadow_url, OLLAMA_BASE_URL="http://127.0.0.1:1",
                   FRAMEPILOT_ALLOW_HOST_OLLAMA="0")
        proc = subprocess.run(["docker", "create", "--pull=never", "--network", network,
                               "--label", LABEL + "=" + out.name, "--memory", "1g",
                               "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
                               "--entrypoint", "node", "--workdir", "/app/packages/storage",
                               "--env", "DATABASE_URL", "--env", "FRAMEPILOT_ENABLE_HOSTED_GENERATION",
                               "--env", "AI_GATEWAY_API_KEY", "--env", "OLLAMA_BASE_URL",
                               "--env", "FRAMEPILOT_ALLOW_HOST_OLLAMA",
                               "--env", "FRAMEPILOT_ALLOW_REMOTE_OLLAMA",
                               ready.IMAGES["studio"], "--import", "tsx", "src/cli.ts", "migrate"],
                              env=env, stdin=subprocess.DEVNULL, capture_output=True, timeout=60)
        require(proc.returncode == 0, "Migration container creation failed")
        migration_cid = proc.stdout.decode().strip()
        require(re.fullmatch(r"[a-f0-9]{64}", migration_cid), "Invalid migration container ID")
        obj = old.info(migration_cid)
        require(obj["Id"] == migration_cid and obj["Image"] == ready.IMAGES["studio"]
                and obj["Config"]["User"] == "node" and not obj["Mounts"]
                and not obj["HostConfig"]["PortBindings"] and not obj["HostConfig"]["Privileged"]
                and obj["Config"]["Labels"].get(LABEL) == out.name,
                "Unsafe migration container")
        proc = subprocess.run(["docker", "start", "-a", migration_cid],
                              stdin=subprocess.DEVNULL, capture_output=True, timeout=180)
        state = old.info(migration_cid)["State"]
        def redact(raw):
            return raw.decode(errors="replace").replace(shadow_url, "[private URL]").replace(
                url.password or "", "[private password]") if url.password else "[redacted]"
        save(out / "migration-diagnostics.json", {"exitCode": proc.returncode,
             "containerExitCode": state["ExitCode"], "oomKilled": state["OOMKilled"],
             "stdout": redact(proc.stdout), "stderr": redact(proc.stderr)})
        require(proc.returncode == 0 and state["ExitCode"] == 0 and not state["OOMKilled"]
                and json.loads(proc.stdout) == {"applied": list(range(13, 18)), "status": "migrated"},
                "Shadow migration failed")
        remove_migration()
        upgraded = data(db, NEXT)
        require(set(upgraded["database"]) == set(original["database"]) | b.migration.NEW
                and all(upgraded["database"][k] == v for k, v in original["database"].items()
                        if k != "framepilot_migrations")
                and all(upgraded["database"][k]["rows"] == 0 for k in b.migration.NEW)
                and upgraded["sequences"] == original["sequences"]
                and upgraded["ledger"][:12] == original["ledger"]
                and [x["version"] for x in upgraded["ledger"]] == list(range(1, 18))
                and all(x["sha256"] == r.digest(next((ROOT / "packages/storage/migrations").glob(
                    f'{x["version"]:03d}_*.sql'))) for x in upgraded["ledger"]),
                "Shadow migration fingerprint differs")
        save(out / "shadow-verified.json", upgraded)
        require(data(db, ROLE) == original and unchanged_files() and oids() == migrated,
                "Original data changed before swap")
        no_clients()
        checkpoint("atomic-forward-swap")
        swap(NEXT, PREVIOUS)
        forward = {ROLE: migrated[NEXT], PREVIOUS: initial[ROLE]}
        require(oids() == forward and data(db, ROLE) == upgraded
                and data(db, PREVIOUS) == original, "Forward swap identity/data mismatch")
        checkpoint("deploying-exact-images")
        deployed = deploy(ready.IMAGES)
        checkpoint("post-cutover-acceptance")
        history = readback()
        r.idle(db, ROLE)
        old.pre.check_reservations(db, ROLE)
        db_boundary()
        require(oids() == forward and data(db, ROLE) == upgraded
                and data(db, PREVIOUS) == original and unchanged_files(),
                "Post-cutover data differs")
        require(all(binding.build.inspect(snap[s][1])["Id"] == snap[s][1] for s in ready.IMAGES),
                "Rollback images missing")
        require(not run("git", "status", "--porcelain") and run("git", "rev-parse", "HEAD") == head,
                "Source changed")
        save(out / "production-after.json", {"databaseOids": oids(), "database": data(db, ROLE),
             "retainedOriginalDatabase": data(db, PREVIOUS), "deployedContainers": deployed,
             "candidateImages": ready.IMAGES, "databaseContainer": db,
             "mediaSha256": b.digest_json(r.media_inventory(media)),
             "configuration": r.digest(ROOT / ".env"), "models": before["models"]})
        result = {"migrationApplied": list(range(13, 18)), "activeMigration": 17,
                  "retainedMigration": 12, "databaseOids": forward, "history": history,
                  "originalDatabasePreserved": True, "rollbackImagesPreserved": True,
                  "mediaUnchanged": True, "hostedGenerationDisabled": True,
                  "gatewayKeyEmpty": True, "remoteOllamaDisabled": True}
        checkpoint("accepted")
    except BaseException as error:
        # Never print arbitrary exception details that may contain credentials.
        failure = type(error).__name__
        if isinstance(error, RuntimeError):
            failure = str(error).replace(old_env["studio"]["DATABASE_URL"], "[private URL]")
            password = urlsplit(old_env["studio"]["DATABASE_URL"]).password
            if password:
                failure = failure.replace(password, "[private password]")
        print("Cutover failed:", failure, flush=True)
        if maintenance:
            try:
                remove_migration()
                stop_apps()
                no_clients()
                db_boundary()
                current = oids()
                require(unchanged_files(), "Media/configuration changed; manual reconciliation required")
                # Only reverse before acceptance, with exact no-write proof.
                if migrated is not None and current == {ROLE: migrated[NEXT], PREVIOUS: initial[ROLE]}:
                    require(upgraded is not None and data(db, ROLE) == upgraded
                            and data(db, PREVIOUS) == original,
                            "Database changed after swap; manual reconciliation required")
                    checkpoint("atomic-reverse-swap")
                    swap(PREVIOUS, FAILED)
                    require(oids() == {ROLE: initial[ROLE], FAILED: migrated[NEXT]},
                            "Reverse swap identity mismatch")
                else:
                    require(current.get(ROLE) == initial[ROLE] and PREVIOUS not in current
                            and FAILED not in current and set(current).issubset({ROLE, NEXT}),
                            "Ambiguous database identities; manual recovery required")
                require(data(db, ROLE) == original, "Original database differs")
                checkpoint("restoring-original-images")
                deploy({s: snap[s][1] for s in ready.IMAGES})
                readback()
                require(data(db, ROLE) == original and unchanged_files(), "Rollback readback changed data")
                rollback = True
                checkpoint("rollback-verified")
            except BaseException as err:
                cleanup.append("Rollback incomplete: " + type(err).__name__)
                try:
                    stop_apps()
                except BaseException as stop_error:
                    cleanup.append("Fail-closed stop incomplete: " + type(stop_error).__name__)
    finally:
        passed = failure is None and not cleanup and phase == "accepted" and result is not None
        observed = {}
        try:
            observed["databaseOids"] = oids()
            for service in ("studio", "worker"):
                obj = old.info(old.service_id(service))
                observed[service] = {"id": obj["Id"], "image": obj["Image"],
                                     "running": obj["State"]["Running"]}
        except BaseException as err:
            observed["inspectionError"] = type(err).__name__
        save(out / "observed-state.json", observed)
        save(out / "outcome.json", {"task": "FP-061", "commit": head, "phase": phase,
             "passed": passed, "failure": failure, "cleanupErrors": cleanup,
             "results": result, "rollbackVerified": rollback, "riskDispositionApproved": True,
             "attestationsVerified": False, "productionDeploymentAccepted": passed,
             "productionMigrationPerformed": bool(migrated is not None and upgraded is not None),
             "productionDeploymentPerformed": bool(forward is not None),
             "realHostedRequests": 0, "backupManifestSha256": MANIFEST})
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.iterdir()):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(r.digest(path) + "  " + path.name + "\n")
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", r.digest(out / "SHA256SUMS"), flush=True)
    require(passed, "Cutover not accepted; inspect evidence before any further operation")


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
