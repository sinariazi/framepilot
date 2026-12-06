#!/usr/bin/env python3
"""Fresh local backup and isolated database-name rollback rehearsal; no cutover."""
import email.message
import fcntl
import hashlib
import importlib.util
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import date
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


ready = load("fp061_ready", "fp061-deployment-readiness.py")
migration = load("fp061_migration", "fp061-migration-rehearsal.py")
binding, run, require, save, r = ready.binding, ready.run, ready.require, ready.save, ready.r
old = binding.old
LABEL = "framepilot.fp061.rollback"
READINESS = ROOT / "tmp/fp061-readiness-g3ht_q06"
READINESS_HASH = "b587e7d52b97ea4a604b5ff249b8d6ed0f8d0d12a41b34a77a3f8025451324cf"
ROLE = "framepilot"
NEXT = "fp061_shadow"
PREVIOUS = "fp061_previous"
FAILED = "fp061_migrated"


def verify_manifest(path, expected=None):
    if expected is not None:
        require(r.digest(path / "SHA256SUMS") == expected, "Manifest digest mismatch")
    seen = set()
    for line in (path / "SHA256SUMS").read_text().splitlines():
        digest, name = line.split("  ", 1)
        file = path / name
        require(re.fullmatch(r"[a-f0-9]{64}", digest) and name not in seen
                and file.resolve().parent == path.resolve() and file.is_file()
                and not file.is_symlink() and r.digest(file) == digest,
                "Invalid evidence file")
        seen.add(name)
    return seen


def transfer(args, path, write):
    with path.open("xb" if write else "rb") as stream:
        proc = subprocess.run(args, cwd=ROOT, timeout=300, check=False,
                              stdin=subprocess.DEVNULL if write else stream,
                              stdout=stream if write else subprocess.PIPE,
                              stderr=subprocess.PIPE)
    require(proc.returncode == 0, "Database archive transfer failed")
    return proc.stdout


def data_state(cid):
    return {"database": r.database_inventory(cid, ROLE),
            "sequences": r.sequence_inventory(cid, ROLE),
            "ledger": r.ledger(cid, ROLE)}


def digest_json(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True,
                                    separators=(",", ":")).encode()).hexdigest()


