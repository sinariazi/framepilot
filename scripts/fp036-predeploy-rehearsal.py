#!/usr/bin/env python3
"""Consistent private backup and exact-image isolated restore/migration rehearsal."""
import hashlib
import importlib.util
import json
import os
import re
import secrets
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
spec = importlib.util.spec_from_file_location(
    "compiled", ROOT / "scripts/fp036-compiled-runtime.py")
compiled = importlib.util.module_from_spec(spec)
spec.loader.exec_module(compiled)
security, build = compiled.security, compiled.build
run, require, save, inspect = build.run, build.require, build.save, build.inspect
PRIOR = ROOT / "tmp/fp036/publication-verification-4br0malq"
LABEL = "framepilot.fp036.rehearsal"
FILES = {"approval.json", "captions.srt", "captions.vtt", "ffprobe.json",
         "manifest.json", "render-props.json", "verification.json", "video.mp4"}
MODELS = ("models/kokoro/kokoro-v1.0.onnx", "models/kokoro/voices-v1.0.bin",
          "models/whisper/ggml-base.en.bin")


def read(path):
    return json.loads(path.read_text())


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def media_inventory(root):
    require(root.is_dir() and not root.is_symlink() and root.resolve() == root,
            "Unsafe media directory")
    result = {}
    for path in sorted(root.rglob("*")):
        info = path.lstat()
        name = path.relative_to(root).as_posix()
        require(not path.is_symlink() and path.resolve().is_relative_to(root),
                "Unsafe media path")
        if stat.S_ISDIR(info.st_mode):
            result[name] = {"directory": True}
        else:
            require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1,
                    "Nonregular or linked media file")
            result[name] = {"sizeBytes": info.st_size, "sha256": digest(path)}
    return result


def create_archive(root, archive, inventory):
    with tarfile.open(archive, "w:gz", compresslevel=3, dereference=True) as tar:
        for name in inventory:
            tar.add(root / name, arcname=name, recursive=False)


def extract_verified(archive, destination, expected):
    destination.mkdir(mode=0o700)
    seen = set()
    with tarfile.open(archive, "r:gz") as tar:
        for member in tar:
            name = member.name
            require(name in expected and name not in seen and not Path(name).is_absolute()
                    and ".." not in Path(name).parts, "Unexpected archive member")
            target = destination / name
            require(target.resolve().is_relative_to(destination), "Unsafe archive member")
            if expected[name].get("directory"):
                require(member.isdir(), "Archive directory mismatch")
                target.mkdir(parents=True, exist_ok=True)
            else:
                require(member.isfile() and member.size == expected[name]["sizeBytes"],
                        "Archive file mismatch")
                target.parent.mkdir(parents=True, exist_ok=True)
                with tar.extractfile(member) as source, target.open("xb") as output:
                    shutil.copyfileobj(source, output, 1024 * 1024)
                require(digest(target) == expected[name]["sha256"], "Archived media hash mismatch")
                target.chmod(0o644)
            seen.add(name)
    require(seen == set(expected) and media_inventory(destination) == expected,
            "Restored media inventory mismatch")
    for path in destination.rglob("*"):
        if path.is_dir():
            path.chmod(0o755)
    destination.chmod(0o755)


def sql(cid, role, query):
    return run("docker", "exec", cid, "psql", "-X", "-q", "-A", "-t",
               "-U", role, "-d", role, "-v", "ON_ERROR_STOP=1", "-c", query)


