#!/usr/bin/env python3
"""FP-037 exact-image backup and historical readback; never deploy or migrate."""
import hashlib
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
def load(name, file):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


r = load("fp036_backup_helpers", "fp036-predeploy-rehearsal.py")
compiled = load("fp037_runtime", "fp037-compiled-runtime.py")
security, build = compiled.security, compiled.build
run, require, save, inspect = build.run, build.require, build.save, build.inspect
read, digest = r.read, r.digest
media_inventory, create_archive, extract_verified = r.media_inventory, r.create_archive, r.extract_verified
sql, database_inventory, sequence_inventory = r.sql, r.database_inventory, r.sequence_inventory
ledger, idle, exclusive, inventory_ids = r.ledger, r.idle, r.exclusive, r.inventory_ids
historical, request, wait_studio = r.historical, r.request, r.wait_studio
MODELS = r.MODELS
LABEL = "framepilot.fp037.predeploy"
RUNTIME = {
    "landscape": ROOT / "tmp/fp037/compiled-landscape-x03ezeho",
    "portrait": ROOT / "tmp/fp037/compiled-portrait-gzcm7mso",
}
APPROVED = {
    "studio": "sha256:c5f6ed3fa80f0e1f6ca6ae22a44a7086de8f98468e2e38763f1aac8142164c88",
    "worker": "sha256:cfc1a67ff2db33a147c8527496ee29809c7773265a4de97036ad039facb142da",
}
POSTGRES = "sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a"


def check_runtime_outcome(outcome, orientation):
    result = outcome["result"]
    require(outcome["passed"] is True and outcome["failure"] is None
            and outcome["cleanupErrors"] == []
            and outcome["orientation"] == orientation
            and outcome["sourceCommit"] == build.SOURCE
            and result["candidateImages"] == APPROVED
            and result["orientation"] == orientation
            and result["sceneCount"] == 12 and result["frames"] == 720
            and result["browser"]["verifiedSnapshots"] == 5
            and result["browser"]["verifiedExportFiles"] == 8
            and all(result[k] is True for k in ("fullDecodePassed",
                "reservationDeferred", "exactOwnerReleased", "immutableSnapshotsVerified"))
            and all(outcome[k] is False for k in ("additionalInference",
                "productionCutoverPerformed", "productionDeploymentAuthorized",
                "riskDispositionApproved")), "Unaccepted mixed runtime: " + orientation)


def check_reservations(cid, role):
    require(sql(cid, role, "SELECT count(*) FROM native_workload_reservation") == "0",
            "Outstanding native reservation")


def boundaries(origin, ids, media):
    for path in ("/api/v1/projects", "/api/health"):
        for headers in ({"Origin": "http://evil.example"}, {"Sec-Fetch-Site": "cross-site"}):
            with request(origin, path, 403, headers):
                pass
    with request(origin, "/api/v1/projects?limit=101", 400):
        pass
    count = 0
    for record in ids["exports"]:
        if record["metadata"] is None:
            continue
        identity = record["id"]
        path = "/api/v1/exports/" + identity + "/files/"
        for name, fingerprint in record["metadata"]["files"].items():
            size = fingerprint["sizeBytes"]
            with request(origin, path + name, 416, {"Range": f"bytes={size}-"}):
                pass
            with request(origin, path + name, 200,
                         {"Range": "bytes=0-0", "If-Range": '"invalid"'}) as response:
                h = hashlib.sha256()
                received = 0
                while chunk := response.read(1024 * 1024):
                    received += len(chunk)
                    require(received <= size, "Oversized If-Range response")
                    h.update(chunk)
                require(received == size and h.hexdigest() == fingerprint["sha256"],
                        "If-Range fallback differs")
            count += 1
    return count


