#!/usr/bin/env python3
"""Approved private FP-060 migration and coordinated activation; no inference."""
import fcntl
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import time
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("pre", ROOT / "scripts/fp060-auto-predeploy.py")
p = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
r, run, require, save, digest = p.r, p.run, p.require, p.save, p.digest
ORIGINAL_BACKUP = ROOT / "backups/fp060-auto-predeploy-f1y_4sfh"
SECURITY = ROOT / "tmp/fp060-auto-migration-rehearsal-kXZ9sP2Y/residual-security.json"
SERVICES = ("studio", "worker")
ORIGIN = "http://127.0.0.1:3000"
FLAG = "--apply-approved-private-local-fp060"
# Deliberate local-only activation; keep the original .env and earlier overlays.
LOCAL = {
    "FRAMEPILOT_ENABLE_HOSTED_GENERATION": "0",
    "FRAMEPILOT_ENABLE_HOSTED_RECOVERY": "0",
    "FRAMEPILOT_ALLOW_REMOTE_OLLAMA": "0",
    "AI_GATEWAY_API_KEY": "",
}


def read(path):
    return json.loads(path.read_text())


def env(obj):
    entries = obj["Config"]["Env"]
    result = dict(x.split("=", 1) for x in entries)
    require(len(entries) == len(result), "Duplicate runtime environment")
    return result


def compose(command, *args, timeout=180, environment=None):
    # Compose diagnostics can contain interpolated credentials; never echo them.
    proc = subprocess.run([*command, *args], cwd=ROOT, stdin=subprocess.DEVNULL,
                          capture_output=True, timeout=timeout, env=environment)
    require(proc.returncode == 0, "Compose operation failed: " + args[0])
    return proc.stdout.decode().strip()


def health():
    with r.request(ORIGIN, "/api/health") as response:
        payload = json.load(response)
    checks = {x["id"]: x["status"] for x in payload["checks"]}
    require(len(checks) == len(payload["checks"]) and len(checks) >= 10
            and all(value == "ok" or (key == "storage" and value == "warning")
                    for key, value in checks.items())
            and checks.get("storage") in ("ok", "warning")
            and payload["status"] in ("healthy", "ok", "degraded")
            and payload["limits"]["inferenceConcurrency"] == 1
            and payload["limits"]["renderConcurrency"] == 1,
            "Unexpected health diagnostics")
    return payload


