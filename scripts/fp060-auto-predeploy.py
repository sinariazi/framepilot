#!/usr/bin/env python3
"""Private read-only backup and exact-image startup/readback, never deploy."""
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
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
SOURCE = "2c16df56ad23e075d3cde36ea2d6b0980156a511"
BRANCH = "feat/fp060-private-auto-production"
PARENTS = {
    "studio": "sha256:3766041390c035ac980f384237526f2c9acfec7030df7697c80188542748a147",
    "worker": "sha256:93e883a76995c2f60989f347d01474ae6415e78c51b45a049bb93f3a1aa2314e",
    "db": "sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a",
}
CANDIDATES = {
    "studio": "sha256:c5fa740074ef7f06e2981bc9f9bfacd142c73ebcf00e67f940fc1a7ac814e6d1",
    "worker": "sha256:bea2ff8c03516d67d8bd5512fcbd1b86545f910b964caeda6f46fb9b1e946a51",
}
DUMP = ROOT / "tmp/fp060-auto-migration-rehearsal-kXZ9sP2Y/production-database.dump"
DUMP_SHA = "3ce0ee7afb088b3e81a96138f5692aedb7ebdf1344b49f130abcd924c77ae296"
REHEARSAL = ROOT / "tmp/fp060-auto-migration-resume-7rhAUZ94"
BUILD = ROOT / "tmp/fp060-auto-docker-candidates-aM3tkQ3z"
LABEL = "framepilot.fp060.auto-predeploy"
PRIOR_BACKUP = ROOT / "backups/fp060-auto-predeploy-f1y_4sfh"
# Exact stable diagnostic fingerprints; refuse further unreviewed changes.
REVIEWED_DELTA = {
    "artifact_cache": {"rows": 137, "sha256": "5807255d91cc36815f71ba84b10bff376def2bbfa78d530af7866c1926b8c899"},
    "assets": {"rows": 78, "sha256": "5f4b8543dab44e41a386572e83832dffbde62bcc55678cdfae98cf9f34c29ad4"},
    "frozen_manifests": {"rows": 41, "sha256": "05088c0950e09832534f80b3a2166b6254ad6e308a14a964e4268132333f2a1b"},
    "job_events": {"rows": 595, "sha256": "c6b1b2b287da670b78a15c425d8e5f31baba067f2d11afd0c568f61e2207aa15"},
    "jobs": {"rows": 94, "sha256": "bc139e745778856585beb8f2449c991152964092484d7f3a4e3998012e0e96ba"},
    "projects": {"rows": 18, "sha256": "51f3784f2894f0ca3cbadcbd1e16fb68a32dc66c29e19aaf41d1d06e4fbf19a0"},
    "revisions": {"rows": 34, "sha256": "611fa9013881eab851b3f18db4a21203f3fa5c42f84cf762a815d887c7872091"},
    "workflow_jobs": {"rows": 94, "sha256": "eceaaa0ec56832edaf50048edd3d8390ff278ca37d5e9216231ec571677b2f2c"},
    "workflow_runs": {"rows": 34, "sha256": "23cc6d5065b283328260c2aa2c9dcb8756a01b72f1918125c6c98ad653eed7d1"},
    "workflow_scene_media": {"rows": 82, "sha256": "460f884f3eca9994c6954c3fdc7f323267a0d77e02ea805d65dde58aa124ea18"},
}