def database_inventory(cid, role):
    require(sql(cid, role, "SELECT current_database() || '|' || current_user") ==
            role + "|" + role, "Database identity mismatch")
    names = json.loads(sql(cid, role, """SELECT coalesce(json_agg(tablename ORDER BY tablename),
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
    rows = [json.loads(line) for line in sql(cid, role, "; ".join(statements)).splitlines()]
    require(len(rows) == len(names), "Incomplete database fingerprint")
    return {row["table"]: {"rows": row["rows"], "sha256": row["sha256"]} for row in rows}


def sequence_inventory(cid, role):
    # pg_dump includes sequence definitions and SEQUENCE SET records.
    # Inspect without invoking nextval/setval. Exclude owner names because
    # the isolated restore deliberately uses a different database role.
    definitions = json.loads(sql(cid, role, """SELECT coalesce(json_agg(
json_build_object('name',sequencename,'type',data_type::text,
'start',start_value,'min',min_value,'max',max_value,'increment',increment_by,
'cycle',cycle,'cache',cache_size) ORDER BY sequencename),'[]'::json)
FROM pg_sequences WHERE schemaname='public'"""))
    result = {}
    for definition in definitions:
        name = definition["name"]
        require(re.fullmatch(r"[a-z][a-z0-9_]*", name) and name not in result,
                "Unexpected sequence identifier")
        state = json.loads(sql(cid, role,
            f"SELECT json_build_object('lastValue',last_value,'isCalled',is_called) "
            f"FROM public.\"{name}\""))
        require(type(state["lastValue"]) is int and type(state["isCalled"]) is bool,
                "Unexpected sequence state")
        result[name] = {"definition": definition, "state": state}
    return result


def ledger(cid, role):
    return json.loads(sql(cid, role, """SELECT json_agg(row_to_json(t) ORDER BY version)
FROM framepilot_migrations t"""))


def idle(cid, role):
    require(sql(cid, role, "SELECT count(*) FROM jobs WHERE status IN ('queued','running')") == "0",
            "Active jobs; maintenance window refused")


def exclusive(cid, role):
    idle(cid, role)
    require(sql(cid, role, """SELECT count(*) FROM pg_stat_activity WHERE datname=current_database()
AND backend_type='client backend' AND pid<>pg_backend_pid()""") == "0",
            "Other database clients present; close all writers")


def inventory_ids(cid, role):
    return json.loads(sql(cid, role, """SELECT json_build_object(
'projects',(SELECT coalesce(json_agg(id ORDER BY id),'[]'::json) FROM projects),
'revisions',(SELECT coalesce(json_agg(id ORDER BY id),'[]'::json) FROM revisions),
'exports',(SELECT coalesce(json_agg(json_build_object('id',e.id,'metadata',a.metadata)
ORDER BY e.id),'[]'::json) FROM exports e LEFT JOIN export_artifacts a ON a.export_id=e.id))"""))


def request(origin, path, status=200, headers=None):
    req = urllib.request.Request(origin + path, headers=headers or {})
    try:
        response = urllib.request.urlopen(req, timeout=30)
    except urllib.error.HTTPError as error:
        response = error
    require(response.status == status, "Unexpected HTTP status: " + path)
    return response


def historical(origin, ids, media):
    result = {"projects": {}, "revisions": {}, "exports": {}, "verifiedFiles": 0,
              "verifiedRanges": 0}
    for group in ("projects", "revisions"):
        for identity in ids[group]:
            require(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}", identity), "Unsafe record ID")
            with request(origin, "/api/v1/" + group + "/" + identity) as response:
                result[group][identity] = json.load(response)
    for record in ids["exports"]:
        identity = record["id"]
        require(re.fullmatch(r"[a-f0-9-]{36}", identity), "Unexpected export ID")
        path = "/api/v1/exports/" + identity
        with request(origin, path) as response:
            details = json.load(response)
        require(details["id"] == identity and details["artifacts"] == record["metadata"],
                "Historical metadata mismatch")
        result["exports"][identity] = details
        if record["metadata"] is None:
            continue
        files = record["metadata"]["files"]
        require(set(files) == FILES, "Incomplete historical artifact metadata")
        for name, fingerprint in files.items():
            local = media / "exports" / identity / name
            require(local.is_file() and not local.is_symlink() and
                    local.stat().st_size == fingerprint["sizeBytes"] and
                    digest(local) == fingerprint["sha256"], "Historical local file mismatch")
            url = path + "/files/" + name
            etag = '"' + fingerprint["sha256"] + '"'
            with request(origin, url) as response:
                require(response.headers.get("ETag") == etag, "Historical ETag mismatch")
                remote_hash = hashlib.sha256()
                received = 0
                while chunk := response.read(1024 * 1024):
                    received += len(chunk)
                    require(received <= fingerprint["sizeBytes"], "Historical HTTP body oversized")
                    remote_hash.update(chunk)
                require(received == fingerprint["sizeBytes"]
                        and remote_hash.hexdigest() == fingerprint["sha256"],
                        "Historical HTTP byte mismatch")
            end = min(63, fingerprint["sizeBytes"] - 1)
            with request(origin, url, 206, {"Range": f"bytes=0-{end}", "If-Range": etag}) as response:
                with local.open("rb") as source:
                    require(response.read() == source.read(end + 1), "Historical range mismatch")
                require(response.headers.get("Content-Range") ==
                        f"bytes 0-{end}/{fingerprint['sizeBytes']}", "Historical Content-Range mismatch")
            result["verifiedFiles"] += 1
            result["verifiedRanges"] += 1
    require(result["verifiedFiles"] > 0, "No verified historical exports")
    print("Historical API:", len(result["projects"]), "projects,",
          len(result["revisions"]), "revisions,", len(result["exports"]), "exports,",
          result["verifiedFiles"], "files and ranges", flush=True)
    return result


def wait_studio(cid, origin):
    deadline = time.monotonic() + 120
    while True:
        require(json.loads(run("docker", "inspect", cid))[0]["State"]["Running"],
                "Studio stopped")
        try:
            with urllib.request.urlopen(origin + "/projects", timeout=5) as response:
                if response.status == 200:
                    return
        except (OSError, urllib.error.URLError):
            pass
        require(time.monotonic() < deadline, "Studio startup timeout")
        time.sleep(2)


def main():
    require(sys.argv[1:] in ([], ["--reuse-verified-backup"]), "Unexpected arguments")
    reuse = bool(sys.argv[1:])
    retained = ROOT / "backups/fp036-predeploy-61kkkmnf"
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Expected local Apple Silicon Docker Desktop")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main" and not run("git", "status", "--porcelain")
            and head == run("git", "rev-parse", "origin/main"), "Expected clean synchronized main")
    require(not run("git", "diff", "--name-only", "637d5b42cb45c617461a5a772bc73caa61317cad",
                    head, "--", "apps", "packages", "Dockerfile", "compose.yaml", "pnpm-lock.yaml",
                    "package.json", "pnpm-workspace.yaml"), "Runtime source has changed since candidate build")
    candidates = security.verify_source()
    require(compiled.verified_manifest(compiled.SECURITY) == 44, "Security evidence mismatch")
    count = compiled.verified_manifest(PRIOR)
    require(count == 159, "Compiled evidence mismatch")
    prior = read(PRIOR / "outcome.json")
    require(prior["passed"] and prior["result"]["candidateImages"] == security.EXPECTED,
            "Compiled candidate qualification unavailable")
    baseline = build.recovery.production_snapshot()
    require(baseline == read(PRIOR / "production-before.json") ==
            read(PRIOR / "production-after.json"), "Production baseline changed")
    for service, candidate in candidates.items():
        require(inspect(candidate["tag"])["Id"] == security.EXPECTED[service]
                and inspect(build.PARENTS[service]["tag"])["Id"] == baseline[service][1],
                "Candidate or rollback image mismatch")
    for label in (LABEL, "framepilot.fp036.compiled", "framepilot.fp036.native-cli",
                  "framepilot.fp036.publication"):
        require(not run("docker", "ps", "-aq", "--filter", "label=" + label),
                "Existing disposable container: " + label)
    require(not run("docker", "network", "ls", "-q", "--filter", "label=" + LABEL),
            "Existing rehearsal network")
    compiled.port_clear()
    build.resources(20)
    media = ROOT / "data"
    backups = ROOT / "backups"
    backups.mkdir(exist_ok=True, mode=0o700)
    require(backups.resolve() == backups and not backups.is_symlink(), "Unsafe backup root")
    out = Path(tempfile.mkdtemp(prefix="fp036-predeploy-", dir=backups))
    print("Backup and evidence directory:", out, flush=True)
    save(out / "production-before.json", baseline)
    db = baseline["db"][0]
    nonce = secrets.token_hex(8)
    role = "fp036_" + nonce
    netname = "fp036-rehearsal-" + nonce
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

    def transfer(args, path, mode):
        with path.open(mode) as stream:
            kwargs = {"stdout": stream, "stdin": subprocess.DEVNULL} if mode == "xb" else {
                "stdin": stream, "stdout": subprocess.PIPE}
            proc = subprocess.run(args, cwd=ROOT, stderr=subprocess.PIPE, timeout=300, **kwargs)
        require(proc.returncode == 0, "Backup/restore command failed: " + args[0])
        return proc.stdout

    try:
        idle(db, "framepilot")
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
        require([entry["version"] for entry in old_ledger] == list(range(1,12)),
                "Expected production migration 11")
        require(sql(db, "framepilot", "SELECT to_regclass('public.native_workload_reservation') IS NULL")
                == "t", "Unexpected production reservation table")
        ids = inventory_ids(db, "framepilot")
        initial_history = historical("http://127.0.0.1:3000", ids, media)
        save(out / "historical-before.json", initial_history)
        model_hashes = {p: digest(ROOT / p) for p in MODELS}
        env_hash = digest(ROOT / ".env")
        require(build.recovery.production_snapshot() == baseline, "Production changed before backup")
        if reuse:
            require(retained.resolve() == retained and not retained.is_symlink()
                    and retained.stat().st_uid == os.getuid()
                    and retained.stat().st_mode & 0o077 == 0,
                    "Expected exact private retained backup")
            verified = compiled.verified_manifest(retained)
            previous = read(retained / "outcome.json")
            require(previous["passed"] is False
                    and previous["failure"] == "Isolated candidate migration failed"
                    and previous["cleanupErrors"] == []
                    and previous["retainedContainers"] == {}
                    and previous["retainedNetwork"] is None
                    and previous["productionMigrationApplied"] is False
                    and previous["productionCutoverPerformed"] is False
                    and previous["additionalInference"] is False
                    and (retained / "migration-1.log").read_text().strip()
                    == "exec /usr/local/bin/pnpm: exec format error",
                    "Unexpected retained rehearsal outcome")
            require(read(retained / "production-before.json") ==
                    read(retained / "production-after.json") == baseline,
                    "Retained production baseline changed")
            tables = read(retained / "database-inventory.json")
            sequences = read(retained / "sequence-inventory.json")
            files = read(retained / "media-inventory.json")
            require(tables == read(retained / "restored-database-inventory.json")
                    == database_inventory(db, "framepilot")
                    and sequences == read(retained / "restored-sequence-inventory.json")
                    == sequence_inventory(db, "framepilot")
                    and files == media_inventory(media)
                    == media_inventory(retained / "restored-media")
                    and old_ledger == read(retained / "migration-ledger.json")
                    and ids == read(retained / "record-ids.json")
                    and initial_history == read(retained / "historical-before.json")
                    and model_hashes == read(retained / "model-fingerprints.json")
                    and {"sha256": env_hash} == read(retained / "environment-fingerprint.json")
                    and production_mounts == read(retained / "production-mounts.json"),
                    "Production or retained backup changed")
            fingerprints = read(retained / "backup-fingerprints.json")
            require(set(fingerprints) == {"database.dump", "media.tar.gz"},
                    "Unexpected backup inventory")
            for name in ("database-inventory.json", "sequence-inventory.json",
                         "migration-ledger.json", "record-ids.json", "media-inventory.json",
                         "model-fingerprints.json", "environment-fingerprint.json",
                         "database-archive-list.txt", "backup-fingerprints.json",
                         "database.dump", "media.tar.gz"):
                source = retained / name
                require(source.is_file() and not source.is_symlink()
                        and source.resolve().is_relative_to(retained), "Unsafe retained file")
                shutil.copyfile(source, out / name)
                require(digest(source) == digest(out / name), "Retained copy mismatch")
            for name, fingerprint in fingerprints.items():
                require(digest(out / name) == fingerprint, "Retained archive digest mismatch")
            save(out / "backup-reuse.json", {"source": str(retained),
                 "sourceManifestSha256": digest(retained / "SHA256SUMS"),
                 "sourceManifestEntries": verified, "productionServicesStopped": False,
                 "newProductionDumpCreated": False})
            archive, tar = out / "database.dump", out / "media.tar.gz"
            require(build.recovery.production_snapshot() == baseline,
                    "Production changed before isolated restoration")
            print("PASS: Verified retained backup reused; original services not stopped.", flush=True)
        else:
            # No writes may occur during the backup; the maintainer must exclude external clients.
            stop_original("studio")
            idle(db, "framepilot")
            stop_original("worker")
            exclusive(db, "framepilot")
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
        for step, expected in ((1, [12]), (2, [])):
            command = ["docker", "run", "--rm", "--pull=never", "--name", netname + "-migrate-" + str(step),
                       "--label", label, "--network", netname, "--memory", "1g",
                       "--entrypoint", "node", "--workdir", "/app/packages/storage"]
            for key in env:
                command += ["--env", key]
            command += [security.EXPECTED["worker"], "--import", "tsx",
                        "/app/packages/storage/src/cli.ts", "migrate"]
            proc = subprocess.run(command, cwd=ROOT, env=dict(os.environ, **env),
                                  stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=90)
            (out / f"migration-{step}.log").write_text(proc.stdout + proc.stderr)
            if proc.returncode != 0:
                # The CLI intentionally redacts underlying database errors. Only
                # show a bounded redacted subprocess diagnostic.
                diagnostic = re.sub(r"(?i)postgres(?:ql)?://[^\s\"']+",
                                    "[REDACTED_DATABASE_URL]", proc.stdout + proc.stderr)
                diagnostic = diagnostic.replace(password, "[REDACTED]")
                print("Migration diagnostic:", diagnostic[-1500:], flush=True)
            require(proc.returncode == 0, "Isolated candidate migration failed")
            lines = [line for line in proc.stdout.splitlines() if line.startswith("{")]
            require(len(lines) == 1 and json.loads(lines[0]) ==
                    {"applied": expected, "status": "migrated"}, "Unexpected migration result")
        new_ledger = ledger(restored_db, role)
        require(new_ledger[:-1] == old_ledger and new_ledger[-1]["version"] == 12
                and new_ledger[-1]["sha256"] ==
                digest(ROOT / "packages/storage/migrations/012_native_workload_reservation.sql"),
                "Migration ledger mismatch")
        migrated = database_inventory(restored_db, role)
        require(set(migrated) == set(tables) | {"native_workload_reservation"}
                and migrated["native_workload_reservation"]["rows"] == 0
                and all(migrated[k] == v for k,v in tables.items() if k != "framepilot_migrations"),
                "Migration changed existing table data")
        idle(restored_db, role)
        migrated_sequences = sequence_inventory(restored_db, role)
        require(migrated_sequences == sequences, "Migration changed sequence definitions or values")
        save(out / "migrated-sequence-inventory.json", migrated_sequences)
        save(out / "migrated-database-inventory.json", migrated)
        save(out / "migrated-ledger.json", new_ledger)
        print("PASS: Candidate migration 12 additive and idempotent.", flush=True)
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
                  "reusedVerifiedBackup": reuse,
                  "mediaFilesVerified": sum(not v.get("directory") for v in files.values()),
                  "historicalProjects": len(ids["projects"]), "historicalRevisions": len(ids["revisions"]),
                  "historicalExports": len(ids["exports"]), "historicalFiles": restored_history["verifiedFiles"],
                  "historicalRanges": restored_history["verifiedRanges"], "restoredMigration": 11,
                  "rehearsedMigration": 12, "repeatMigration": [], "candidateImages": security.EXPECTED}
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
            require(not run("git", "status", "--porcelain"), "Source changed")
        except BaseException as error:
            cleanup.append(str(error))
        save(out / "outcome.json", {"passed": failure is None and not cleanup and result is not None,
                                    "failure": failure, "cleanupErrors": cleanup, "result": result,
                                    "retainedContainers": containers, "retainedNetwork": network,
                                    "productionMigrationApplied": False, "additionalInference": False,
                                    "productionCutoverPerformed": False})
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
    print("FP-036 PREDEPLOYMENT REHEARSAL VERIFIED; PRODUCTION STILL ON MIGRATION 11", flush=True)


if __name__ == "__main__":
    main()
