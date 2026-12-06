#!/usr/bin/env python3
"""FP-059 fresh maintenance backup and isolated restore; never deploy or migrate."""
import fcntl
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
spec = importlib.util.spec_from_file_location(
    "candidate", ROOT / "scripts/fp059-candidate-runtime.py")
candidate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(candidate)
post, run, require, save, r, old = (candidate.post, candidate.run, candidate.require,
                                    candidate.save, candidate.r, candidate.old)
b, cutover = post.b, post.cutover
PRIOR = ROOT / "tmp/fp059-pacing-integration-candidate-gamrd44q"
MANIFEST = "c2b8d83edabd04e8dd35197928db242df3288b38e3775bc683659133ae9815fe"
COMMIT = "99c39d515e11b41c225bc8236778bccda57b8353"
FAILED_BACKUP = ROOT / "backups/fp059-maintenance-mywolxh4"
FAILED_MANIFEST = "fa9477301a71e66b105ae7c87b41a4a557fc5c1354ac542c8a66e83eb77f6d09"
LABEL = "framepilot.fp059.backup"
DATABASES = {"framepilot": "active", "fp061_previous": "retained"}
GATES = ("candidateSpeechTiming", "privateDatabaseSeed", "candidateStudioStartup",
         "browserSubmit", "durableSelection", "candidateWorkerPublication", "browserVerify",
         "isolatedNetwork", "fixtureCleanup", "productionUnchanged", "sourceUnchanged")


def normalized(snapshot):
    value = json.loads(json.dumps(snapshot))
    for service in ("studio", "worker"):
        value[service].pop("started")
    return value


def exclusive_database(cid, database):
    # The legacy helper conflates login role with database name.
    require(database in DATABASES, "Unexpected maintenance database")
    require(cutover.db_sql(cid, database,
            "SELECT current_database() || '|' || current_user") == database + "|framepilot",
            "Database connection identity differs")
    require(cutover.db_sql(cid, database,
            "SELECT count(*) FROM jobs WHERE status IN ('queued','running')") == "0",
            "Active jobs; maintenance window refused")
    require(cutover.db_sql(cid, database,
            "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() "
            "AND backend_type='client backend' AND pid<>pg_backend_pid()") == "0",
            "Other database clients present; close all writers")