def main():
    require(sys.argv[1:] == ["--maintenance-backup-and-rehearse"],
            "Explicit maintenance window required; close Studio and all other writers")
    require(date.today() < date(2027, 1, 5), "Local-use security exception requires review")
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
        verify_manifest(path, digest)
        record = r.read(path / "outcome.json")
        require(record["commit"] == commit and record["passed"] is True
                and record["productionUnchanged"] is True
                and record["productionDeploymentPerformed"] is False
                and record["productionMigrationPerformed"] is False
                and record["realHostedRequests"] == 0, "Unaccepted evidence")
    require(verify_manifest(READINESS, READINESS_HASH) ==
            {"backup-comparison.json", "outcome.json", "production-fingerprint.json"},
            "Unexpected readiness manifest")
    record = r.read(READINESS / "outcome.json")
    require(record["commit"] == "bb1e38d7539508e57d533a8d8509c8c9579e80f1"
            and record["passed"] is True and record["candidateImages"] == ready.IMAGES
            and record["historicalBackupDataMatchesProduction"] is True
            and record["productionUnchanged"] is True
            and record["prospectiveHostedGenerationDisabled"] is True
            and record["prospectiveGatewayKeyEmpty"] is True
            and record["prospectiveRemoteOllamaDisabled"] is True,
            "Readiness evidence mismatch")
    binding.build.fixture_clear()
    resources = binding.build.resources(20)
    before = binding.fingerprint()
    require(before == r.read(READINESS / "production-fingerprint.json"),
            "Production changed since accepted readiness")
    snap = before["production"]
    for service in ready.IMAGES:
        require(binding.build.inspect(ready.IMAGES[service])["Id"] == ready.IMAGES[service]
                and binding.build.inspect(snap[service][1])["Id"] == snap[service][1]
                == record["rollbackImages"][service], "Image identity mismatch")
        obj = old.verify_service(snap[service][0], service, snap[service][1])
        old.safe_runtime(obj, service)
        require(obj["State"]["Running"], "Original service not running")
    db = snap["db"][0]
    db_obj = old.verify_service(db, "db", snap["db"][1])
    require(db_obj["State"]["Health"]["Status"] == "healthy"
            and len(db_obj["Mounts"]) == 1 and db_obj["Mounts"][0]["Type"] == "volume",
            "Production DB boundary mismatch")
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
            and not run("docker", "network", "ls", "-q", "--filter", "label=" + LABEL),
            "Previous rollback fixture exists")
    media = ROOT / "data"
    require(not (media / ".native-illustration.lock").exists()
            and not (media / ".native-illustration.lock").is_symlink(), "Native lock present")
    backups = ROOT / "backups"
    require(backups.is_dir() and not backups.is_symlink() and backups.resolve() == backups,
            "Unsafe backup root")
    out = Path(tempfile.mkdtemp(prefix="fp061-maintenance-", dir=backups))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    save(out / "readiness-binding.json", {"manifestSha256": READINESS_HASH,
                                         "resources": resources})
    archive = out / "database.dump"
    tar = out / "media.tar.gz"
    original = {key: before[key] for key in ("database", "sequences", "ledger")}
    stopped = []
    containers = {}
    network = None
    cleanup = []
    failure = None
    result = {}
    phase = "backup"
    nonce = secrets.token_hex(8)
    name = "fp061-rollback-" + nonce
    label = LABEL + "=" + nonce
    password = secrets.token_hex(24)
    restored = out / "restored-media"
    scratch = out / "media-recovery"
    origin = "http://127.0.0.1:3000"
    historic = r.read(binding.BACKUP / "historical-before.json")

    def production_data_matches():
        return (data_state(db) == original and r.media_inventory(media) == before["media"]
                and r.digest(ROOT / ".env") == before["configuration"]
                and {p: r.digest(ROOT / p) for p in r.MODELS} == before["models"])

    def resume():
        for service in ("studio", "worker"):
            if service in stopped:
                cid = snap[service][0]
                obj = old.verify_service(cid, service, snap[service][1])
                if not obj["State"]["Running"]:
                    run("docker", "start", cid)
                stopped.remove(service)
        old.wait_ready(snap["studio"][0], snap["worker"][0])

    def owned(cid, image, kind):
        obj = old.info(cid)
        require(obj["Id"] == cid and obj["Image"] == image
                and cid not in [snap[k][0] for k in ("db", "studio", "worker")]
                and obj["Name"] == "/" + name + "-" + kind
                and obj["Config"]["Labels"].get(LABEL) == nonce
                and not obj["HostConfig"]["Privileged"]
                and not obj["HostConfig"]["PortBindings"], "Unsafe fixture")
        return obj

    def create(kind, image, options, env, command=()):
        proc = subprocess.run(
            ["docker", "create", "--pull=never", "--name", name + "-" + kind,
             "--label", label, "--network", network, *options,
             *[arg for key in env for arg in ("--env", key)], image, *command],
            env=dict(os.environ, **env), stdin=subprocess.DEVNULL,
            capture_output=True, timeout=60, check=False)
        require(proc.returncode == 0, "Fixture create failed: " + kind)
        cid = proc.stdout.decode().strip()
        require(re.fullmatch(r"[a-f0-9]{64}", cid), "Invalid fixture container ID")
        containers[kind] = (cid, image)
        return cid

    def remove(kind):
        cid, image = containers[kind]
        obj = owned(cid, image, kind)
        mounts = obj["Mounts"]
        if kind == "db":
            require(len(mounts) == 1 and mounts[0]["Type"] == "volume"
                    and mounts[0]["Destination"] == "/var/lib/postgresql/data"
                    and re.fullmatch(r"[a-f0-9]{64}", mounts[0]["Name"])
                    and run("docker", "ps", "-aq", "--no-trunc", "--filter",
                            "volume=" + mounts[0]["Name"]) == cid,
                    "Database volume not exclusive")
            run("docker", "rm", "-fv", cid, timeout=90)
        else:
            if kind == "studio":
                require(len(mounts) == 1 and mounts[0]["Type"] == "bind"
                        and not mounts[0]["RW"] and mounts[0]["Destination"] == "/app/data"
                        and Path(mounts[0]["Source"]).resolve() == restored,
                        "Unsafe fixture media mount")
            else:
                require(not mounts, "Unexpected migration mount")
            run("docker", "rm", "-f", cid, timeout=90)
        del containers[kind]

    def maintenance_sql(cid, query):
        require(cid == containers["db"][0], "Not the private database")
        owned(cid, snap["db"][1], "db")
        return run("docker", "exec", cid, "psql", "-X", "-q", "-A", "-t",
                   "-U", ROLE, "-d", "postgres", "-v", "ON_ERROR_STOP=1",
                   "-c", query)

    def database_oids(cid):
        return json.loads(maintenance_sql(cid, "SELECT json_object_agg(datname,oid::int) "
                   "FROM pg_database WHERE datname IN ('framepilot','fp061_shadow',"
                   "'fp061_previous','fp061_migrated')"))

    def swap(cid, source, target, displaced):
        require((source, target, displaced) in (
            (ROLE, NEXT, PREVIOUS), (ROLE, PREVIOUS, FAILED)), "Unexpected swap plan")
        require(maintenance_sql(cid, "SELECT count(*) FROM pg_stat_activity "
                "WHERE datname IN ('framepilot','fp061_shadow','fp061_previous','fp061_migrated')") == "0",
                "Database clients active during swap")
        maintenance_sql(cid, f'BEGIN; ALTER DATABASE "{source}" RENAME TO "{displaced}"; '
                        f'ALTER DATABASE "{target}" RENAME TO "{source}"; COMMIT;')

    def request_factory(cid):
        def request(url, path, status=200, headers=None):
            require(url == origin and path.startswith("/") and not path.startswith("//"),
                    "Unexpected HTTP target")
            stream = tempfile.TemporaryFile()
            try:
                proc = subprocess.run(["docker", "exec", cid, "node", "-e",
                                       migration.HTTP_PROBE, path, json.dumps(headers or {})],
                                      stdin=subprocess.DEVNULL, stdout=stream,
                                      stderr=subprocess.PIPE, timeout=90)
                require(proc.returncode == 0, "Private HTTP probe failed")
                stream.seek(0)
                meta = json.loads(stream.readline(65536))
                require(meta["status"] == status,
                        f"Unexpected HTTP status {meta['status']} for {path}")
                stream.headers = email.message.Message()
                for key, value in meta["headers"].items():
                    if isinstance(value, str):
                        stream.headers[key] = value
                return stream
            except BaseException:
                stream.close()
                raise
        return request

    try:
        # A fresh backup is taken only after quiescing application writers.
        require(binding.fingerprint() == before, "Baseline changed before maintenance")
        for service in ("studio", "worker"):
            cid = snap[service][0]
            old.verify_service(cid, service, snap[service][1])
            stopped.append(service)
            run("docker", "stop", "--time", "45", cid, timeout=70)
            require(not old.info(cid)["State"]["Running"], "Application did not stop")
            r.idle(db, ROLE)
        r.exclusive(db, ROLE)
        old.pre.check_reservations(db, ROLE)
        require(production_data_matches(), "Production changed while stopping writers")
        transfer(["docker", "exec", db, "pg_dump", "--format=custom", "--no-password",
                  "-U", ROLE, "-d", ROLE], archive, True)
        require(archive.stat().st_size > 0, "Empty database archive")
        listing = transfer(["docker", "exec", "-i", db, "pg_restore", "--list"], archive, False)
        require(listing and b"TABLE DATA" in listing, "Database archive inventory missing")
        (out / "database-archive-list.txt").write_bytes(listing)
        r.create_archive(media, tar, before["media"])
        r.exclusive(db, ROLE)
        require(production_data_matches(), "Production changed during backup")
        save(out / "backup-fingerprints.json", {p.name: r.digest(p) for p in (archive, tar)})
        save(out / "backup-summary.json", {"databaseBytes": archive.stat().st_size,
              "mediaBytes": tar.stat().st_size, "tables": len(before["database"]),
              "mediaFiles": sum(not v.get("directory") for v in before["media"].values()),
              "currentConfigurationFingerprint": before["configuration"],
              "modelFingerprints": before["models"], "configurationCopied": False})
        result["freshBackupCreated"] = True
        resume()
        require(binding.fingerprint() == before, "Original production did not resume unchanged")
        result["originalServicesResumed"] = True
        print("PASS: Fresh consistent backup; original services resumed.", flush=True)

        phase = "isolated-restore-and-swap"
        binding.build.resources(18)
        r.extract_verified(tar, restored, before["media"])
        # Exercise file recovery in a disposable tree only. Retain the displaced
        # directory until the replacement has been independently fingerprinted.
        scratch.mkdir()
        (scratch / "rollback-test.txt").write_text("displaced disposable media\n")
        displaced = out / "displaced-media"
        scratch.rename(displaced)
        restored.rename(scratch)
        require(r.media_inventory(scratch) == before["media"], "Media recovery mismatch")
        scratch.rename(restored)
        require((displaced / "rollback-test.txt").read_text() == "displaced disposable media\n",
                "Displaced media not preserved")
        shutil.rmtree(displaced)
        result["mediaRecoveryVerified"] = True

        network = run("docker", "network", "create", "--internal", "--driver", "bridge",
                      "--label", label, name)
        net = json.loads(run("docker", "network", "inspect", network))[0]
        require(net["Id"] == network and net["Internal"] is True
                and net["Labels"].get(LABEL) == nonce and not net.get("Containers"),
                "Unsafe private network")
        private = create("db", snap["db"][1],
                         ["--memory", "512m", "--network-alias", "rehearsal-db"],
                         {"POSTGRES_USER": ROLE, "POSTGRES_DB": ROLE, "POSTGRES_PASSWORD": password})
        obj = owned(private, snap["db"][1], "db")
        require(len(obj["Mounts"]) == 1 and obj["Mounts"][0]["Type"] == "volume"
                and obj["Mounts"][0]["Destination"] == "/var/lib/postgresql/data"
                and obj["Mounts"][0]["Name"] != db_obj["Mounts"][0]["Name"],
                "Private database uses unexpected volume")
        run("docker", "start", private)
        deadline = time.monotonic() + 60
        while True:
            proc = subprocess.run(["docker", "exec", private, "pg_isready", "-h", "127.0.0.1",
                                   "-U", ROLE, "-d", ROLE], stdin=subprocess.DEVNULL,
                                  capture_output=True, timeout=10)
            if proc.returncode == 0:
                break
            require(time.monotonic() < deadline, "Private DB startup timeout")
            time.sleep(1)
        require(r.sql(private, ROLE, "SELECT count(*) FROM pg_tables WHERE schemaname='public'") == "0",
                "Private database not empty")
        transfer(["docker", "exec", "-i", private, "pg_restore", "--single-transaction",
                  "--exit-on-error", "--no-owner", "--no-acl", "-U", ROLE, "-d", ROLE], archive, False)
        require(data_state(private) == original, "Fresh backup restoration differs")
        result["freshDatabaseRestoreVerified"] = True
        maintenance_sql(private, f'CREATE DATABASE "{NEXT}" TEMPLATE template0 OWNER "{ROLE}"')
        transfer(["docker", "exec", "-i", private, "pg_restore", "--single-transaction",
                  "--exit-on-error", "--no-owner", "--no-acl", "-U", ROLE, "-d", NEXT], archive, False)
        initial_oids = database_oids(private)
        require(set(initial_oids) == {ROLE, NEXT} and initial_oids[ROLE] != initial_oids[NEXT],
                "Shadow database identity mismatch")
        env = {"DATABASE_URL": f"postgresql://{ROLE}:{password}@rehearsal-db:5432/{NEXT}",
               "FRAMEPILOT_ENABLE_HOSTED_GENERATION": "0", "AI_GATEWAY_API_KEY": "",
               "OLLAMA_BASE_URL": "http://127.0.0.1:1",
               "FRAMEPILOT_ALLOW_HOST_OLLAMA": "0", "FRAMEPILOT_ALLOW_REMOTE_OLLAMA": "0"}
        cid = create("migration", ready.IMAGES["studio"],
                     ["--memory", "1g", "--entrypoint", "node", "--workdir", "/app/packages/storage",
                      "--cap-drop", "ALL", "--security-opt", "no-new-privileges"],
                     env, ("--import", "tsx", "src/cli.ts", "migrate"))
        require(not owned(cid, ready.IMAGES["studio"], "migration")["Mounts"], "Unsafe migration mount")
        proc = subprocess.run(["docker", "start", "-a", cid], stdin=subprocess.DEVNULL,
                              capture_output=True, timeout=180)
        state = owned(cid, ready.IMAGES["studio"], "migration")["State"]
        safe = lambda raw: raw.decode(errors="replace").replace(
            env["DATABASE_URL"], "[private URL]").replace(password, "[private password]")
        save(out / "migration-diagnostics.json", {"exitCode": proc.returncode,
             "containerExitCode": state["ExitCode"], "oomKilled": state["OOMKilled"],
             "stdout": safe(proc.stdout), "stderr": safe(proc.stderr)})
        require(proc.returncode == 0 and state["ExitCode"] == 0 and not state["OOMKilled"]
                and json.loads(proc.stdout) == {"applied": list(range(13, 18)), "status": "migrated"},
                "Shadow migration failed")
        remove("migration")
        require(data_state(private) == original, "Original private database mutated by shadow migration")
        swap(private, ROLE, NEXT, PREVIOUS)
        swapped = database_oids(private)
        require(swapped == {ROLE: initial_oids[NEXT], PREVIOUS: initial_oids[ROLE]},
                "Shadow swap identities differ")
        upgraded = data_state(private)
        require(set(upgraded["database"]) == set(original["database"]) | migration.NEW
                and all(upgraded["database"][k] == v for k, v in original["database"].items()
                        if k != "framepilot_migrations")
                and all(upgraded["database"][k]["rows"] == 0 for k in migration.NEW)
                and upgraded["sequences"] == original["sequences"]
                and upgraded["ledger"][:12] == original["ledger"]
                and [x["version"] for x in upgraded["ledger"]] == list(range(1, 18))
                and all(x["sha256"] == r.digest(next((ROOT / "packages/storage/migrations").glob(
                    f'{x["version"]:03d}_*.sql'))) for x in upgraded["ledger"]),
                "Shadow migration data mismatch")
        result["atomicForwardSwapVerified"] = True
        # Simulate refusal of the migrated candidate before any user writes.
        swap(private, ROLE, PREVIOUS, FAILED)
        rolled_back = database_oids(private)
        require(rolled_back == {ROLE: initial_oids[ROLE], FAILED: initial_oids[NEXT]}
                and data_state(private) == original, "Rollback identity/data mismatch")
        result["atomicRollbackVerified"] = True
        result["originalDatabaseOidPreserved"] = True
        result["migratedDatabaseRetainedUntilCleanup"] = True
        save(out / "swap-proof.json", {"before": initial_oids, "forward": swapped,
             "rollback": rolled_back, "originalDataSha256": digest_json(original),
             "rollbackDataSha256": digest_json(data_state(private)),
             "upgradedLedgerVersions": [x["version"] for x in upgraded["ledger"]]})

        phase = "rollback-application-readback"
        env = {"DATABASE_URL": f"postgresql://{ROLE}:{password}@rehearsal-db:5432/{ROLE}",
               "FRAMEPILOT_ENABLE_HOSTED_GENERATION": "0", "AI_GATEWAY_API_KEY": "",
               "OLLAMA_BASE_URL": "http://127.0.0.1:1", "OLLAMA_MODEL": "qwen3:4b",
               "FRAMEPILOT_ALLOW_HOST_OLLAMA": "0", "FRAMEPILOT_ALLOW_REMOTE_OLLAMA": "0",
               "FRAMEPILOT_CONTAINER_STUDIO": "1", "FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT": "0",
               "FRAMEPILOT_DATA_DIR": "/app/data", "FRAMEPILOT_RENDER_CONCURRENCY": "1",
               "FRAMEPILOT_INFERENCE_CONCURRENCY": "1"}
        studio = create("studio", snap["studio"][1],
                        ["--init", "--memory", "2g", "--cap-drop", "ALL",
                         "--security-opt", "no-new-privileges",
                         "--mount", f"type=bind,src={restored},dst=/app/data,readonly"], env)
        obj = owned(studio, snap["studio"][1], "studio")
        require(obj["Config"]["User"] == "node" and len(obj["Mounts"]) == 1
                and not obj["Mounts"][0]["RW"] and obj["Mounts"][0]["Destination"] == "/app/data"
                and Path(obj["Mounts"][0]["Source"]).resolve() == restored, "Unsafe Studio boundary")
        run("docker", "start", studio)
        require(set(owned(studio, snap["studio"][1], "studio")["NetworkSettings"]["Networks"]) == {name},
                "Unexpected Studio network")
        request = request_factory(studio)
        deadline = time.monotonic() + 120
        while True:
            require(owned(studio, snap["studio"][1], "studio")["State"]["Running"], "Rollback Studio stopped")
            try:
                with request(origin, "/projects"):
                    break
            except (RuntimeError, ValueError, subprocess.TimeoutExpired):
                require(time.monotonic() < deadline, "Rollback Studio startup timeout")
                time.sleep(2)
        old_request, old_boundary = r.request, old.pre.request
        try:
            r.request = request
            old.pre.request = request
            ids = r.inventory_ids(private, ROLE)
            observed = r.historical(origin, ids, restored)
            require(observed == historic and old.pre.boundaries(origin, ids, restored) ==
                    observed["verifiedFiles"], "Rollback historical API mismatch")
        finally:
            r.request, old.pre.request = old_request, old_boundary
        remove("studio")
        require(data_state(private) == original and r.media_inventory(restored) == before["media"],
                "Rollback readback mutated restored data")
        result.update(rollbackApiVerified=True, historicalFiles=observed["verifiedFiles"],
                      historicalRanges=observed["verifiedRanges"],
                      historicalProjects=len(observed["projects"]),
                      historicalRevisions=len(observed["revisions"]),
                      historicalExports=len(observed["exports"]))
        phase = "qualified"
    except BaseException as error:
        # Keep the error type/controlled message; never emit DB credentials.
        failure = str(error) if isinstance(error, RuntimeError) else type(error).__name__
        failure = failure.replace(password, "[private password]")
        print("Qualification failed:", failure, flush=True)
    finally:
        if stopped:
            try:
                resume()
            except BaseException as error:
                cleanup.append("Resume original services: " + type(error).__name__)
        for kind in reversed(list(containers)):
            try:
                remove(kind)
            except BaseException as error:
                cleanup.append("Remove " + kind + ": " + type(error).__name__)
        if network and not containers:
            try:
                net = json.loads(run("docker", "network", "inspect", network))[0]
                require(net["Id"] == network and net["Labels"].get(LABEL) == nonce
                        and not net.get("Containers"), "Unsafe network removal")
                run("docker", "network", "rm", network)
            except BaseException as error:
                cleanup.append("Remove network: " + type(error).__name__)
        if not containers:
            for path in (restored, scratch, out / "displaced-media"):
                if path.exists():
                    try:
                        require(path.resolve().parent == out.resolve() and not path.is_symlink(),
                                "Unsafe disposable media cleanup")
                        shutil.rmtree(path)
                    except BaseException as error:
                        cleanup.append("Remove disposable media: " + type(error).__name__)
        unchanged = False
        try:
            after = binding.fingerprint()
            save(out / "production-after.json", after)
            unchanged = after == before
            require(unchanged, "Production fingerprint changed")
            require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
                    and not run("docker", "network", "ls", "-q", "--filter", "label=" + LABEL),
                    "Rollback fixture retained")
            require(not run("git", "status", "--porcelain") and run("git", "rev-parse", "HEAD") == head,
                    "Source changed")
        except BaseException as error:
            cleanup.append("Final verification: " + type(error).__name__)
        passed = failure is None and not cleanup and phase == "qualified" and unchanged
        if passed:
            require(all(r.digest(out / p) == h for p, h in r.read(out / "backup-fingerprints.json").items()),
                    "Backup archive changed")
        save(out / "outcome.json", {"task": "FP-061", "commit": head, "phase": phase,
             "passed": passed, "failure": failure, "cleanupErrors": cleanup,
             "candidateImages": ready.IMAGES, "rollbackImages": record["rollbackImages"],
             "results": result, "productionUnchanged": unchanged,
             "productionMigrationPerformed": False, "productionDeploymentPerformed": False,
             "riskDispositionApproved": True, "attestationsVerified": False, "realHostedRequests": 0})
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.iterdir()):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(r.digest(path) + "  " + path.name + "\n")
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", r.digest(out / "SHA256SUMS"), flush=True)
    require(passed, "Backup/rollback rehearsal incomplete")


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