def main():
    require(len(sys.argv) == 4 and sys.argv[1:3] == [FLAG, "--backup"],
            "Explicit activation authorization and refreshed backup path required")
    supplied = Path(sys.argv[3])
    BACKUP = supplied.resolve()
    require(BACKUP.parent == ROOT / "backups" and BACKUP.name.startswith("fp060-auto-predeploy-")
            and BACKUP != ORIGINAL_BACKUP and not supplied.is_symlink(),
            "Use a newly qualified private backup, not the original stale snapshot")
    require(date.today() < date(2027, 1, 5), "Security review required before activation")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not any(os.environ.get(k) for k in (
                "DOCKER_HOST", "DOCKER_CONTEXT", "COMPOSE_FILE", "COMPOSE_ENV_FILES",
                "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES", "BUILDX_BUILDER")),
            "Expected unmodified local Docker context")
    require(run("git", "branch", "--show-current") == p.BRANCH
            and not run("git", "status", "--porcelain")
            and run("git", "rev-parse", "HEAD") == run("git", "rev-parse", "origin/" + p.BRANCH),
            "Expected clean synchronized feature branch")
    require(not run("git", "diff", "--name-only", p.SOURCE, "HEAD", "--",
                    "apps", "packages", "examples", "e2e", "Dockerfile", ".dockerignore",
                    ".npmrc", "compose.yaml", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml"),
            "Qualified source changed")
    r.build.resources(25)
    require(BACKUP.resolve() == BACKUP and BACKUP.stat().st_mode & 0o077 == 0,
            "Expected private backup directory")
    report = read(BACKUP / "predeploy-report.json")
    require(report["passed"] and not report["cleanupErrors"]
            and report["qualifiedSource"] == p.SOURCE and report["candidateImages"] == p.CANDIDATES
            and report["compiledStudioReadbackPassed"] and report["idleWorkerStartupPassed"]
            and report["backupRestorePassed"] and report["mediaBackupPassed"]
            and report["productionUnchangedVerified"] and report["historicalTables"] == 23
            and report["mediaFilesVerified"] >= 1211 and report["sequencesVerified"] == 1
            and report["backupRefreshed"] and report["reviewedDeltaVerified"]
            and report["priorBackup"] == str(ORIGINAL_BACKUP)
            and report["verifiedExportFiles"] == report["verifiedExportRanges"] == 120
            and report["migrationsApplied"] == list(range(18,24))
            and not report["productionDeploymentPerformed"], "Predeployment evidence differs")
    sec = read(SECURITY)
    for service in SERVICES:
        candidate = sec[service]["candidate"]
        require(candidate["severityCounts"].get("CRITICAL", 0) == 0
                and candidate["severityCounts"]["HIGH"] == 7
                and sec[service]["fixable"]["totalRecords"] == 0,
                "Unexpected retained security evidence")
    require(sec["studio"]["candidate"]["highCriticalFindings"] ==
            sec["worker"]["candidate"]["highCriticalFindings"], "Residual risk sets differ")
    archives = read(BACKUP / "backup-fingerprints.json")
    require(set(archives) == {"database.dump", "media.tar.gz"}
            and archives == report["backupFingerprints"], "Backup identity differs")
    for name, sha in archives.items():
        path = BACKUP / name
        require(path.is_file() and not path.is_symlink() and digest(path) == sha,
                "Backup archive changed: " + name)
    baseline = p.snapshot()
    require(baseline == read(BACKUP / "production-before.json")
            == read(BACKUP / "production-after.json"), "Production baseline changed")
    db = baseline["db"]["id"]
    db_old = p.inspect(db)
    require(db_old["State"]["Health"]["Status"] == "healthy"
            and len(db_old["Mounts"]) == 1
            and db_old["Mounts"][0]["Type"] == "volume"
            and db_old["Mounts"][0]["Name"] == "framepilot_postgres_data"
            and db_old["Mounts"][0]["Destination"] == "/var/lib/postgresql/data",
            "Unexpected production database volume")
    old = {s: p.inspect(baseline[s]["id"]) for s in SERVICES}
    originals = {s: env(old[s]) for s in SERVICES}
    tags = {s: (p.BUILD / (s + "-tag.txt")).read_text().strip() for s in SERVICES}
    rollback = {s: "framepilot-" + s + ":fp060-auto-rollback-" + p.PARENTS[s][7:19]
                for s in SERVICES}
    network_names = set(db_old["NetworkSettings"]["Networks"])
    require(len(network_names) == 1, "Unexpected database network")
    network = next(iter(network_names))
    net = json.loads(run("docker", "network", "inspect", network))[0]
    require(net["Labels"].get("com.docker.compose.project") == "framepilot"
            and set(net["Containers"]) == {v["id"] for v in baseline.values()}
            and "db" in db_old["NetworkSettings"]["Networks"][network]["Aliases"],
            "Unexpected production network membership")
    for s in SERVICES:
        obj = old[s]
        labels = obj["Config"]["Labels"]
        require(labels.get("com.docker.compose.project") == "framepilot"
                and labels.get("com.docker.compose.service") == s
                and set(obj["NetworkSettings"]["Networks"]) == network_names
                and obj["Config"]["User"] == "node" and obj["HostConfig"]["Init"]
                and not obj["HostConfig"]["Privileged"], "Unsafe application runtime")
        require((obj["HostConfig"]["PortBindings"] or {}) ==
                ({"3000/tcp": [{"HostIp": "127.0.0.1", "HostPort": "3000"}]} if s == "studio" else {}),
                "Unexpected application port bindings")
        e = originals[s]
        require(e["OLLAMA_BASE_URL"] == "http://host.docker.internal:11434"
                and e["OLLAMA_MODEL"] == "gemma4:12b"
                and e["FRAMEPILOT_ALLOW_HOST_OLLAMA"] == "1"
                and e.get("FRAMEPILOT_ALLOW_REMOTE_OLLAMA", "0") == "0"
                and e["FRAMEPILOT_DATA_DIR"] == "/app/data"
                and e["FRAMEPILOT_INFERENCE_CONCURRENCY"] == e["FRAMEPILOT_RENDER_CONCURRENCY"] == "1",
                "Unexpected local runtime configuration")
        image = json.loads(run("docker", "image", "inspect", tags[s]))[0]
        require(image["Id"] == p.CANDIDATES[s] and image["Architecture"] == "arm64"
                and image["Config"]["User"] == "node"
                and image["Config"]["Labels"]["org.opencontainers.image.revision"] == p.SOURCE,
                "Candidate image changed")
        require(json.loads(run("docker", "image", "inspect", p.PARENTS[s]))[0]["Id"] == p.PARENTS[s],
                "Rollback image unavailable")
    url = originals["worker"]["DATABASE_URL"]
    endpoint = urlsplit(url)
    require(url == originals["studio"]["DATABASE_URL"] and endpoint.scheme == "postgresql"
            and endpoint.hostname == "db" and endpoint.port == 5432
            and endpoint.username == "framepilot" and endpoint.password
            and endpoint.path == "/framepilot" and not endpoint.query and not endpoint.fragment,
            "Unexpected database endpoint")

    tables = read(BACKUP / "database-inventory.json")
    sequences = read(BACKUP / "sequence-inventory.json")
    files = read(BACKUP / "media-inventory.json")
    ledger = read(BACKUP / "migration-ledger.json")
    migrated_ledger = read(BACKUP / "migrated-ledger.json")
    models = read(BACKUP / "model-fingerprints.json")
    env_hash = read(BACKUP / "environment-fingerprint.json")["sha256"]
    config_files = read(BACKUP / "compose-inventory.json")
    require([entry["version"] for entry in ledger] == list(range(1,18))
            and [entry["version"] for entry in migrated_ledger] == list(range(1,24))
            and migrated_ledger[:17] == ledger, "Unexpected migration evidence")
    media = ROOT / "data"
    require(r.media_inventory(BACKUP / "restored-media") == files
            and report["mediaFilesVerified"] == sum(not item.get("directory") for item in files.values()),
            "Restored media changed")
    prior_tables = read(ORIGINAL_BACKUP / "database-inventory.json")
    require(tables == dict(prior_tables, **p.REVIEWED_DELTA)
            and read(BACKUP / "refresh-delta.json")["reviewedTables"] == p.REVIEWED_DELTA,
            "Refreshed database does not match reviewed delta")
    require(digest(BACKUP / "private-config/.env") == env_hash, "Backup configuration changed")
    for item in config_files:
        require(digest(Path(item["source"])) == item["sha256"]
                == digest(BACKUP / "private-config" / item["backup"]),
                "Compose configuration changed")
    paths = [item["source"] for item in config_files]
    for s in SERVICES:
        require(old[s]["Config"]["Labels"]["com.docker.compose.project.config_files"].split(",") == paths,
                "Deployed Compose file list changed")
    base = ["docker", "compose", "--project-name", "framepilot", "--project-directory", str(ROOT),
            "--env-file", str(ROOT / ".env"), "--profile", "app", "--profile", "worker"]
    for path in paths:
        base += ["-f", path]

    def verify_data(migrated=False):
        current = p.inspect(db)
        require(current["Id"] == db and current["Image"] == db_old["Image"]
                and current["State"]["StartedAt"] == db_old["State"]["StartedAt"]
                and current["State"]["Health"]["Status"] == "healthy"
                and current["Mounts"] == db_old["Mounts"], "Original database identity changed")
        r.idle(db, "framepilot")
        actual = r.database_inventory(db, "framepilot")
        actual_ledger = r.ledger(db, "framepilot")
        if migrated:
            require(set(actual) - set(tables) == {"modular_generation_records", "modular_recovery_claims",
                        "channel_scene_artifacts", "channel_storyboards", "channel_narration_bindings"}
                    and all(actual[k]["rows"] == 0 for k in set(actual) - set(tables))
                    and all(actual[k] == v for k,v in tables.items() if k != "framepilot_migrations")
                    and [{k:v for k,v in entry.items() if k != "applied_at"} for entry in actual_ledger]
                    == [{k:v for k,v in entry.items() if k != "applied_at"} for entry in migrated_ledger]
                    and actual_ledger[:17] == ledger, "Migrated database differs from rehearsal")
        else:
            require(actual == tables and actual_ledger == ledger, "Database changed since backup")
        require(r.sequence_inventory(db, "framepilot") == sequences
                and r.media_inventory(media) == files
                and {name: digest(ROOT / name) for name in models} == models
                and digest(ROOT / ".env") == env_hash
                and not (media / ".native-illustration.lock").exists()
                and r.sql(db, "framepilot", "SELECT count(*) FROM native_workload_reservation") == "0",
                "Data, model or configuration changed")
        return actual_ledger

    verify_data()
    ids = r.inventory_ids(db, "framepilot")
    history = read(BACKUP / "historical-before.json")
    require(r.historical(ORIGIN, ids, media) == history, "Historical API changed since backup")
    health_before = health()
    # Read effective Compose settings in memory. No secrets in evidence files.
    # Historical hosted overlay requires interpolation even though the final
    # overlay disables it. Resolve only in this subprocess; do not persist or
    # expose the credential. The new containers receive an empty key.
    compose_env = dict(os.environ)
    if originals["worker"].get("AI_GATEWAY_API_KEY"):
        compose_env["AI_GATEWAY_API_KEY"] = originals["worker"]["AI_GATEWAY_API_KEY"]
    config = json.loads(compose(base, "config", "--format", "json",
                                environment=compose_env))["services"]
    require(set(config) == {"db", *SERVICES}, "Unexpected Compose services")
    for s in SERVICES:
        require(all(originals[s].get(k) == str(v) for k,v in config[s]["environment"].items()),
                "Original Compose environment mismatch")
    del config

    out = Path(tempfile.mkdtemp(prefix="fp060-auto-activation-", dir=ROOT / "tmp"))
    print("Activation evidence:", out, flush=True)
    save(out / "production-before.json", baseline)
    save(out / "health-before.json", health_before)
    save(out / "authorization.json", {
        "qualifiedSource": p.SOURCE, "candidateImages": p.CANDIDATES,
        "privateLocalOnly": True, "securityRiskAccepted": True,
        "reviewBy": "2027-01-05", "authorizedMigrations": list(range(18,24)),
        "paidInferenceAuthorized": False, "publicDistributionAuthorized": False,
        "backup": str(BACKUP), "backupFingerprints": archives, "rollbackTags": rollback,
    })
    # Keep the exact deployment overlay with the private backup. No changes
    # to original Compose files, .env, or existing image aliases.
    overlay = BACKUP / "fp060-local-activation.compose.json"
    require(not overlay.exists() and not overlay.is_symlink(),
            "Activation overlay already exists; inspect prior attempt")
    overlay_data = {"services": {s: {"image": tags[s], "environment": LOCAL}
                                  for s in SERVICES}}
    with overlay.open("x") as stream:
        json.dump(overlay_data, stream, indent=2)
        stream.write("\n")
    command = base + ["-f", str(overlay)]
    cfg = json.loads(compose(command, "config", "--format", "json",
                             environment=compose_env))["services"]
    for s in SERVICES:
        want = dict(originals[s], **LOCAL)
        require(cfg[s]["image"] == tags[s]
                and all(want.get(k) == str(v) for k,v in cfg[s]["environment"].items())
                and all(cfg[s]["environment"].get(k) == v for k,v in LOCAL.items()),
                "Local-only Compose overlay differs")
    del cfg
    save(out / "compose-binding.json", {"files": paths + [str(overlay)],
                                       "overlaySha256": digest(overlay), "candidateTags": tags})
    phase = "pre-mutation"
    maintenance = False
    failure = None
    cleanup_errors = []
    result = {}

    def checkpoint(name):
        nonlocal phase
        phase = name
        save(out / "phase.next", {"phase": name})
        (out / "phase.next").replace(out / "phase.json")
        print("Phase:", name, flush=True)

    def stop_app(s):
        obj = p.inspect("framepilot-" + s + "-1")
        require(obj["Image"] in (p.PARENTS[s], p.CANDIDATES[s])
                and obj["Config"]["Labels"].get("com.docker.compose.project") == "framepilot"
                and obj["Config"]["Labels"].get("com.docker.compose.service") == s,
                "Refusing unexpected application container")
        if obj["State"]["Running"]:
            run("docker", "stop", "--time", "45", obj["Id"], timeout=70)
        require(not p.inspect(obj["Id"])["State"]["Running"], "Application did not stop")

    try:
        # Keep separate immutable-by-convention rollback tags; never overwrite
        # a tag that points at another image.
        for s in SERVICES:
            proc = subprocess.run(["docker", "image", "inspect", rollback[s]],
                                  capture_output=True, timeout=30)
            if proc.returncode == 0:
                require(json.loads(proc.stdout)[0]["Id"] == p.PARENTS[s], "Rollback tag collision")
            else:
                run("docker", "image", "tag", p.PARENTS[s], rollback[s])
            require(json.loads(run("docker", "image", "inspect", rollback[s]))[0]["Id"] == p.PARENTS[s],
                    "Rollback tag verification failed")
        require(p.snapshot() == baseline, "Production changed before cutover")
        maintenance = True
        checkpoint("stopping-original-applications")
        stop_app("studio")
        r.idle(db, "framepilot")
        stop_app("worker")
        r.exclusive(db, "framepilot")
        verify_data()
        checkpoint("migration-18-23")
        migration = ('import assert from "node:assert/strict";'
                     'import {createPool,migrate} from "@framepilot/storage";'
                     'const pool=createPool(process.env.DATABASE_URL);'
                     'try {const db=await pool.query("SELECT current_database() AS name");'
                     'assert.equal(db.rows[0].name,"framepilot");'
                     'assert.deepEqual(await migrate(pool),[18,19,20,21,22,23]);'
                     'assert.deepEqual(await migrate(pool),[]);console.log("Migrations verified");}'
                     'finally {await pool.end();}')
        proc = subprocess.run(["docker", "run", "--rm", "--pull=never", "--network", network,
                               "--memory", "1g", "--env", "DATABASE_URL", "--workdir", "/app/apps/worker",
                               "--entrypoint", "node", p.CANDIDATES["worker"], "--import", "tsx",
                               "--input-type=module", "-e", migration],
                              env=dict(os.environ, DATABASE_URL=url), capture_output=True,
                              text=True, timeout=120)
        diagnostic = (proc.stdout + proc.stderr).replace(url, "[REDACTED]").replace(
            endpoint.password, "[REDACTED]")
        (out / "migration.log").write_text(diagnostic)
        require(proc.returncode == 0 and proc.stdout.strip() == "Migrations verified",
                "Migration failed; inspect private evidence")
        r.exclusive(db, "framepilot")
        save(out / "production-migrated-ledger.json", verify_data(True))
        checkpoint("activating-qualified-images")
        compose(command, "up", "-d", "--no-deps", "--no-build", "--pull", "never",
                "--force-recreate", "studio", "worker", environment=compose_env)
        deployed = {}
        for s in SERVICES:
            obj = p.inspect("framepilot-" + s + "-1")
            require(obj["Image"] == p.CANDIDATES[s] and obj["Id"] != baseline[s]["id"]
                    and obj["State"]["Running"] and obj["Config"]["User"] == "node"
                    and obj["Config"]["Labels"].get("com.docker.compose.service") == s
                    and obj["Config"]["Labels"].get("com.docker.compose.project") == "framepilot"
                    and set(obj["NetworkSettings"]["Networks"]) == network_names,
                    "Unexpected deployed image or identity")
            require(sorted(obj["Mounts"], key=lambda m: m["Destination"]) ==
                    sorted(old[s]["Mounts"], key=lambda m: m["Destination"]),
                    "Application mounts changed")
            for key in ("Init", "Memory", "ShmSize", "PortBindings", "LogConfig", "SecurityOpt",
                        "Privileged", "ReadonlyRootfs", "CapAdd", "CapDrop", "RestartPolicy", "NetworkMode"):
                require(obj["HostConfig"].get(key) == old[s]["HostConfig"].get(key),
                        "Runtime safeguard changed: " + s + "/" + key)
            actual = env(obj)
            wanted = dict(originals[s], **LOCAL)
            require(all(actual.get(k) == v for k,v in wanted.items()
                        if k.startswith(("FRAMEPILOT_", "OLLAMA_", "FP_NATIVE_"))
                        or k in ("AI_GATEWAY_API_KEY", "DATABASE_URL")),
                    "Application environment changed unexpectedly")
            deployed[s] = {"id": obj["Id"], "image": obj["Image"], "mounts": obj["Mounts"]}
        checkpoint("post-activation-verification")
        r.wait_studio(deployed["studio"]["id"], ORIGIN)
        deadline = time.monotonic() + 120
        while True:
            s, w = (p.inspect(deployed[name]["id"]) for name in SERVICES)
            require(s["State"]["Running"] and w["State"]["Running"], "New application stopped")
            if s["State"].get("Health", {}).get("Status") == "healthy" and \
                    "Workflow worker ready." in run("docker", "logs", deployed["worker"]["id"]):
                break
            require(time.monotonic() < deadline, "Application readiness timed out")
            time.sleep(2)
        save(out / "health-after.json", health())
        after_history = r.historical(ORIGIN, ids, media)
        p.compare_existing(history, after_history)
        p.compare_existing(read(BACKUP / "historical-candidate.json"), after_history)
        save(out / "historical-after.json", after_history)
        for path in ("/api/health", "/api/v1/projects"):
            with r.request(ORIGIN, path, 403, {"Origin": "http://evil.example"}):
                pass
            with r.request(ORIGIN, path, 403, {"Sec-Fetch-Site": "cross-site"}):
                pass
        save(out / "production-migrated-ledger.json", verify_data(True))
        require(all(digest(BACKUP / name) == sha for name,sha in archives.items()),
                "Backup changed during activation")
        save(out / "production-after.json", {"db": baseline["db"], **deployed})
        result = {"deployedImages": p.CANDIDATES, "migrationsApplied": list(range(18,24)),
                  "originalDatabaseAndVolumePreserved": True,
                  "historicalDatabaseAndMediaPreserved": True,
                  "verifiedExportFiles": after_history["verifiedFiles"],
                  "verifiedExportRanges": after_history["verifiedRanges"],
                  "localOnlyRuntimeVerified": True, "rollbackTagsVerified": True,
                  "composeOverlay": str(overlay)}
        checkpoint("accepted")
    except BaseException as error:
        failure = str(error) if isinstance(error, RuntimeError) else type(error).__name__
        # Never restart an older application against an advanced or ambiguous
        # schema; never drop/restore production data automatically.
        if maintenance:
            for s in SERVICES:
                try:
                    stop_app(s)
                except BaseException as cleanup:
                    cleanup_errors.append(s + ": " + type(cleanup).__name__)
        print("Activation stopped:", failure, flush=True)
    finally:
        passed = phase == "accepted" and failure is None and not cleanup_errors
        final = {"passed": passed, "phase": phase, "failure": failure,
                 "cleanupErrors": cleanup_errors, "qualifiedSource": p.SOURCE,
                 "securityRiskAccepted": True, **result,
                 "productionActivationPassed": passed,
                 "productionMutationMayHaveOccurred": maintenance,
                 "automaticRestorePerformed": False, "newInferenceRequests": 0,
                 "realVideoProductionTested": False, "editorialApproval": False}
        save(out / "activation-report.json", final)
        print(json.dumps(final, indent=2), flush=True)
        print("Evidence:", out, flush=True)
        if not passed:
            raise SystemExit(1)


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
