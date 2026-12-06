#!/usr/bin/env python3
"""Approved FP-059 image-only local cutover; no database or pacing migration."""
import fcntl
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "backup", ROOT / "scripts/fp059-maintenance-backup.py")
backup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backup)
candidate, post, b, r, old = backup.candidate, backup.post, backup.b, backup.r, backup.old
run, require, save, cutover = backup.run, backup.require, backup.save, backup.cutover
BACKUP = ROOT / "backups/fp059-maintenance-edfa1az7"
MANIFEST = "98d7ab47787e5a011c0c19c0f9060c5906dd33367ceccc1d256f3e05a511d5c6"
BACKUP_COMMIT = "101cc79f8d5d9ede95b311ad926860c636329350"
SERVICES = ("studio", "worker")
ORIGIN = "http://127.0.0.1:3000"
COMPOSE = ["docker", "compose", "--project-name", "framepilot", "--profile", "app",
           "--profile", "worker", "-f", str(ROOT / "compose.yaml")]
ENV = dict(os.environ, FRAMEPILOT_ENABLE_HOSTED_GENERATION="0", AI_GATEWAY_API_KEY="",
           FRAMEPILOT_ALLOW_REMOTE_OLLAMA="0", FRAMEPILOT_ENABLE_CALIBRATED_PACING="0")


def compose(*args):
    proc = subprocess.run([*COMPOSE, *args], cwd=ROOT, env=ENV,
                          stdin=subprocess.DEVNULL, capture_output=True, timeout=180)
    require(proc.returncode == 0, "Compose operation failed: " + args[0])
    return proc.stdout.decode().strip()


def disabled(env):
    return (env.get("FRAMEPILOT_ENABLE_HOSTED_GENERATION", "0") == "0"
            and not env.get("AI_GATEWAY_API_KEY")
            and env.get("FRAMEPILOT_ALLOW_REMOTE_OLLAMA", "0") == "0"
            and env.get("FRAMEPILOT_ENABLE_CALIBRATED_PACING", "0") == "0")