def load_helpers():
    spec = importlib.util.spec_from_file_location(
        "fp060_backup_helpers", ROOT / "scripts/fp036-predeploy-rehearsal.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


r = load_helpers()
run, require, save, digest = r.run, r.require, r.save, r.digest


def inspect(container):
    return json.loads(run("docker", "inspect", container))[0]


def snapshot():
    result = {}
    for service, image in PARENTS.items():
        name = "framepilot-" + service + "-1"
        obj = inspect(name)
        require(obj["Image"] == image and obj["State"]["Running"],
                "Unexpected production image or state: " + service)
        result[service] = {
            "id": obj["Id"], "image": image,
            "startedAt": obj["State"]["StartedAt"],
            "restartCount": obj["RestartCount"], "mounts": obj["Mounts"],
        }
    return result


def compare_existing(before, after, path="root"):
    # Permit additive response fields, but never silently accept changed or
    # missing historical values, reordered arrays, or changed artifact bindings.
    if isinstance(before, dict):
        require(isinstance(after, dict) and set(before) <= set(after),
                "Missing historical field: " + path)
        for key in before:
            compare_existing(before[key], after[key], path + "." + key)
    elif isinstance(before, list):
        require(isinstance(after, list) and len(before) == len(after),
                "Historical array changed: " + path)
        for index, item in enumerate(before):
            compare_existing(item, after[index], path + "[" + str(index) + "]")
    else:
        require(type(before) is type(after) and before == after,
                "Historical value changed: " + path)


READBACK = r"""
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const origin = "http://127.0.0.1:3000";
const out = { projects: {}, revisions: {}, exports: {}, verifiedFiles: 0, verifiedRanges: 0 };
async function get(path, status = 200, headers = {}) {
  const response = await fetch(origin + path, { headers, signal: AbortSignal.timeout(30000) });
  assert.equal(response.status, status, path);
  return response;
}
for (const group of ["projects", "revisions"]) {
  for (const id of ids[group]) {
    out[group][id] = await (await get("/api/v1/" + group + "/" + encodeURIComponent(id))).json();
  }
}
for (const record of ids.exports) {
  const path = "/api/v1/exports/" + encodeURIComponent(record.id);
  const detail = await (await get(path)).json();
  assert.equal(detail.id, record.id);
  assert.deepEqual(detail.artifacts, record.metadata);
  out.exports[record.id] = detail;
  if (!record.metadata) continue;
  assert.equal(Object.keys(record.metadata.files).length, 8);
  for (const [name, fingerprint] of Object.entries(record.metadata.files)) {
    const url = path + "/files/" + encodeURIComponent(name);
    const response = await get(url);
    const etag = '"' + fingerprint.sha256 + '"';
    assert.equal(response.headers.get("etag"), etag);
    const data = Buffer.from(await response.arrayBuffer());
    assert.equal(data.length, fingerprint.sizeBytes);
    assert.equal(createHash("sha256").update(data).digest("hex"), fingerprint.sha256);
    const end = Math.min(63, data.length - 1);
    const partial = await get(url, 206, { Range: "bytes=0-" + end, "If-Range": etag });
    assert.equal(partial.headers.get("content-range"), "bytes 0-" + end + "/" + data.length);
    assert.deepEqual(Buffer.from(await partial.arrayBuffer()), data.subarray(0, end + 1));
    out.verifiedFiles++;
    out.verifiedRanges++;
  }
}
console.log(JSON.stringify(out));
"""


def main():
    require(sys.argv[1:] in (["--read-only-backup-and-runtime"], ["--refresh-backup-and-runtime"]),
            "Explicit read-only rehearsal option required")
    refresh = sys.argv[1:] == ["--refresh-backup-and-runtime"]
    require(run("git", "branch", "--show-current") == BRANCH
            and not run("git", "status", "--porcelain")
            and run("git", "rev-parse", "HEAD") == run("git", "rev-parse", "origin/" + BRANCH),
            "Expected synchronized clean feature branch")
    require(not run("git", "diff", "--name-only", SOURCE, "HEAD", "--",
                    "apps", "packages", "e2e", "Dockerfile", ".dockerignore", "compose.yaml",
                    "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml"),
            "Qualified runtime source changed")
    require(run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Expected local Docker Desktop")
    r.build.resources(25)
    for service, image in CANDIDATES.items():
        tag = (BUILD / (service + "-tag.txt")).read_text().strip()
        obj = json.loads(run("docker", "image", "inspect", tag))[0]
        require(obj["Id"] == image
                and obj["Config"]["Labels"]["org.opencontainers.image.revision"] == SOURCE,
                "Candidate identity changed")
    report = json.loads((REHEARSAL / "migration-rehearsal-report.json").read_text())
    require(report["qualifiedSource"] == SOURCE and report["isolatedMigrationPassed"]
            and report["historicalDatabaseRecordsUnchanged"]
            and not report["productionMigrationPerformed"], "Migration rehearsal not qualified")
    require(DUMP.is_file() and not DUMP.is_symlink() and digest(DUMP) == DUMP_SHA,
            "Retained database dump changed")
    baseline = snapshot()
    if refresh:
        previous = json.loads((PRIOR_BACKUP / "predeploy-report.json").read_text())
        require(previous["passed"] and previous["qualifiedSource"] == SOURCE
                and previous["candidateImages"] == CANDIDATES
                and not previous["productionDeploymentPerformed"], "Prior qualification not accepted")
        require(baseline == json.loads((PRIOR_BACKUP / "production-before.json").read_text())
                == json.loads((PRIOR_BACKUP / "production-after.json").read_text()),
                "Original runtime changed since qualification")
    db = baseline["db"]["id"]
    media = ROOT / "data"
    for service in ("studio", "worker"):
        require(any(m["Type"] == "bind" and m["Destination"] == "/app/data"
                    and Path(m["Source"]).resolve() == media and m["RW"]
                    for m in baseline[service]["mounts"]), "Production media mount mismatch")
    r.idle(db, "framepilot")
    require(r.sql(db, "framepilot", "SELECT count(*) FROM native_workload_reservation") == "0",
            "Native workload reservation present")
    require(not (media / ".native-illustration.lock").exists(), "Native workload lock present")
    old_ledger = r.ledger(db, "framepilot")
    require([entry["version"] for entry in old_ledger] == list(range(1,18)),
            "Production ledger changed")
    backup_root = ROOT / "backups"
    backup_root.mkdir(exist_ok=True, mode=0o700)
    require(backup_root.resolve() == backup_root, "Unsafe backup root")
    out = Path(tempfile.mkdtemp(prefix="fp060-auto-predeploy-", dir=backup_root))
    print("Private backup and evidence:", out, flush=True)
    save(out / "production-before.json", baseline)
    nonce = secrets.token_hex(8)
    network = "fp060-auto-predeploy-" + nonce
    label = LABEL + "=" + nonce
    password = secrets.token_hex(24)
    network_id = None
    failure = None
    cleanup_errors = []
    result = {}
    containers = {}
    tables = sequences = files = models = env_hash = restored_media = config_inventory = None
    production_verified = False

    def start(kind, image, options, env):
        command = ["docker", "run", "-d", "--pull=never", "--name", network + "-" + kind,
                   "--label", label, "--network", network, *options]
        for key in env:
            command += ["--env", key]
        command.append(image)
        proc = subprocess.run(command, env=dict(os.environ, **env), stdin=subprocess.DEVNULL,
                              capture_output=True, text=True, timeout=90)
        require(proc.returncode == 0, "Isolated container launch failed: " + kind)
        cid = proc.stdout.strip()
        obj = inspect(cid)
        require(obj["Image"] == image and obj["Config"]["Labels"].get(LABEL) == nonce
                and set(obj["NetworkSettings"]["Networks"]) == {network}
                and not obj["HostConfig"]["PortBindings"], "Unexpected fixture boundary")
        containers[kind] = cid
        return cid

    try:
        tables = r.database_inventory(db, "framepilot")
        sequences = r.sequence_inventory(db, "framepilot")
        if refresh:
            prior_tables = json.loads((PRIOR_BACKUP / "database-inventory.json").read_text())
            expected_tables = dict(prior_tables, **REVIEWED_DELTA)
            mismatches = {
                name: {"expected": expected_tables.get(name), "actual": tables.get(name)}
                for name in sorted(set(expected_tables) | set(tables))
                if expected_tables.get(name) != tables.get(name)
            }
            if mismatches:
                save(out / "database-delta-mismatch.json", mismatches)
                print("Database delta mismatch:", json.dumps(mismatches, indent=2), flush=True)
            require(not mismatches,
                    "Current database differs from reviewed diagnostic; stop before backup")
            require(old_ledger == json.loads((PRIOR_BACKUP / "migration-ledger.json").read_text()),
                    "Original migration ledger changed")
            recent = json.loads(r.sql(db, "framepilot", """SELECT coalesce(json_agg(row_to_json(j)),'[]'::json)
FROM (SELECT id,project_id,revision_id,kind,status,created_at,updated_at,
input->'generationSelection'->>'provider' AS provider FROM jobs
ORDER BY created_at DESC,id DESC LIMIT 2) j"""))
            require(len(recent) == 2 and all(j["status"] in ("completed", "failed", "cancelled") for j in recent),
                    "Recent jobs not terminal")
            save(out / "refresh-delta.json", {"priorBackup": str(PRIOR_BACKUP),
                 "reviewedTables": REVIEWED_DELTA, "recentJobs": recent,
                 "previousSequences": json.loads((PRIOR_BACKUP / "sequence-inventory.json").read_text()),
                 "currentSequences": sequences})
            print("PASS: Exact reviewed ten-table delta; recent jobs:",
                  [(j["kind"], j["status"], j["provider"]) for j in recent], flush=True)
        ids = r.inventory_ids(db, "framepilot")
        files = r.media_inventory(media)
        media_bytes = sum(item.get("sizeBytes", 0) for item in files.values())
        require(shutil.disk_usage(ROOT).free >= 25 * 2**30 + media_bytes * 2 + DUMP.stat().st_size,
                "Insufficient physical disk for archive and verified extraction")
        models = {p: digest(ROOT / p) for p in r.MODELS}
        env_hash = digest(ROOT / ".env")
        if refresh:
            require(models == json.loads((PRIOR_BACKUP / "model-fingerprints.json").read_text())
                    and env_hash == json.loads((PRIOR_BACKUP / "environment-fingerprint.json").read_text())["sha256"],
                    "Model or configuration changed since qualification")
            for name, sha in json.loads((PRIOR_BACKUP / "backup-fingerprints.json").read_text()).items():
                require(name in ("database.dump", "media.tar.gz")
                        and digest(PRIOR_BACKUP / name) == sha, "Original backup changed")
        save(out / "database-inventory.json", tables)
        save(out / "sequence-inventory.json", sequences)
        save(out / "media-inventory.json", files)
        save(out / "migration-ledger.json", old_ledger)
        save(out / "model-fingerprints.json", models)
        save(out / "environment-fingerprint.json", {"sha256": env_hash})
        history = r.historical("http://127.0.0.1:3000", ids, media)
        save(out / "historical-before.json", history)

        # Refresh captures the newer snapshot; isolated restore must match it.
        archive = out / "database.dump"
        if refresh:
            with archive.open("xb") as stream:
                subprocess.run(["docker", "exec", db, "pg_dump", "--format=custom",
                                "--no-owner", "--no-privileges", "--no-password",
                                "-U", "framepilot", "-d", "framepilot"], stdout=stream,
                               stdin=subprocess.DEVNULL, check=True, timeout=300)
            require(archive.stat().st_size > 0, "Empty refreshed database dump")
        else:
            shutil.copyfile(DUMP, archive)
            require(digest(archive) == DUMP_SHA, "Backup copy hash mismatch")
        with archive.open("rb") as stream:
            listing = subprocess.run(["docker", "exec", "-i", db, "pg_restore", "--list"],
                                     stdin=stream, capture_output=True, check=True, timeout=90).stdout
        (out / "database-archive-list.txt").write_bytes(listing)
        for name in sequences:
            require(re.search(r"(?m)^\d+;\s+\d+\s+\d+\s+SEQUENCE SET public "
                              + re.escape(name) + r"\s", listing.decode()),
                    "Archive missing sequence value: " + name)
        tar = out / "media.tar.gz"
        r.create_archive(media, tar, files)
        restored_media = out / "restored-media"
        r.extract_verified(tar, restored_media, files)
        # Keep credentials private locally, never emit them in a report.
        configuration = out / "private-config"
        configuration.mkdir(mode=0o700)
        shutil.copyfile(ROOT / ".env", configuration / ".env")
        (configuration / ".env").chmod(0o600)
        config_files = inspect(baseline["studio"]["id"])["Config"]["Labels"].get(
            "com.docker.compose.project.config_files", "").split(",")
        require(config_files and all(config_files), "Missing deployed Compose file list")
        config_inventory = []
        for i, raw in enumerate(config_files):
            path = Path(raw).resolve()
            require(path.is_relative_to(ROOT) and path.is_file(), "Missing or unsafe Compose source")
            destination = configuration / (str(i) + "-" + path.name)
            shutil.copyfile(path, destination)
            destination.chmod(0o600)
            config_inventory.append({"source": str(path), "backup": destination.name,
                                     "sha256": digest(destination)})
        if refresh:
            require(config_inventory == json.loads((PRIOR_BACKUP / "compose-inventory.json").read_text()),
                    "Original Compose source changed")
        save(out / "compose-inventory.json", config_inventory)
        save(out / "backup-fingerprints.json", {p.name: digest(p) for p in (archive, tar)})
        require(r.database_inventory(db, "framepilot") == tables
                and r.sequence_inventory(db, "framepilot") == sequences
                and r.media_inventory(media) == files and snapshot() == baseline,
                "Production changed during read-only backup")
        print("PASS: Database/media backup and extracted media fingerprints", flush=True)

        r.build.resources(25)
        network_id = run("docker", "network", "create", "--internal", "--label", label, network)
        net = json.loads(run("docker", "network", "inspect", network_id))[0]
        require(net["Internal"] and net["Labels"].get(LABEL) == nonce, "Network isolation failed")
        fixture = start("db", PARENTS["db"], ["--memory", "1g"], {
            "POSTGRES_DB": "framepilot", "POSTGRES_USER": "framepilot", "POSTGRES_PASSWORD": password})
        deadline = time.monotonic() + 120
        while subprocess.run(["docker", "exec", fixture, "pg_isready", "-h", "127.0.0.1",
                              "-U", "framepilot", "-d", "framepilot"],
                             capture_output=True, timeout=10).returncode:
            require(time.monotonic() < deadline, "Isolated database startup timed out")
            time.sleep(2)
        require(r.sql(fixture, "framepilot", "SELECT count(*) FROM pg_tables WHERE schemaname='public'") == "0",
                "Restore target is not empty")
        with archive.open("rb") as stream:
            subprocess.run(["docker", "exec", "-i", fixture, "pg_restore", "--single-transaction",
                            "--exit-on-error", "--no-owner", "--no-acl", "-U", "framepilot",
                            "-d", "framepilot"], stdin=stream, check=True, timeout=300)
        require(r.database_inventory(fixture, "framepilot") == tables
                and r.sequence_inventory(fixture, "framepilot") == sequences,
                "Restored database or sequence differs from production")
        print("PASS: All historical tables and sequence values restored", flush=True)

        env = {
            "DATABASE_URL": "postgresql://framepilot:" + password + "@" + network + "-db:5432/framepilot",
            "OLLAMA_BASE_URL": "http://127.0.0.1:1", "OLLAMA_MODEL": "gemma4:12b",
            "FRAMEPILOT_ALLOW_HOST_OLLAMA": "0", "FRAMEPILOT_ALLOW_REMOTE_OLLAMA": "0",
            "FRAMEPILOT_ENABLE_HOSTED_GENERATION": "0", "FRAMEPILOT_ENABLE_HOSTED_RECOVERY": "0",
            "AI_GATEWAY_API_KEY": "", "FRAMEPILOT_CONTAINER_STUDIO": "1",
            "FRAMEPILOT_DATA_DIR": "/app/data", "FRAMEPILOT_RENDER_CONCURRENCY": "1",
            "FRAMEPILOT_INFERENCE_CONCURRENCY": "1",
        }
        code = ('import assert from "node:assert/strict";'
                'import {createPool,migrate} from "@framepilot/storage";'
                'const pool=createPool(process.env.DATABASE_URL);'
                'try {assert.deepEqual(await migrate(pool),[18,19,20,21,22,23]);'
                'assert.deepEqual(await migrate(pool),[]);console.log("Migrations verified");}'
                'finally {await pool.end();}')
        subprocess.run(["docker", "run", "--rm", "--pull=never", "--label", label,
                        "--network", network, "--memory", "1g", "--env", "DATABASE_URL",
                        "--workdir", "/app/apps/worker", "--entrypoint", "node",
                        CANDIDATES["worker"], "--import", "tsx", "--input-type=module", "-e", code],
                       env=dict(os.environ, **env), check=True, timeout=120)
        migrated = r.database_inventory(fixture, "framepilot")
        ledger = r.ledger(fixture, "framepilot")
        require(all(migrated[k] == v for k,v in tables.items() if k != "framepilot_migrations")
                and ledger[:17] == old_ledger
                and [entry["version"] for entry in ledger] == list(range(1,24))
                and r.sequence_inventory(fixture, "framepilot") == sequences,
                "Migration changed historical data")
        for entry in ledger:
            files_for_version = list((ROOT / "packages/storage/migrations").glob(
                f"{entry['version']:03d}_*.sql"))
            require(len(files_for_version) == 1 and digest(files_for_version[0]) == entry["sha256"],
                    "Migrated ledger hash mismatch")
        save(out / "migrated-ledger.json", ledger)
        mounts = ["--mount", "type=bind,src=" + str(restored_media) + ",dst=/app/data,readonly"]
        for model in r.MODELS:
            mounts += ["--mount", "type=bind,src=" + str(ROOT / model) + ",dst=/app/" + model + ",readonly"]
        studio = start("studio", CANDIDATES["studio"], ["--init", "--memory", "2g", *mounts], env)
        deadline = time.monotonic() + 120
        while True:
            require(inspect(studio)["State"]["Running"], "Candidate Studio stopped")
            probe = subprocess.run(["docker", "exec", studio, "node", "-e",
                "fetch('http://127.0.0.1:3000/projects').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"],
                capture_output=True, timeout=15)
            if probe.returncode == 0:
                break
            require(time.monotonic() < deadline, "Candidate Studio startup timeout")
            time.sleep(2)
        code = "const ids = " + json.dumps(ids) + ";\n" + READBACK
        proc = subprocess.run(["docker", "exec", "-i", studio, "node", "--input-type=module"],
                              input=code, capture_output=True, text=True, timeout=900)
        (out / "studio-readback.log").write_text(proc.stderr)
        require(proc.returncode == 0, "Candidate historical API failed; inspect studio-readback.log")
        candidate_history = json.loads(proc.stdout)
        save(out / "historical-candidate.json", candidate_history)
        compare_existing(history, candidate_history)
        require(r.database_inventory(fixture, "framepilot") == migrated,
                "Historical readback modified isolated data")
        print("PASS: Compiled Studio historical API, artifact hashes and ranges:",
              candidate_history["verifiedFiles"], candidate_history["verifiedRanges"], flush=True)
        run("docker", "stop", "--time", "15", studio, timeout=30)

        # Idle Worker only: no synthetic jobs, no real inference or rendering.
        worker = start("worker", CANDIDATES["worker"], ["--init", "--memory", "2g", *mounts], env)
        deadline = time.monotonic() + 60
        while True:
            require(inspect(worker)["State"]["Running"], "Candidate Worker stopped")
            logs = run("docker", "logs", worker)
            if "Workflow worker ready." in logs:
                break
            require(time.monotonic() < deadline, "Candidate Worker readiness timeout")
            time.sleep(2)
        time.sleep(5)
        require(inspect(worker)["State"]["Running"], "Candidate Worker failed after startup")
        r.idle(fixture, "framepilot")
        require(r.database_inventory(fixture, "framepilot") == migrated
                and r.sequence_inventory(fixture, "framepilot") == sequences,
                "Idle candidate Worker modified restored data")
        print("PASS: Exact candidate Worker started on isolated migrated database", flush=True)
        result = {
            "backupRestorePassed": True, "mediaBackupPassed": True,
            "backupRefreshed": refresh, "backupFingerprints": {f.name: digest(f) for f in (archive, tar)},
            "reviewedDeltaVerified": refresh, "priorBackup": str(PRIOR_BACKUP) if refresh else None,
            "historicalTables": len(tables) - 1, "sequencesVerified": len(sequences),
            "mediaFilesVerified": sum(not item.get("directory") for item in files.values()),
            "migrationsApplied": list(range(18,24)),
            "historicalProjects": len(ids["projects"]), "historicalRevisions": len(ids["revisions"]),
            "historicalExports": len(ids["exports"]),
            "verifiedExportFiles": candidate_history["verifiedFiles"],
            "verifiedExportRanges": candidate_history["verifiedRanges"],
            "compiledStudioReadbackPassed": True, "idleWorkerStartupPassed": True,
        }
    except BaseException as error:
        failure = str(error).replace(password, "[REDACTED]") if isinstance(error, RuntimeError) else type(error).__name__
        print("Predeployment qualification stopped:", failure, flush=True)
    finally:
        try:
            for cid in run("docker", "ps", "-aq", "--filter", "label=" + label).splitlines():
                obj = inspect(cid)
                require(obj["Id"] not in [v["id"] for v in baseline.values()]
                        and obj["Config"]["Labels"].get(LABEL) == nonce,
                        "Fixture ownership mismatch")
                run("docker", "rm", "-fv", obj["Id"], timeout=60)
            if network_id:
                obj = json.loads(run("docker", "network", "inspect", network_id))[0]
                require(obj["Labels"].get(LABEL) == nonce, "Network ownership mismatch")
                run("docker", "network", "rm", network_id)
        except BaseException as error:
            cleanup_errors.append(type(error).__name__)
        try:
            after = snapshot()
            save(out / "production-after.json", after)
            require(after == baseline, "Production runtime changed")
            require(r.ledger(db, "framepilot") == old_ledger, "Production migration ledger changed")
            if tables is not None:
                require(r.database_inventory(db, "framepilot") == tables, "Production database changed")
            if sequences is not None:
                require(r.sequence_inventory(db, "framepilot") == sequences, "Production sequences changed")
            if files is not None:
                require(r.media_inventory(media) == files, "Production media changed")
            if env_hash is not None:
                require(digest(ROOT / ".env") == env_hash, "Environment changed")
            if models is not None:
                require({p: digest(ROOT / p) for p in r.MODELS} == models, "Models changed")
            if restored_media is not None and result:
                require(r.media_inventory(restored_media) == files, "Restored media changed")
            for item in config_inventory or []:
                require(digest(Path(item["source"])) == item["sha256"], "Compose source changed")
            production_verified = all(value is not None for value in (tables, sequences, files, models, env_hash, config_inventory))
        except BaseException as error:
            cleanup_errors.append(str(error) if isinstance(error, RuntimeError) else type(error).__name__)
        passed = failure is None and not cleanup_errors and bool(result)
        final = {
            "passed": passed, "failure": failure, "cleanupErrors": cleanup_errors,
            "qualifiedSource": SOURCE, "candidateImages": CANDIDATES,
            **result, "productionUnchangedVerified": production_verified,
            "productionDeploymentPerformed": False, "productionMigrationPerformed": False,
            "newInferenceRequests": 0, "realVideoProductionTested": False,
            "securityRiskAccepted": False, "editorialApproval": False,
        }
        save(out / "predeploy-report.json", final)
        print(json.dumps(final, indent=2), flush=True)
        print("Private evidence:", out, flush=True)
        if not passed:
            raise SystemExit(1)


if __name__ == "__main__":
    main()
