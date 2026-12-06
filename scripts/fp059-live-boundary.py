#!/usr/bin/env python3
"""Read-only production boundary after FP-059 cutover, with host storage diagnostics."""
import fcntl
import importlib.util
import json
import os
import shutil
import sys
import tempfile
from datetime import date
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "deployment", ROOT / "scripts/fp059-controlled-cutover.py")
deployment = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deployment)
candidate, post, b, r, old = (deployment.candidate, deployment.post, deployment.b,
                              deployment.r, deployment.old)
run, require, save, cutover = deployment.run, deployment.require, deployment.save, deployment.cutover
IMAGES = candidate.IMAGES
CUTOVER = ROOT / "tmp/fp059-cutover-ti7jawh6"
MANIFEST = "c9271318a7c6dea0e2937ed1482c62ba72f98232c729d2d45760060e6213f140"
COMMIT = "c85d57d18bad51c628b623840efdbcc3d3297ce5"
SERVICES = ("studio", "worker")
MIN_FREE_BYTES = 1024 ** 3


def accepted_evidence():
    require(b.verify_manifest(CUTOVER, MANIFEST) == {
        "backup-binding.json", "observed-state.json", "outcome.json", "phase.json",
        "production-after.json", "production-before.json", "readback-before.json"},
        "Cutover evidence inventory differs")
    result = r.read(CUTOVER / "outcome.json")
    require(result["commit"] == COMMIT and result["passed"] is True
            and result["phase"] == "accepted" and not result["cleanupErrors"]
            and result["failure"] is None and result["productionDeploymentAccepted"] is True
            and result["candidateImages"] == IMAGES and result["rollbackImages"] == post.ready.IMAGES
            and result["backupManifestSha256"] == deployment.MANIFEST
            and result["realHostedRequests"] == result["realLocalModelRequests"] == 0
            and not result["productionMigrationPerformed"]
            and not result["productionPacingPolicyActivated"], "Cutover outcome differs")
    baseline = r.read(CUTOVER / "production-after.json")
    before = r.read(CUTOVER / "production-before.json")
    require(all(baseline[k] == before[k] for k in (
        "db", "oids", "active", "retained", "media", "configuration", "models")),
        "Accepted data fingerprints differ")
    require(baseline["oids"] and set(baseline["oids"]) == {"framepilot", "fp061_previous"}
            and [x["version"] for x in baseline["active"]["ledger"]] == list(range(1, 18))
            and [x["version"] for x in baseline["retained"]["ledger"]] == list(range(1, 13)),
            "Accepted database identity differs")
    require(len(b.verify_manifest(deployment.BACKUP, deployment.MANIFEST)) == 14,
            "Verified backup inventory differs")
    require(before == r.read(deployment.BACKUP / "production-after.json"),
            "Accepted backup baseline differs")
    require(len(b.verify_manifest(candidate.SECURITY, candidate.SECURITY_HASH)) == 34
            and r.read(candidate.SECURITY / "outcome.json")["candidateImages"] == IMAGES,
            "Accepted security evidence differs")
    require(len(b.verify_manifest(deployment.backup.PRIOR, deployment.backup.MANIFEST)) == 28
            and r.read(deployment.backup.PRIOR / "outcome.json")["passed"] is True,
            "Accepted candidate runtime evidence differs")
    return baseline, before, result


def verify_images(result):
    protected = r.read(candidate.scan.PRIOR / "build-boundary.json")["protectedImages"]
    for service, image in IMAGES.items():
        protected["framepilot-" + service + ":latest"] = image
        protected["framepilot-" + service + ":fp059-d94d95ec7199-sfn6jbmq"] = image
        protected[result["rollbackTags"][service]] = result["rollbackImages"][service]
        protected[image] = image
    for reference, image in protected.items():
        obj = post.binding.build.inspect(reference)
        require(obj["Id"] == image, "Protected image identity differs")
    return protected


def fingerprint(baseline, before, result, *, worker_pacing_enabled=False):
    db = old.service_id("db")
    obj = old.verify_service(db, "db", baseline["db"]["image"])
    require(obj["State"]["Running"] and obj["State"]["Health"]["Status"] == "healthy"
            and obj["HostConfig"]["PortBindings"] ==
                {"5432/tcp": [{"HostIp": "127.0.0.1", "HostPort": "5433"}]},
            "Database boundary differs")
    state = {"db": {"id": db, "image": obj["Image"], "started": obj["State"]["StartedAt"],
                     "mounts": old.old_cutover.mounts(obj)}}
    networks = set(obj["NetworkSettings"]["Networks"])
    require(len(networks) == 1, "Unexpected production network")
    state["applications"] = {}
    for service, image in IMAGES.items():
        cid = old.service_id(service)
        obj = old.verify_service(cid, service, image)
        old.safe_runtime(obj, service)
        env = old.environment(obj)
        pacing = "1" if service == "worker" and worker_pacing_enabled else "0"
        require(obj["State"]["Running"]
                and env.get("FRAMEPILOT_ENABLE_CALIBRATED_PACING", "0") == pacing
                and deployment.disabled(dict(env, FRAMEPILOT_ENABLE_CALIBRATED_PACING="0"))
                and set(obj["NetworkSettings"]["Networks"]) == networks
                and old.old_cutover.mounts(obj) == before[service]["mounts"],
                "Application boundary differs")
        state["applications"][service] = {"id": cid, "image": image,
                                         "started": obj["State"]["StartedAt"]}
    net = json.loads(run("docker", "network", "inspect", next(iter(networks))))[0]
    require(net["Labels"].get("com.docker.compose.project") == "framepilot"
            and set(net["Containers"]) == {db, *(a["id"] for a in state["applications"].values())},
            "Unexpected production network membership")
    state["oids"] = json.loads(cutover.db_sql(db, "postgres",
        "SELECT json_object_agg(datname,oid::int) FROM pg_database WHERE datname IN "
        "('framepilot','fp061_previous','fp061_shadow','fp061_migrated')"))
    r.idle(db, "framepilot")
    old.pre.check_reservations(db, "framepilot")
    state["active"] = cutover.data(db, "framepilot")
    state["retained"] = cutover.data(db, "fp061_previous")
    state["media"] = r.media_inventory(ROOT / "data")
    state["configuration"] = r.digest(ROOT / ".env")
    state["models"] = {p: r.digest(ROOT / p) for p in r.MODELS}
    require(state == baseline, "Production differs from exact accepted cutover baseline")
    verify_images(result)
    return state