def preflight():
    require(date.today() < date(2027, 1, 5), "Security exception requires review")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected Docker environment")
    require(not any(os.environ.get(k) for k in ("COMPOSE_FILE", "COMPOSE_ENV_FILES",
                                               "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES")),
            "Unexpected Compose environment")
    require(not any((ROOT / n).exists() or (ROOT / n).is_symlink() for n in (
        "compose.override.yaml", "compose.override.yml",
        "docker-compose.override.yaml", "docker-compose.override.yml")), "Unexpected Compose override")
    head = run("git", "rev-parse", "HEAD")
    require(head == run("git", "rev-parse", "origin/main")
            and run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain"), "Expected synchronized clean main")
    require(not run("git", "diff", "--name-only", candidate.BASE, head, "--",
                    "apps", "packages", "examples", "Dockerfile", ".dockerignore", "compose.yaml",
                    "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc"),
            "Candidate runtime source changed")
    protected = candidate.verify_candidates()
    require(len(b.verify_manifest(PRIOR, MANIFEST)) == 28, "Runtime evidence inventory differs")
    outcome = r.read(PRIOR / "outcome.json")
    require(outcome["commit"] == COMMIT and outcome["passed"] is True
            and outcome["failure"] is None and not outcome["cleanupErrors"]
            and outcome["candidateImages"] == candidate.IMAGES
            and all(outcome["checks"].get(k) is True for k in GATES)
            and outcome["realHostedRequests"] == outcome["realLocalModelRequests"] == 0
            and all(outcome[k] is False for k in ("productionDeploymentPerformed",
                "productionMigrationPerformed", "productionPacingPolicyActivated")),
            "Runtime acceptance differs")
    observed, deployed = post.accepted_evidence()
    before = post.production_fingerprint(observed, deployed)
    qualified = r.read(PRIOR / "production-before.json")
    require(qualified == r.read(PRIOR / "production-after.json"), "Runtime evidence differs")
    require(b.verify_manifest(FAILED_BACKUP, FAILED_MANIFEST) == {
        "authorization.json", "outcome.json", "production-before.json", "production-after.json"},
        "Failed backup evidence inventory differs")
    failed = r.read(FAILED_BACKUP / "outcome.json")
    require(failed["commit"] == "de81a1664fd1e26ddccb587bcd53dcdfc7132815"
            and failed["passed"] is False and not failed["cleanupErrors"]
            and 'role "fp061_previous" does not exist' in failed["failure"]
            and failed["checks"].get("productionDataAndImagesPreserved") is True
            and failed["checks"].get("fixtureCleanup") is True
            and failed["candidateImages"] == candidate.IMAGES
            and not failed["productionDeploymentPerformed"]
            and not failed["productionMigrationPerformed"], "Failed backup evidence differs")
    failed_before = r.read(FAILED_BACKUP / "production-before.json")
    failed_after = r.read(FAILED_BACKUP / "production-after.json")
    require(failed_before == qualified and normalized(failed_after) == normalized(qualified)
            and before == failed_after, "Production changed beyond recorded maintenance restart")
    print("Prior failed backup and exact post-maintenance baseline: VERIFIED", flush=True)
    post.binding.build.fixture_clear()
    post.binding.build.resources(20)
    for label in (LABEL, candidate.LABEL):
        require(not run("docker", "ps", "-aq", "--filter", "label=" + label)
                and not run("docker", "network", "ls", "-q", "--filter", "label=" + label),
                "Existing fixture")
    require(not (ROOT / "data/.native-illustration.lock").exists()
            and not (ROOT / "data/.native-illustration.lock").is_symlink(), "Native writer lock present")
    return head, before, observed, deployed, protected


def main():
    require(sys.argv[1:] == ["--backup-and-verify"], "Explicit maintenance backup required")
    head, before, observed, deployed, protected = preflight()
    db = before["db"]["id"]
    root = ROOT / "backups"
    require(root.is_dir() and not root.is_symlink() and root.resolve() == root, "Unsafe backup root")
    out = Path(tempfile.mkdtemp(prefix="fp059-maintenance-", dir=root))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    save(out / "retry-binding.json", {"failedBackupManifest": FAILED_MANIFEST,
         "runtimeManifest": MANIFEST, "exactPostMaintenanceBaseline": True})
    save(out / "authorization.json", {"approvedDate": "2026-12-06",
         "candidateImages": candidate.IMAGES, "runtimeManifest": MANIFEST,
         "scope": "controlled local image-only cutover after verified backup and rollback safeguards",
         "paidInferenceAuthorized": False, "publicDeploymentAuthorized": False,
         "securityReviewBy": "2027-01-05"})
    stopped = []
    private = None
    restored = out / "restored-media"
    nonce = secrets.token_hex(8)
    name = "fp059-backup-" + nonce
    failure = None
    errors = []
    checks = {}
    after = None

    def unchanged():
        require(old.info(db)["State"]["StartedAt"] == before["db"]["started"]
                and old.service_id("db") == db, "Production DB identity changed")
        for database, key in DATABASES.items():
            exclusive_database(db, database)
            require(cutover.data(db, database) == before[key], "Production database changed")
        require(r.media_inventory(ROOT / "data") == before["media"]
                and r.digest(ROOT / ".env") == before["configuration"]
                and {p: r.digest(ROOT / p) for p in r.MODELS} == before["models"],
                "Production files changed")

    def resume():
        for service in ("studio", "worker"):
            if service in stopped:
                cid = before[service]["id"]
                obj = old.verify_service(cid, service, before[service]["image"])
                if not obj["State"]["Running"]:
                    run("docker", "start", cid)
                stopped.remove(service)
        old.wait_ready(before["studio"]["id"], before["worker"]["id"])

    def owned():
        obj = old.info(private)
        require(obj["Id"] == private and obj["Image"] == before["db"]["image"]
                and private != db and obj["Name"] == "/" + name
                and obj["Config"]["Labels"].get(LABEL) == nonce
                and not obj["HostConfig"]["Privileged"]
                and obj["HostConfig"]["NetworkMode"] == "none"
                and not obj["HostConfig"]["PortBindings"], "Unsafe restore fixture")
        mounts = obj["Mounts"]
        require(len(mounts) == 1 and mounts[0]["Type"] == "volume"
                and mounts[0]["Destination"] == "/var/lib/postgresql/data"
                and re.fullmatch(r"[a-f0-9]{64}", mounts[0]["Name"])
                and mounts[0]["Name"] != old.info(db)["Mounts"][0]["Name"]
                and run("docker", "ps", "-aq", "--no-trunc", "--filter",
                        "volume=" + mounts[0]["Name"]) == private, "Unsafe restore volume")
        return obj

    try:
        # Keep all application writers stopped during database and media capture.
        require(post.production_fingerprint(observed, deployed) == before, "Baseline changed")
        for service in ("studio", "worker"):
            cid = before[service]["id"]
            old.verify_service(cid, service, before[service]["image"])
            stopped.append(service)
            run("docker", "stop", "--time", "45", cid, timeout=70)
            require(not old.info(cid)["State"]["Running"], "Application did not stop")
        unchanged()
        for database, key in DATABASES.items():
            archive = out / (key + ".dump")
            b.transfer(["docker", "exec", db, "pg_dump", "--format=custom", "--no-password",
                        "-U", "framepilot", "-d", database], archive, True)
            listing = b.transfer(["docker", "exec", "-i", db, "pg_restore", "--list"], archive, False)
            require(archive.stat().st_size > 0 and b"TABLE DATA" in listing, "Invalid database archive")
            (out / (key + "-archive-list.txt")).write_bytes(listing)
        r.create_archive(ROOT / "data", out / "media.tar.gz", before["media"])
        unchanged()
        save(out / "backup-fingerprints.json", {p: r.digest(out / p)
             for p in ("active.dump", "retained.dump", "media.tar.gz")})
        checks["freshConsistentBackup"] = True
        resume()
        after = post.production_fingerprint(observed, deployed)
        require(normalized(after) == normalized(before), "Production changed beyond application restart")
        save(out / "production-after-resume.json", after)
        checks["originalServicesResumed"] = True
        print("PASS: Fresh backup captured; original applications resumed.", flush=True)

        post.binding.build.resources(18)
        r.extract_verified(out / "media.tar.gz", restored, before["media"])
        require(r.media_inventory(restored) == before["media"], "Restored media differs")
        checks["mediaRestoreVerified"] = True
        password = secrets.token_hex(24)
        proc = subprocess.run(["docker", "create", "--pull=never", "--name", name,
            "--label", LABEL + "=" + nonce, "--network", "none", "--memory", "512m",
            "--env", "POSTGRES_USER", "--env", "POSTGRES_DB", "--env", "POSTGRES_PASSWORD",
            before["db"]["image"]], env=dict(os.environ, POSTGRES_USER="framepilot",
                POSTGRES_DB="framepilot", POSTGRES_PASSWORD=password),
            stdin=subprocess.DEVNULL, capture_output=True, timeout=60)
        require(proc.returncode == 0, "Private restore creation failed")
        private = proc.stdout.decode().strip()
        require(re.fullmatch(r"[a-f0-9]{64}", private), "Invalid fixture ID")
        owned()
        run("docker", "start", private)
        deadline = time.monotonic() + 90
        while True:
            proc = subprocess.run(["docker", "exec", private, "pg_isready", "-h", "127.0.0.1",
                                   "-U", "framepilot", "-d", "framepilot"],
                                   stdin=subprocess.DEVNULL, capture_output=True, timeout=10)
            if proc.returncode == 0:
                break
            require(time.monotonic() < deadline, "Restore DB startup timeout")
            time.sleep(1)
        owned()
        cutover.db_sql(private, "postgres", 'CREATE DATABASE "fp061_previous" TEMPLATE template0 OWNER "framepilot"')
        for database, key in DATABASES.items():
            require(cutover.db_sql(private, database,
                    "SELECT count(*) FROM pg_tables WHERE schemaname='public'") == "0",
                    "Restore DB not empty")
            b.transfer(["docker", "exec", "-i", private, "pg_restore", "--single-transaction",
                        "--exit-on-error", "--no-owner", "--no-acl", "-U", "framepilot",
                        "-d", database], out / (key + ".dump"), False)
            actual = cutover.data(private, database)
            require(actual == before[key], "Restored database fingerprint differs: " + key)
            save(out / (key + "-restore.json"), actual)
            checks[key + "DatabaseRestoreVerified"] = True
        print("PASS: Both database archives restored and matched; media restore matched.", flush=True)
    except BaseException as error:
        failure = str(error) if isinstance(error, RuntimeError) else type(error).__name__
        print("Backup qualification failed:", failure, flush=True)
    finally:
        if stopped:
            try:
                resume()
            except BaseException as error:
                errors.append("Resume applications: " + type(error).__name__)
        if private:
            try:
                owned()
                run("docker", "rm", "-fv", private, timeout=90)
            except BaseException as error:
                errors.append("Restore fixture cleanup: " + type(error).__name__)
        if restored.exists():
            try:
                require(restored.resolve().parent == out.resolve() and not restored.is_symlink(),
                        "Unsafe restored media path")
                shutil.rmtree(restored)
            except BaseException as error:
                errors.append("Media cleanup: " + type(error).__name__)
        try:
            final = post.production_fingerprint(observed, deployed)
            save(out / "production-after.json", final)
            require(normalized(final) == normalized(before) and (after is None or final == after),
                    "Production changed unexpectedly")
            require(candidate.verify_candidates() == protected, "Protected images changed")
            require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL),
                    "Restore fixture remains")
            require(run("git", "rev-parse", "HEAD") == head and not run("git", "status", "--porcelain"),
                    "Repository changed")
            checks["productionDataAndImagesPreserved"] = True
            checks["fixtureCleanup"] = True
        except BaseException as error:
            errors.append("Final verification: " + type(error).__name__)
        required = ("freshConsistentBackup", "originalServicesResumed", "mediaRestoreVerified",
                    "activeDatabaseRestoreVerified", "retainedDatabaseRestoreVerified",
                    "productionDataAndImagesPreserved", "fixtureCleanup")
        passed = failure is None and not errors and all(checks.get(k) is True for k in required)
        save(out / "outcome.json", {"task": "FP-059", "slice": "maintenance-backup",
             "commit": head, "passed": passed, "failure": failure, "cleanupErrors": errors,
             "checks": checks, "candidateImages": candidate.IMAGES,
             "rollbackImages": {s: before[s]["image"] for s in candidate.IMAGES},
             "productionDeploymentPerformed": False, "productionMigrationPerformed": False,
             "realHostedRequests": 0, "realLocalModelRequests": 0})
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.iterdir()):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(r.digest(path) + "  " + path.name + "\n")
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", r.digest(out / "SHA256SUMS"), flush=True)
    require(passed, "Backup verification incomplete; no cutover")


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
