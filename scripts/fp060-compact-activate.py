#!/usr/bin/env python3
"""Explicitly approved FP-060 compact release application-only activation."""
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
spec = importlib.util.spec_from_file_location("pre", ROOT / "scripts/fp060-compact-predeploy.py")
p = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
r, run, require, save, digest = p.r, p.run, p.require, p.save, p.digest
ORIGINAL_BACKUP = p.PRIOR_BACKUP
QUALIFIED_BACKUP = ROOT / "backups/fp060-compact-predeploy-xb0xmkki"
EXPECTED_ARCHIVES = {
    "database.dump": "67cf2d2fbc5804213cb8cca91bdb8363e4d48c590172b7ca7e2a4082ac76782c",
    "media.tar.gz": "689f0e29cd43ec2d73e51fa49072c9a12130b964722bc86e0ec8332c653d76a6",
    "standard-architecture.tar.gz": "cc8e4771a00f60f67ef6ab33b4fd3aa2e70c014d7b99ef08c86dba857a495d70",
}
RESIDUAL = ["CVE-2026-116741", "CVE-2026-117610", "CVE-2026-118370",
            "CVE-2026-137992", "CVE-2026-141595", "CVE-2026-141596", "CVE-2026-148636"]
SARIF_HIGH = "a45d6a8133e0589988d6f3d4f44cfcf4498a0ed7ef2ea790baf0dca31da4b32d"
SARIF_EMPTY = "44448ee6a8d53b6423d67ed2244d9b4b7719a48dca3dfed41193599fecf458ad"
SERVICES = ("studio", "worker")
ORIGIN = "http://127.0.0.1:3000"
FLAG = "--accept-seven-residual-cves-and-activate-private-local"
CATALOG_TARGET = "/app/local-assets/standard-architecture-v1"
CATALOG_MOUNT = {"type": "bind", "source": str(p.CATALOG), "target": CATALOG_TARGET,
                 "read_only": True, "bind": {"create_host_path": False}}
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
    require(BACKUP.parent == ROOT / "backups" and BACKUP == QUALIFIED_BACKUP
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
                    ".gitignore", ".npmrc", "compose.yaml", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml",
                    "tsconfig.json", "tsconfig.e2e.json", "vitest.config.ts", "playwright.config.ts",
                    "scripts/framepilot-stage-architecture.py", "scripts/framepilot-provision-standard-architecture.py"),
            "Qualified source changed")
    r.build.resources(25)
    require(BACKUP.resolve() == BACKUP and BACKUP.stat().st_mode & 0o077 == 0,
            "Expected private backup directory")
    report = read(BACKUP / "predeploy-report.json")
    require(report["passed"] and not report["cleanupErrors"]
            and report["qualifiedSource"] == p.SOURCE and report["candidateImages"] == p.CANDIDATES
            and report["compiledStudioReadbackPassed"] and report["idleWorkerStartupPassed"]
            and report["backupRestorePassed"] and report["mediaBackupPassed"]
            and report["productionUnchangedVerified"] and report["historicalTables"] == 28
            and report["mediaFilesVerified"] == 1248 and report["sequencesVerified"] == 1
            and report["historicalProjects"] == 20 and report["historicalRevisions"] == 36
            and report["catalogBackupRestorePassed"] and report["catalogStagingPassed"]
            and report["catalogAssetsVerified"] == 4489 and report["catalogSha256"] == p.CATALOG_SHA
            and report["historicalExports"] == 15
            and report["backupRefreshed"]
            and report["priorBackup"] == str(ORIGINAL_BACKUP)
            and report["verifiedExportFiles"] == report["verifiedExportRanges"] == 120
            and report["migrationsApplied"] == []
            and report["existingMigrationsVerified"] == list(range(1,24))
            and not report["productionDeploymentPerformed"]
            and not report["productionMigrationPerformed"], "Predeployment evidence differs")
    sec = read(BACKUP / "security-summary.json")
    require(sec == report["security"] and not sec["riskAccepted"]
            and "v1.28.0" in sec["scanner"], "Unexpected security evidence")
    for service in SERVICES:
        candidate = sec["candidates"][service]
        require(candidate["imageId"] == p.CANDIDATES[service], "Security image identity changed")
        for variant, count, ids, sha in (
                ("high-critical", 7, RESIDUAL, SARIF_HIGH),
                ("critical", 0, [], SARIF_EMPTY),
                ("fixable-high-critical", 0, [], SARIF_EMPTY)):
            record = candidate[variant]
            require(record["totalRecords"] == count and record["cveIds"] == ids
                    and record["ruleIds"] == ids and record["sha256"] == sha
                    and digest(BACKUP / (service + "-" + variant + ".sarif")) == sha,
                    "Exact residual security evidence differs: " + service + "/" + variant)
    archives = read(BACKUP / "backup-fingerprints.json")
    require(set(archives) == set(EXPECTED_ARCHIVES)
            and archives == report["backupFingerprints"] == EXPECTED_ARCHIVES, "Backup identity differs")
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
    tags = p.TAGS
    rollback = {s: "framepilot-" + s + ":fp060-compact-rollback-" + p.PARENTS[s][7:19]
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
                and all(e.get(k) == v for k,v in LOCAL.items())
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
    catalog_files = read(BACKUP / "catalog-inventory.json")
    require(r.media_inventory(BACKUP / "restored-standard-architecture") == catalog_files
            and digest(BACKUP / "restored-standard-architecture/manifest.json") == p.CATALOG_SHA
            and r.media_inventory(p.CATALOG) == catalog_files
            and digest(p.CATALOG / "manifest.json") == p.CATALOG_SHA,
            "Private artwork catalog or restored copy changed")
    require(read(BACKUP / "restored-artwork-receipt.json") ==
            read(p.BUILD / "worker-artwork-receipt.json"), "Artwork qualification receipt changed")
    ledger = read(BACKUP / "migration-ledger.json")
    migrated_ledger = read(BACKUP / "migrated-ledger.json")
    models = read(BACKUP / "model-fingerprints.json")
    env_hash = read(BACKUP / "environment-fingerprint.json")["sha256"]
    config_files = read(BACKUP / "compose-inventory.json")
    require([entry["version"] for entry in ledger] == list(range(1,24))
            and migrated_ledger == ledger, "Unexpected existing schema evidence")
    media = ROOT / "data"
    require(r.media_inventory(BACKUP / "restored-media") == files
            and report["mediaFilesVerified"] == sum(not item.get("directory") for item in files.values()),
            "Restored media changed")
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

    def verify_data():
        current = p.inspect(db)
        require(current["Id"] == db and current["Image"] == db_old["Image"]
                and current["State"]["StartedAt"] == db_old["State"]["StartedAt"]
                and current["State"]["Health"]["Status"] == "healthy"
                and current["Mounts"] == db_old["Mounts"], "Original database identity changed")
        r.idle(db, "framepilot")
        actual = r.database_inventory(db, "framepilot")
        actual_ledger = r.ledger(db, "framepilot")
        require(actual == tables and actual_ledger == ledger, "Database changed since backup")
        require(r.sequence_inventory(db, "framepilot") == sequences
                and r.media_inventory(media) == files
                and r.media_inventory(p.CATALOG) == catalog_files
                and digest(p.CATALOG / "manifest.json") == p.CATALOG_SHA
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
    original_volumes = {s: config[s].get("volumes", []) for s in SERVICES}
    require(all(v.get("target") != CATALOG_TARGET for s in SERVICES for v in original_volumes[s]),
            "Unexpected existing catalog mount")
    del config

    out = Path(tempfile.mkdtemp(prefix="fp060-compact-activation-", dir=ROOT / "tmp"))
    print("Activation evidence:", out, flush=True)
    save(out / "production-before.json", baseline)
    save(out / "health-before.json", health_before)
    save(out / "authorization.json", {
        "qualifiedSource": p.SOURCE, "candidateImages": p.CANDIDATES,
        "privateLocalOnly": True, "securityRiskAccepted": True,
        "reviewBy": "2027-01-05", "authorizedMigrations": [],
        "residualHighCves": RESIDUAL, "authorizationMethod": FLAG,
        "paidInferenceAuthorized": False, "publicDistributionAuthorized": False,
        "backup": str(BACKUP), "backupFingerprints": archives, "rollbackTags": rollback,
        "catalogSha256": p.CATALOG_SHA, "catalogReadOnlyMountAuthorized": True,
    })
    # Keep the exact deployment overlay with the private backup. No changes
    # to original Compose files, .env, or existing image aliases.
    overlay = BACKUP / "fp060-compact-activation.compose.json"
    require(not overlay.exists() and not overlay.is_symlink(),
            "Activation overlay already exists; inspect prior attempt")
    overlay_data = {"services": {s: {"image": tags[s], "environment": LOCAL}
                                  for s in SERVICES}}
    overlay_data["services"]["worker"]["volumes"] = [CATALOG_MOUNT]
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
        volumes = cfg[s].get("volumes", [])
        catalog_mounts = [v for v in volumes if v.get("target") == CATALOG_TARGET]
        require([v for v in volumes if v.get("target") != CATALOG_TARGET] == original_volumes[s],
                "Unexpected changes to existing Compose volume configuration")
        require(len(catalog_mounts) == (1 if s == "worker" else 0),
                "Unexpected Compose artwork mounts")
        if s == "worker":
            mount = catalog_mounts[0]
            require(mount.get("type") == "bind" and mount.get("source") == str(p.CATALOG)
                    and mount.get("read_only") is True
                    and mount.get("bind", {}).get("create_host_path", False) is False,
                    "Expected exact read-only artwork catalog mount")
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
        checkpoint("existing-schema-verified-no-migration")
        save(out / "production-existing-ledger.json", verify_data())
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
            catalog_mounts = [m for m in obj["Mounts"] if m["Destination"] == CATALOG_TARGET]
            existing_mounts = [m for m in obj["Mounts"] if m["Destination"] != CATALOG_TARGET]
            require(sorted(existing_mounts, key=lambda m: m["Destination"]) ==
                    sorted(old[s]["Mounts"], key=lambda m: m["Destination"]),
                    "Existing application mounts changed")
            require(len(catalog_mounts) == (1 if s == "worker" else 0), "Unexpected catalog mounts")
            if s == "worker":
                mount = catalog_mounts[0]
                require(mount["Type"] == "bind" and Path(mount["Source"]).resolve() == p.CATALOG
                        and not mount["RW"], "Artwork catalog mount changed or writable")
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
        receipt = json.loads(run("docker", "exec", deployed["worker"]["id"], "/bin/sh", "-ec",
            'd=$(mktemp -d); trap "rm -rf -- \\"$d\\"" EXIT; python3 -B /app/scripts/framepilot-stage-architecture.py "$d" "$1"',
            "fp060-artwork", '["generic:application","generic:server"]', timeout=180))
        require(receipt == read(BACKUP / "restored-artwork-receipt.json"),
                "Active Worker artwork staging differs from qualified receipt")
        save(out / "active-artwork-receipt.json", receipt)
        print("PASS: Active Worker read-only artwork catalog stages verified assets", flush=True)
        after_history = r.historical(ORIGIN, ids, media)
        p.compare_existing(history, after_history)
        p.compare_existing(read(BACKUP / "historical-candidate.json"), after_history)
        save(out / "historical-after.json", after_history)
        for path in ("/api/health", "/api/v1/projects"):
            with r.request(ORIGIN, path, 403, {"Origin": "http://evil.example"}):
                pass
            with r.request(ORIGIN, path, 403, {"Sec-Fetch-Site": "cross-site"}):
                pass
        save(out / "production-existing-ledger.json", verify_data())
        require(all(digest(BACKUP / name) == sha for name,sha in archives.items()),
                "Backup changed during activation")
        save(out / "production-after.json", {"db": baseline["db"], **deployed})
        result = {"deployedImages": p.CANDIDATES, "migrationsApplied": [],
                  "existingMigrationsVerified": list(range(1,24)),
                  "originalDatabaseAndVolumePreserved": True,
                  "historicalDatabaseAndMediaPreserved": True,
                  "verifiedExportFiles": after_history["verifiedFiles"],
                  "verifiedExportRanges": after_history["verifiedRanges"],
                  "localOnlyRuntimeVerified": True, "rollbackTagsVerified": True,
                  "catalogReadOnlyMountVerified": True, "catalogStagingPassed": True,
                  "catalogSha256": p.CATALOG_SHA, "catalogAssetsVerified": 4489,
                  "composeOverlay": str(overlay)}
        checkpoint("accepted")
    except BaseException as error:
        failure = str(error) if isinstance(error, RuntimeError) else type(error).__name__
        # Stop on ambiguous runtime/data state. Never restore production
        # automatically; the unchanged-schema parent images remain available.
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