def main():
    require(sys.argv[1:] == ["--approved-maintenance-window"],
            "Explicit maintenance window required; close browser and exclude all writers")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Expected local Apple Silicon Docker Desktop")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main" and not run("git", "status", "--porcelain")
            and head == run("git", "rev-parse", "origin/main"), "Expected clean synchronized main")
    require(not run("git", "diff", "--name-only", build.SOURCE,
                    head, "--", "apps", "packages", "Dockerfile", "compose.yaml", "pnpm-lock.yaml",
                    "package.json", "pnpm-workspace.yaml"), "Runtime source has changed since candidate build")
    baseline = build.recovery.production_snapshot()
    candidates = security.verify_source(baseline)
    require(security.EXPECTED == APPROVED and baseline["db"][1] == POSTGRES,
            "Approved identity mismatch")
    build.accepted_evidence(baseline)
    build.verified_manifest(compiled.SECURITY, 9)
    reviewed = read(compiled.SECURITY / "outcome.json")
    require(all(reviewed[k] is True for k in ("passed", "retainedSecurityEvidenceVerified",
            "targetedFixesScannerVerified", "resourceGatePassed", "productionUnchanged"))
            and reviewed["candidateImages"] == APPROVED
            and reviewed["sourceCommit"] == build.SOURCE
            and baseline == read(compiled.SECURITY / "production-before.json")
            == read(compiled.SECURITY / "production-after.json"),
            "Retained security qualification mismatch")
    for orientation, directory in RUNTIME.items():
        compiled.verified_manifest(directory)
        check_runtime_outcome(read(directory / "outcome.json"), orientation)
        require(baseline == read(directory / "production-before.json")
                == read(directory / "production-after.json"), "Runtime baseline mismatch")
    for service, candidate in candidates.items():
        require(inspect(candidate["tag"])["Id"] == APPROVED[service]
                and inspect(build.PARENTS[service]["tag"])["Id"] == baseline[service][1]
                == build.PARENTS[service]["id"]
                and inspect("framepilot-" + service + ":latest")["Id"] == baseline[service][1],
                "Candidate, production alias or rollback image mismatch")
    build.fixture_clear()
    security.scout_idle()
    require(len(run("ollama", "ps").splitlines()) == 1, "Ollama model loaded")
    cutover = load("fp036_cutover_helpers", "fp036-production-cutover.py")
    for service in ("studio", "worker"):
        cutover.safe_runtime(cutover.verify_service(baseline[service][0], service,
                                                    baseline[service][1]), service)
    cutover.health()
    for label in (LABEL, "framepilot.fp036.compiled", "framepilot.fp036.native-cli",
                  "framepilot.fp036.publication"):
        require(not run("docker", "ps", "-aq", "--filter", "label=" + label),
                "Existing disposable container: " + label)
    require(not run("docker", "network", "ls", "-q", "--filter", "label=" + LABEL),
            "Existing rehearsal network")
    compiled.port_clear()
    build.resources(25)
    media = ROOT / "data"
    backups = ROOT / "backups"
    backups.mkdir(exist_ok=True, mode=0o700)
    require(backups.resolve() == backups and not backups.is_symlink(), "Unsafe backup root")
    out = Path(tempfile.mkdtemp(prefix="fp037-predeploy-", dir=backups))
    print("Backup and evidence directory:", out, flush=True)
    save(out / "production-before.json", baseline)
    db = baseline["db"][0]
    nonce = secrets.token_hex(8)
    role = "fp037_" + nonce
    netname = "fp037-rehearsal-" + nonce
    password = secrets.token_hex(24)
    label = LABEL + "=" + nonce
    containers = {}
    network = None
    stopped = []
    failure = None
    cleanup = []
    result = None
    old_ledger = None
    production_mounts = None

    def info(cid):
        return json.loads(run("docker", "inspect", cid))[0]

    def owned(cid):
        require(cid not in [baseline[k][0] for k in ("db", "studio", "worker")],
                "Production container refused")
        obj = info(cid)
        require(obj["Id"] == cid and obj["Config"]["Labels"].get(LABEL) == nonce,
                "Disposable container ownership mismatch")
        return obj

    def start(kind, image, options, env):
        command = ["docker", "run", "--detach", "--pull=never", "--name", netname + "-" + kind,
                   "--label", label, "--network", netname, *options]
        for key in env:
            command += ["--env", key]
        command.append(image)
        proc = subprocess.run(command, cwd=ROOT, env=dict(os.environ, **env),
                              stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=90)
        require(proc.returncode == 0, "Private container launch failed: " + kind)
        cid = proc.stdout.strip()
        require(re.fullmatch(r"[a-f0-9]{64}", cid), "Invalid private container ID")
        containers[kind] = cid
        obj = owned(cid)
        require(obj["Image"] == image and set(obj["NetworkSettings"]["Networks"]) == {netname},
                "Private image/network mismatch")
        return cid

    def stop_original(service):
        cid = baseline[service][0]
        obj = info(cid)
        require(obj["Image"] == baseline[service][1] and obj["State"]["Running"]
                and obj["Config"]["Labels"].get("com.docker.compose.project") == "framepilot"
                and obj["Config"]["Labels"].get("com.docker.compose.service") == service,
                "Original application identity mismatch")
        stopped.append(service)
        run("docker", "stop", "--time", "45", cid, timeout=70)
        require(not info(cid)["State"]["Running"], "Original service did not stop")

    def resume_original():
        for service in ("studio", "worker"):
            if service not in stopped:
                continue
            cid = baseline[service][0]
            require(info(cid)["Image"] == baseline[service][1], "Original image changed")
            if not info(cid)["State"]["Running"]:
                run("docker", "start", cid)
            require(info(cid)["State"]["Running"], "Original service failed to resume")
            stopped.remove(service)
        wait_studio(baseline["studio"][0], "http://127.0.0.1:3000")
        cutover.wait_ready(baseline["studio"][0], baseline["worker"][0])

    def transfer(args, path, mode):
        with path.open(mode) as stream:
            kwargs = {"stdout": stream, "stdin": subprocess.DEVNULL} if mode == "xb" else {
                "stdin": stream, "stdout": subprocess.PIPE}
            proc = subprocess.run(args, cwd=ROOT, stderr=subprocess.PIPE, timeout=300, **kwargs)
        require(proc.returncode == 0, "Backup/restore command failed: " + args[0])
        return proc.stdout

    try:
        idle(db, "framepilot")
        check_reservations(db, "framepilot")
        require(not (media / ".native-illustration.lock").exists()
                and not (media / ".native-illustration.lock").is_symlink(),
                "Native generation lock present")
        production_mounts = {service: info(baseline[service][0])["Mounts"]
                             for service in ("db", "studio", "worker")}
        db_mounts = production_mounts["db"]
        require(len(db_mounts) == 1 and db_mounts[0]["Type"] == "volume"
                and db_mounts[0]["Destination"] == "/var/lib/postgresql/data",
                "Unexpected production database volume")
        for service in ("studio", "worker"):
            require(any(m["Type"] == "bind" and m["Destination"] == "/app/data"
                        and Path(m["Source"]).resolve() == media and m["RW"]
                        for m in production_mounts[service]), "Production media mount mismatch")
        save(out / "production-mounts.json", production_mounts)
        old_ledger = ledger(db, "framepilot")
        require([entry["version"] for entry in old_ledger] == list(range(1,13)),
                "Expected production migration 12")
        ids = inventory_ids(db, "framepilot")
        initial_history = historical("http://127.0.0.1:3000", ids, media)
        save(out / "historical-before.json", initial_history)
        boundary_count = boundaries("http://127.0.0.1:3000", ids, media)
        model_hashes = {p: digest(ROOT / p) for p in MODELS}
        env_hash = digest(ROOT / ".env")
        require(build.recovery.production_snapshot() == baseline, "Production changed before backup")
        # No writes may occur during the backup; the maintainer must exclude external clients.
        stop_original("studio")
        idle(db, "framepilot")
        stop_original("worker")
        exclusive(db, "framepilot")
        check_reservations(db, "framepilot")
        tables = database_inventory(db, "framepilot")
        sequences = sequence_inventory(db, "framepilot")
        save(out / "sequence-inventory.json", sequences)
        require(ledger(db, "framepilot") == old_ledger and inventory_ids(db, "framepilot") == ids,
                "Production ledger/record inventory changed")
        files = media_inventory(media)
        save(out / "database-inventory.json", tables)
        save(out / "migration-ledger.json", old_ledger)
        save(out / "record-ids.json", ids)
        save(out / "media-inventory.json", files)
        save(out / "model-fingerprints.json", model_hashes)
        save(out / "environment-fingerprint.json", {"sha256": env_hash})
        archive = out / "database.dump"
        transfer(["docker", "exec", db, "pg_dump", "--format=custom", "--no-password",
                  "-U", "framepilot", "-d", "framepilot"], archive, "xb")
        require(archive.stat().st_size > 0, "Empty database backup")
        listing = transfer(["docker", "exec", "-i", db, "pg_restore", "--list"],
                           archive, "rb")
        require(listing and b"TABLE DATA" in listing, "Database archive inventory missing")
        (out / "database-archive-list.txt").write_bytes(listing)
        for name in sequences:
            require(re.search(r"(?m)^\d+;\s+\d+\s+\d+\s+SEQUENCE SET public "
                              + re.escape(name) + r"\s", listing.decode()),
                    "Archive missing sequence value: " + name)
        tar = out / "media.tar.gz"
        create_archive(media, tar, files)
        exclusive(db, "framepilot")
        check_reservations(db, "framepilot")
        require(database_inventory(db, "framepilot") == tables
                and sequence_inventory(db, "framepilot") == sequences
                and media_inventory(media) == files,
                "Production changed during backup")
        require({p: digest(ROOT / p) for p in MODELS} == model_hashes
                and digest(ROOT / ".env") == env_hash, "Models or configuration changed")
        save(out / "backup-fingerprints.json", {p.name: digest(p) for p in (archive, tar)})
        resume_original()
        require(build.recovery.production_snapshot() == baseline, "Production changed after resume")
        print("PASS: Consistent database/media backup; original services resumed.", flush=True)
        restored_media = out / "restored-media"
        extract_verified(tar, restored_media, files)
        print("PASS: Archived media independently extracted and verified.", flush=True)

        build.resources(18)
        network = run("docker", "network", "create", "--driver", "bridge", "--label", label, netname)
        net = json.loads(run("docker", "network", "inspect", network))[0]
        require(net["Id"] == network and net["Labels"].get(LABEL) == nonce
                and not net.get("Containers"), "Unexpected rehearsal network")
        restored_db = start("db", baseline["db"][1],
                            ["--memory", "512m", "--network-alias", "rehearsal-db"],
                            {"POSTGRES_USER": role, "POSTGRES_DB": role, "POSTGRES_PASSWORD": password})
        obj = owned(restored_db)
        require(not obj["HostConfig"]["PortBindings"] and len(obj["Mounts"]) == 1
                and obj["Mounts"][0]["Type"] == "volume"
                and obj["Mounts"][0]["Destination"] == "/var/lib/postgresql/data",
                "Unsafe private database boundary")
        deadline = time.monotonic() + 60
        while True:
            ready = subprocess.run(["docker", "exec", restored_db, "pg_isready", "-h",
                                    "127.0.0.1", "-U", role, "-d", role],
                                   stdin=subprocess.DEVNULL, capture_output=True, timeout=10)
            if ready.returncode == 0:
                break
            require(time.monotonic() < deadline, "Private database startup timeout")
            time.sleep(1)
        require(sql(restored_db, role, "SELECT current_database() || '|' || current_user") ==
                role + "|" + role and
                sql(restored_db, role, "SELECT count(*) FROM pg_tables WHERE schemaname='public'") == "0",
                "Private restore target not empty")
        transfer(["docker", "exec", "-i", restored_db, "pg_restore", "--single-transaction",
                  "--exit-on-error", "--no-owner", "--no-acl", "-U", role, "-d", role],
                 archive, "rb")
        restored_sequences = sequence_inventory(restored_db, role)
        require(database_inventory(restored_db, role) == tables
                and ledger(restored_db, role) == old_ledger
                and restored_sequences == sequences, "Restored database differs")
        save(out / "restored-database-inventory.json", tables)
        save(out / "restored-sequence-inventory.json", restored_sequences)
        print("PASS: Sequence definitions and current values restored:", len(sequences), flush=True)
        print("PASS: Every original public table restored.", flush=True)
        env = {"DATABASE_URL": f"postgresql://{role}:{password}@rehearsal-db:5432/{role}",
               "OLLAMA_BASE_URL": "http://127.0.0.1:1", "OLLAMA_MODEL": "qwen3:4b",
               "FRAMEPILOT_ALLOW_HOST_OLLAMA": "0", "FRAMEPILOT_ALLOW_REMOTE_OLLAMA": "0",
               "FRAMEPILOT_CONTAINER_STUDIO": "1", "FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT": "0",
               "FRAMEPILOT_DATA_DIR": "/app/data", "FRAMEPILOT_RENDER_CONCURRENCY": "1",
               "FRAMEPILOT_INFERENCE_CONCURRENCY": "1"}
        # No migration command: restore must already be on the accepted schema.
        migrated = database_inventory(restored_db, role)
        require(migrated == tables and ledger(restored_db, role) == old_ledger,
                "Unexpected schema or row change")
        check_reservations(restored_db, role)
        idle(restored_db, role)
        save(out / "restored-ledger.json", old_ledger)
        studio = start("studio", security.EXPECTED["studio"],
                       ["--init", "--memory", "2g", "--publish", "127.0.0.1:3102:3000",
                        "--mount", f"type=bind,src={restored_media},dst=/app/data,readonly"], env)
        obj = owned(studio)
        require(obj["Config"]["User"] == "node" and obj["HostConfig"]["PortBindings"] ==
                {"3000/tcp": [{"HostIp": "127.0.0.1", "HostPort": "3102"}]}
                and len(obj["Mounts"]) == 1 and not obj["Mounts"][0]["RW"]
                and Path(obj["Mounts"][0]["Source"]).resolve() == restored_media,
                "Unsafe isolated Studio boundary")
        wait_studio(studio, compiled.ORIGIN)
        with request(compiled.ORIGIN, "/api/v1/capabilities/illustration-edit") as response:
            require(json.load(response) == {"enabled": False}, "Illustration flag enabled")
        with request(compiled.ORIGIN, "/api/v1/illustrations", 404):
            pass
        with request(compiled.ORIGIN, "/api/v1/projects", 403, {"Origin": "http://evil.example"}):
            pass
        restored_history = historical(compiled.ORIGIN, ids, restored_media)
        require(restored_history == initial_history, "Historical API changed on candidate")
        save(out / "historical-restored.json", restored_history)
        require(boundaries(compiled.ORIGIN, ids, restored_media) == boundary_count,
                "Historical boundary coverage differs")
        require(database_inventory(restored_db, role) == migrated
                and sequence_inventory(restored_db, role) == sequences
                and media_inventory(restored_media) == files, "Restored data changed during readback")
        require(build.recovery.production_snapshot() == baseline
                and database_inventory(db, "framepilot") == tables
                and sequence_inventory(db, "framepilot") == sequences
                and media_inventory(media) == files
                and {p: digest(ROOT / p) for p in MODELS} == model_hashes
                and digest(ROOT / ".env") == env_hash, "Production changed during rehearsal")
        result = {"publicTablesVerified": len(tables),
                  "publicSequencesVerified": len(sequences),
                  "reusedVerifiedBackup": False,
                  "mediaFilesVerified": sum(not v.get("directory") for v in files.values()),
                  "historicalProjects": len(ids["projects"]), "historicalRevisions": len(ids["revisions"]),
                  "historicalExports": len(ids["exports"]), "historicalFiles": restored_history["verifiedFiles"],
                  "historicalRanges": restored_history["verifiedRanges"], "restoredMigration": 12,
                  "additionalRangeChecksPerType": boundary_count, "staticIllustrationParity": False,
                  "candidateImages": APPROVED}
    except BaseException as error:
        failure = str(error)
        print("REHEARSAL FAILED:", failure, flush=True)
    finally:
        if stopped:
            try:
                resume_original()
            except BaseException as error:
                cleanup.append("Original service restart: " + str(error))
        for kind in ("studio", "db"):
            if kind not in containers:
                continue
            try:
                cid = containers[kind]
                obj = owned(cid)
                args = ["docker", "rm", "-f"]
                if kind == "db":
                    require(len(obj["Mounts"]) == 1, "Unexpected database mounts")
                    volume = obj["Mounts"][0]
                    require(volume["Type"] == "volume"
                            and volume["Destination"] == "/var/lib/postgresql/data"
                            and re.fullmatch(r"[a-f0-9]{64}", volume["Name"])
                            and run("docker", "ps", "-aq", "--no-trunc", "--filter",
                                    "volume=" + volume["Name"]) == cid,
                            "Database volume not exclusive")
                    args.append("-v")
                (out / (kind + "-rehearsal.log")).write_text(run("docker", "logs", cid))
                run(*args, cid, timeout=90)
                del containers[kind]
            except BaseException as error:
                cleanup.append(str(error))
        if network and not containers:
            try:
                net = json.loads(run("docker", "network", "inspect", network))[0]
                require(net["Id"] == network and net["Labels"].get(LABEL) == nonce
                        and not net.get("Containers"), "Unexpected retained rehearsal network")
                run("docker", "network", "rm", network)
                network = None
            except BaseException as error:
                cleanup.append(str(error))
        try:
            after = build.recovery.production_snapshot()
            save(out / "production-after.json", after)
            require(after == baseline, "Original production baseline changed")
            if old_ledger is not None:
                require(ledger(db, "framepilot") == old_ledger, "Production ledger changed")
                check_reservations(db, "framepilot")
            if production_mounts is not None:
                require({service: info(baseline[service][0])["Mounts"]
                         for service in production_mounts} == production_mounts,
                        "Production mounts changed")
            require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
                    and not run("docker", "network", "ls", "-q", "--filter", "label=" + LABEL),
                    "Retained rehearsal infrastructure")
            compiled.port_clear()
            for service, candidate in candidates.items():
                require(inspect(candidate["tag"])["Id"] == security.EXPECTED[service],
                        "Candidate alias changed")
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == head, "Source changed")
            save(out / "resources-after.json", build.resources(18))
        except BaseException as error:
            cleanup.append(str(error))
        save(out / "outcome.json", {"passed": failure is None and not cleanup and result is not None,
                                    "failure": failure, "cleanupErrors": cleanup, "result": result,
                                    "retainedContainers": containers, "retainedNetwork": network,
                                    "productionMigrationApplied": False, "additionalInference": False,
                                    "productionCutoverPerformed": False, "staticIllustrationParityVerified": False,
                                    "productionDeploymentAuthorized": False})
        # The complete restored tree is covered by media-inventory.json; avoid duplicating
        # its checksums in the top-level evidence manifest. Keep archive and restored data.
        with (out / "SHA256SUMS").open("w") as manifest:
            for path in sorted(out.iterdir()):
                if path.name != "SHA256SUMS" and path.is_file() and not path.is_symlink():
                    manifest.write(digest(path) + "  " + path.name + "\n")
        print("Backup and evidence directory:", out, flush=True)
        if cleanup:
            print("Cleanup errors:", cleanup, flush=True)
    require(failure is None and not cleanup and result is not None, "Rehearsal incomplete")
    print(json.dumps(result, indent=2), flush=True)
    print("FP-037 BACKUP AND HISTORICAL READBACK VERIFIED; STATIC PARITY PENDING; NO DEPLOYMENT", flush=True)


if __name__ == "__main__":
    main()