def main():
    require(sys.argv[1:] == ["--apply-approved-local-cutover"], "Explicit authorized cutover required")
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
            "Candidate application source changed")
    protected = candidate.verify_candidates()
    require(len(b.verify_manifest(backup.PRIOR, backup.MANIFEST)) == 28, "Runtime manifest differs")
    runtime = r.read(backup.PRIOR / "outcome.json")
    require(runtime["commit"] == backup.COMMIT and runtime["passed"] is True
            and runtime["candidateImages"] == candidate.IMAGES
            and not runtime["cleanupErrors"] and runtime["realHostedRequests"] == 0
            and runtime["realLocalModelRequests"] == 0
            and all(runtime["checks"].get(k) is True for k in backup.GATES),
            "Runtime acceptance differs")
    require(BACKUP.is_dir() and not BACKUP.is_symlink() and BACKUP.resolve() == BACKUP,
            "Unsafe backup path")
    require(b.verify_manifest(BACKUP, MANIFEST) == {
        "active-archive-list.txt", "active-restore.json", "active.dump", "authorization.json",
        "backup-fingerprints.json", "media.tar.gz", "outcome.json", "production-after-resume.json",
        "production-after.json", "production-before.json", "retained-archive-list.txt",
        "retained-restore.json", "retained.dump", "retry-binding.json"}, "Backup inventory differs")
    record = r.read(BACKUP / "outcome.json")
    require(record["commit"] == BACKUP_COMMIT and record["passed"] is True
            and not record["cleanupErrors"] and record["candidateImages"] == candidate.IMAGES
            and record["rollbackImages"] == post.ready.IMAGES
            and not record["productionDeploymentPerformed"] and not record["productionMigrationPerformed"]
            and record["realHostedRequests"] == record["realLocalModelRequests"] == 0
            and all(record["checks"].get(k) is True for k in (
                "freshConsistentBackup", "originalServicesResumed", "mediaRestoreVerified",
                "activeDatabaseRestoreVerified", "retainedDatabaseRestoreVerified",
                "productionDataAndImagesPreserved", "fixtureCleanup")), "Backup acceptance differs")
    auth = r.read(BACKUP / "authorization.json")
    require(auth["candidateImages"] == candidate.IMAGES and auth["runtimeManifest"] == backup.MANIFEST
            and auth["paidInferenceAuthorized"] is False and auth["publicDeploymentAuthorized"] is False
            and auth["securityReviewBy"] == "2027-01-05", "Authorization evidence differs")
    archives = r.read(BACKUP / "backup-fingerprints.json")
    require(set(archives) == {"active.dump", "retained.dump", "media.tar.gz"}
            and all(r.digest(BACKUP / k) == v for k, v in archives.items()), "Backup archives changed")
    observed, deployed = post.accepted_evidence()
    before = post.production_fingerprint(observed, deployed)
    require(before == r.read(BACKUP / "production-after.json")
            == r.read(BACKUP / "production-after-resume.json"), "Production changed since verified backup")
    require(backup.normalized(before) == backup.normalized(r.read(BACKUP / "production-before.json"))
            == backup.normalized(r.read(backup.PRIOR / "production-after.json"))
            and r.read(BACKUP / "active-restore.json") == before["active"]
            and r.read(BACKUP / "retained-restore.json") == before["retained"],
            "Backup data binding differs")
    post.binding.build.fixture_clear()
    post.binding.build.resources(18)
    for label in (backup.LABEL, candidate.LABEL):
        require(not run("docker", "ps", "-aq", "--filter", "label=" + label)
                and not run("docker", "network", "ls", "-q", "--filter", "label=" + label),
                "Existing qualification fixture")
    require(not (ROOT / "data/.native-illustration.lock").exists()
            and not (ROOT / "data/.native-illustration.lock").is_symlink(), "Native writer lock present")
    db = before["db"]["id"]
    db_obj = old.verify_service(db, "db", before["db"]["image"])
    networks = set(db_obj["NetworkSettings"]["Networks"])
    require(len(networks) == 1 and len(db_obj["Mounts"]) == 1
            and db_obj["Mounts"][0]["Type"] == "volume"
            and db_obj["HostConfig"]["PortBindings"] ==
                {"5432/tcp": [{"HostIp": "127.0.0.1", "HostPort": "5433"}]}, "DB boundary differs")
    network = next(iter(networks))
    net = json.loads(run("docker", "network", "inspect", network))[0]
    require(net["Labels"].get("com.docker.compose.project") == "framepilot"
            and set(net["Containers"]) == {before[k]["id"] for k in ("db", *SERVICES)},
            "Unexpected production network membership")
    cfg = json.loads(compose("config", "--format", "json"))["services"]
    require(set(cfg) == {"db", *SERVICES}, "Unexpected Compose services")
    originals = {}
    for service in SERVICES:
        obj = old.verify_service(before[service]["id"], service, before[service]["image"])
        old.safe_runtime(obj, service)
        originals[service] = old.environment(obj)
        declared = cfg[service]["environment"]
        require(disabled(originals[service]) and disabled(declared)
                and all(originals[service].get(k) == str(v) for k, v in declared.items())
                and cfg[service].get("image") in (None, "framepilot-" + service,
                                                  "framepilot-" + service + ":latest")
                and cfg[service]["build"]["target"] == service
                and cfg[service]["init"] is True and not cfg[service].get("privileged", False)
                and post.binding.build.inspect("framepilot-" + service + ":latest")["Id"] == before[service]["image"],
                "Unsafe prospective Compose configuration")
        image_env = old.environment(post.binding.build.inspect(candidate.IMAGES[service]))
        require(disabled(image_env), "Unsafe candidate image defaults")
    require(cfg["db"]["image"] == "postgres:16" and not cfg["worker"].get("ports")
            and len(cfg["studio"]["ports"]) == 1
            and cfg["studio"]["ports"][0]["host_ip"] == "127.0.0.1"
            and str(cfg["studio"]["ports"][0]["published"]) == "3000"
            and cfg["studio"]["ports"][0]["target"] == 3000, "Unsafe exposure")
    ids = r.inventory_ids(db, "framepilot")
    historic = r.historical(ORIGIN, ids, ROOT / "data")
    require(old.pre.boundaries(ORIGIN, ids, ROOT / "data") == historic["verifiedFiles"],
            "Pre-cutover range verification differs")
    # Keep health comparison on stable check IDs/statuses, not timing or message text.
    def health():
        with r.request(ORIGIN, "/api/health") as response:
            payload = json.load(response)
        checks = {i["id"]: i["status"] for i in payload["checks"]}
        require(len(checks) == len(payload["checks"])
                and payload["status"] in ("healthy", "degraded")
                and payload["limits"]["inferenceConcurrency"] == 1
                and payload["limits"]["renderConcurrency"] == 1,
                "Unexpected application health")
        return {"status": payload["status"], "checks": checks}
    prior_health = health()
    out = Path(tempfile.mkdtemp(prefix="fp059-cutover-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    save(out / "backup-binding.json", {"directory": str(BACKUP), "manifestSha256": MANIFEST,
                                         "archives": archives})
    save(out / "readback-before.json", {"history": historic, "health": prior_health})
    phase = "pre-mutation"
    failure = None
    errors = []
    mutation = False
    rollback = False
    accepted = False
    result = {}
    old_images = {s: before[s]["image"] for s in SERVICES}
    rollback_tags = {s: "framepilot-" + s + ":fp059-rollback-" + old_images[s][7:19]
                     for s in SERVICES}

    def checkpoint(value):
        nonlocal phase
        phase = value
        temp = out / "phase.next"
        save(temp, {"phase": phase, "backupManifest": MANIFEST, "rollbackImages": old_images,
                    "rollbackTags": rollback_tags, "candidateImages": candidate.IMAGES})
        temp.replace(out / "phase.json")
        print("Phase:", phase, flush=True)

    def verify_data(exclusive=False):
        obj = old.verify_service(db, "db", before["db"]["image"])
        require(old.service_id("db") == db and obj["State"]["Running"]
                and obj["State"]["Health"]["Status"] == "healthy"
                and obj["State"]["StartedAt"] == before["db"]["started"]
                and obj["Mounts"] == db_obj["Mounts"]
                and obj["HostConfig"]["PortBindings"] == db_obj["HostConfig"]["PortBindings"],
                "Production DB boundary changed")
        oids = json.loads(cutover.db_sql(db, "postgres", "SELECT json_object_agg(datname,oid::int) "
             "FROM pg_database WHERE datname IN ('framepilot','fp061_previous','fp061_shadow','fp061_migrated')"))
        require(oids == before["oids"], "Database identities changed")
        if exclusive:
            for database in backup.DATABASES:
                backup.exclusive_database(db, database)
        else:
            r.idle(db, "framepilot")
        old.pre.check_reservations(db, "framepilot")
        require(cutover.data(db, "framepilot") == before["active"]
                and cutover.data(db, "fp061_previous") == before["retained"]
                and r.media_inventory(ROOT / "data") == before["media"]
                and r.digest(ROOT / ".env") == before["configuration"]
                and {p: r.digest(ROOT / p) for p in r.MODELS} == before["models"],
                "Production data changed; manual reconciliation required")

    def stop_apps(allow_missing=False):
        failures = []
        for service in SERVICES:
            try:
                # A partially failed Compose recreate can leave one service absent.
                cid = compose("ps", "-a", "-q", service)
                if not cid and allow_missing:
                    continue
                require(cid and "\n" not in cid, "Missing or ambiguous application")
                obj = old.info(cid)
                require(obj["Image"] in {old_images[service], candidate.IMAGES[service]},
                        "Unexpected application image; refusing stop")
                old.verify_service(cid, service, obj["Image"])
                if obj["State"]["Running"]:
                    run("docker", "stop", "--time", "45", cid, timeout=70)
                require(not old.info(cid)["State"]["Running"], "Application did not stop")
            except BaseException as error:
                failures.append(service + ": " + type(error).__name__)
        require(not failures, "Application quiescence incomplete: " + ", ".join(failures))

    def deploy(images):
        for service, image in images.items():
            run("docker", "image", "tag", image, "framepilot-" + service + ":latest")
            require(post.binding.build.inspect("framepilot-" + service + ":latest")["Id"] == image,
                    "Image alias differs")
        # Validate effective environment and mounts before starting either app.
        compose("up", "--no-start", "--no-deps", "--no-build", "--pull", "never",
                "--force-recreate", "studio", "worker")
        current = {}
        for service, image in images.items():
            cid = old.service_id(service)
            obj = old.verify_service(cid, service, image)
            old.safe_runtime(obj, service)
            env = old.environment(obj)
            require(not obj["State"]["Running"] and disabled(env)
                    and all(env.get(k) == str(v) for k, v in cfg[service]["environment"].items())
                    and obj["HostConfig"]["NetworkMode"] == network,
                    "Stopped application configuration differs")
            current[service] = cid
        verify_data(exclusive=True)
        for service in SERVICES:
            run("docker", "start", current[service])
        old.wait_ready(current["studio"], current["worker"])
        for service, image in images.items():
            obj = old.verify_service(current[service], service, image)
            old.safe_runtime(obj, service)
            require(obj["State"]["Running"] and disabled(old.environment(obj))
                    and set(obj["NetworkSettings"]["Networks"]) == networks, "Runtime boundary differs")
        return current

    def readback():
        history = r.historical(ORIGIN, ids, ROOT / "data")
        require(history == historic and old.pre.boundaries(ORIGIN, ids, ROOT / "data")
                == historic["verifiedFiles"], "Historical API or range readback differs")
        current_health = health()
        require(current_health == prior_health, "Health diagnostics changed")
        verify_data()
        return {"projects": len(history["projects"]), "revisions": len(history["revisions"]),
                "exports": len(history["exports"]), "verifiedFiles": history["verifiedFiles"],
                "verifiedRanges": history["verifiedRanges"], "apiHash": b.digest_json(history),
                "health": current_health}

    try:
        require(post.production_fingerprint(observed, deployed) == before, "Baseline changed")
        for service, tag in rollback_tags.items():
            # Never overwrite a distinct preexisting rollback tag.
            existing = run("docker", "image", "ls", "--no-trunc", "--quiet", tag)
            require(not existing or existing == old_images[service], "Rollback tag already points elsewhere")
            run("docker", "image", "tag", old_images[service], tag)
            require(post.binding.build.inspect(tag)["Id"] == old_images[service], "Rollback tag differs")
        checkpoint("quiescing-applications")
        mutation = True
        stop_apps()
        verify_data(exclusive=True)
        b.verify_manifest(BACKUP, MANIFEST)
        checkpoint("replacing-application-images")
        current = deploy(candidate.IMAGES)
        checkpoint("post-cutover-acceptance")
        result = readback()
        for reference, image in protected.items():
            expected = {"framepilot-" + s + ":latest": candidate.IMAGES[s]
                        for s in SERVICES}.get(reference, image)
            require(post.binding.build.inspect(reference)["Id"] == expected, "Protected image differs")
        for service, tag in rollback_tags.items():
            require(post.binding.build.inspect(tag)["Id"] == old_images[service], "Rollback image unavailable")
        require(run("git", "rev-parse", "HEAD") == head and not run("git", "status", "--porcelain"),
                "Source changed")
        save(out / "production-after.json", {"db": before["db"], "oids": before["oids"],
             "active": before["active"], "retained": before["retained"], "media": before["media"],
             "configuration": before["configuration"], "models": before["models"],
             "applications": {s: {"id": current[s], "image": candidate.IMAGES[s],
                 "started": old.info(current[s])["State"]["StartedAt"]} for s in SERVICES}})
        checkpoint("accepted")
        accepted = True
    except BaseException as error:
        # Never emit arbitrary stderr or resolved credentials.
        failure = type(error).__name__
        print("Cutover failed:", failure, flush=True)
        if mutation:
            try:
                stop_apps(allow_missing=True)
                verify_data(exclusive=True)
                checkpoint("restoring-original-images")
                deploy(old_images)
                result = readback()
                require(all(post.binding.build.inspect("framepilot-" + s + ":latest")["Id"]
                            == old_images[s] for s in SERVICES), "Rollback aliases differ")
                checkpoint("rollback-verified")
                rollback = True
            except BaseException as err:
                errors.append("Rollback incomplete: " + type(err).__name__)
                try:
                    stop_apps(allow_missing=True)
                except BaseException as stop_error:
                    errors.append("Fail-closed stop incomplete: " + type(stop_error).__name__)
    finally:
        state = {}
        try:
            for service in ("db", *SERVICES):
                obj = old.info(old.service_id(service))
                state[service] = {"id": obj["Id"], "image": obj["Image"],
                                  "running": obj["State"]["Running"]}
        except BaseException as err:
            errors.append("Final inspection: " + type(err).__name__)
        passed = accepted and not errors and failure is None
        save(out / "observed-state.json", state)
        save(out / "outcome.json", {"task": "FP-059", "commit": head, "phase": phase,
             "passed": passed, "failure": failure, "cleanupErrors": errors, "results": result,
             "candidateImages": candidate.IMAGES, "rollbackImages": old_images, "rollbackTags": rollback_tags,
             "rollbackVerified": rollback, "backupManifestSha256": MANIFEST,
             "productionDeploymentAttempted": mutation, "productionDeploymentAccepted": passed,
             "productionMigrationPerformed": False, "productionPacingPolicyActivated": False,
             "realHostedRequests": 0, "realLocalModelRequests": 0,
             "editorialApproval": False, "fullAudiovisualQualification": False})
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.iterdir()):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(r.digest(path) + "  " + path.name + "\n")
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", r.digest(out / "SHA256SUMS"), flush=True)
    require(passed, "Cutover not accepted; review evidence before further operations")


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