def storage_diagnostics(state):
    # Health uses a temporary writability probe and removes it. No durable media
    # or DB writes are expected; exact before/after fingerprints enforce that.
    with r.request(deployment.ORIGIN, "/api/health") as response:
        payload = json.load(response)
    checks = {item["id"]: item for item in payload["checks"]}
    require(len(checks) == len(payload["checks"]) == 10
            and checks["storage"]["status"] == "warning"
            and all(item["status"] == "ok" for k, item in checks.items() if k != "storage")
            and payload["status"] == "degraded"
            and payload["limits"]["inferenceConcurrency"] == 1
            and payload["limits"]["renderConcurrency"] == 1, "Unexpected health regression")
    detail = checks["storage"]["detail"]
    require("Physical host capacity is not verified" in detail
            and "data directory is writable" in detail, "Unexpected storage warning")
    host = {str(p.relative_to(ROOT)): shutil.disk_usage(p).free for p in (ROOT, ROOT / "data")}
    host["macOSDataVolume"] = shutil.disk_usage("/System/Volumes/Data").free
    containers = {}
    script = ("const s=require('node:fs').statfsSync('/app/data');"
              "console.log(JSON.stringify({freeBytes:s.bavail*s.bsize}));")
    for service in SERVICES:
        cid = state["applications"][service]["id"]
        sample = json.loads(run("docker", "exec", cid, "node", "-e", script))
        require(type(sample["freeBytes"]) is int and sample["freeBytes"] >= MIN_FREE_BYTES,
                "Container-visible free space below render minimum")
        containers[service] = sample
    require(all(v >= MIN_FREE_BYTES for v in host.values()), "Host free space below render minimum")
    return {"warningClassification": "container-host-capacity-advisory",
            "healthStatus": payload["status"], "storageDetail": detail,
            "hostFreeBytes": host, "containerStorage": containers,
            "minimumRenderFreeBytes": MIN_FREE_BYTES,
            "physicalCapacityGuarantee": False, "dockerDiskImageCapacityVerified": False}


def main():
    require(sys.argv[1:] == ["--verify-live-boundary"], "Explicit read-only verification required")
    require(date.today() < date(2027, 1, 5), "Security exception requires review")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected Docker environment")
    require(not any(os.environ.get(k) for k in (
        "COMPOSE_FILE", "COMPOSE_ENV_FILES", "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES")),
        "Unexpected Compose environment")
    require(not any((ROOT / n).exists() or (ROOT / n).is_symlink() for n in (
        "compose.override.yaml", "compose.override.yml",
        "docker-compose.override.yaml", "docker-compose.override.yml")), "Unexpected Compose override")
    head = run("git", "rev-parse", "HEAD")
    require(head == run("git", "rev-parse", "origin/main") and run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain"), "Expected synchronized clean main")
    require(not run("git", "diff", "--name-only", candidate.BASE, head, "--",
                    "apps", "packages", "examples", "Dockerfile", ".dockerignore", "compose.yaml",
                    "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc"),
            "Candidate application source changed")
    baseline, before, result = accepted_evidence()
    live = fingerprint(baseline, before, result)
    post.binding.build.fixture_clear()
    resources = post.binding.build.resources(18)
    storage = storage_diagnostics(live)
    # Docker's summary reports usage/reclaimability, not the VM capacity ceiling.
    docker_usage = run("docker", "system", "df")
    require(fingerprint(baseline, before, result) == live, "Production changed during diagnostics")
    require(run("git", "rev-parse", "HEAD") == head and not run("git", "status", "--porcelain"),
            "Source changed during diagnostics")
    out = Path(tempfile.mkdtemp(prefix="fp059-live-boundary-", dir=ROOT / "tmp"))
    save(out / "production-fingerprint.json", live)
    save(out / "storage-diagnostics.json", storage)
    (out / "docker-disk-usage.txt").write_text(docker_usage + "\n")
    save(out / "outcome.json", {"task": "FP-059", "slice": "live-boundary", "commit": head,
         "passed": True, "cutoverManifestSha256": MANIFEST, "candidateImages": IMAGES,
         "productionUnchanged": True, "productionPacingPolicyActivated": False,
         "realHostedRequests": 0, "realLocalModelRequests": 0, "resources": resources,
         "storageWarningClassified": True})
    with (out / "SHA256SUMS").open("x") as manifest:
        for path in sorted(out.iterdir()):
            if path.name != "SHA256SUMS":
                manifest.write(r.digest(path) + "  " + path.name + "\n")
    print(json.dumps(storage, indent=2), flush=True)
    print(docker_usage, flush=True)
    print((out / "outcome.json").read_text(), flush=True)
    print("Evidence directory:", out, flush=True)
    print("Manifest SHA-256:", r.digest(out / "SHA256SUMS"), flush=True)


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
