#!/usr/bin/env python3
"""Build and replace the single local main stack; retire superseded app images.

Reuse the existing security, backup and restore checks. No schema migration,
inference, render, production data import or public deployment.
"""
import argparse
from datetime import datetime, timedelta, timezone
import fcntl
import gzip
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import tarfile
import tempfile
import time
import urllib.request

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "local_activation_helpers", ROOT / "scripts/creator-local-activate.py")
a = importlib.util.module_from_spec(spec)
spec.loader.exec_module(a)
run, require, save, digest = a.run, a.require, a.save, a.digest
SERVICES = ("studio", "worker")
DB = "framepilot-db-1"
ORIGIN = "http://127.0.0.1:3000"
PREVIEW_SOURCE = ROOT / "local-assets/standard-architecture-preview/icons"
PREVIEW_TARGET = "/app/apps/studio/public/icons"
PREVIEW_MOUNT = (str(PREVIEW_SOURCE), PREVIEW_TARGET, True)
PREVIEW_COMPOSE_BLOCK = """      - type: bind
        source: ./local-assets/standard-architecture-preview/icons
        target: /app/apps/studio/public/icons
        read_only: true
        bind:
          create_host_path: false
"""
APP_REPOS = {"framepilot-studio", "framepilot-worker", "framepilot/studio", "framepilot/worker"}
# Owner-authorized local-only exception for the reviewed December 15 CVEs.
# Every new image must still be scanned and explicitly accepted at activation.
LOCAL_REVIEWED_CVES = frozenset({
    "CVE-2026-116741", "CVE-2026-117610", "CVE-2026-118370",
    "CVE-2026-137992", "CVE-2026-141595", "CVE-2026-141596",
    "CVE-2026-148636", "CVE-2026-151019", "CVE-2026-151021",
    "CVE-2026-151025", "CVE-2026-151029", "CVE-2026-151034",
    "CVE-2026-151035", "CVE-2026-151036", "CVE-2026-151040",
    "CVE-2026-151041", "CVE-2026-151042",
})


def qualify_security(out, security, images, accept_local, additional_cves=()):
    candidates = security["candidates"]
    require(set(candidates) == set(SERVICES) and
            all(item["imageId"] == images[s] for s, item in candidates.items()),
            "Security report image identity mismatch")
    additional = set(additional_cves)
    require(len(additional) == len(additional_cves) and
            all(re.fullmatch(r"CVE-[0-9]{4}-[0-9]{4,}", cve) for cve in additional) and
            not (additional & LOCAL_REVIEWED_CVES),
            "Additional local CVEs must be unique, explicit, previously unaccepted IDs")
    observed = set().union(*(set(item["high-critical"]["cveIds"])
                             for item in candidates.values()))
    require(observed - LOCAL_REVIEWED_CVES == additional,
            "New scan findings differ from the explicit additional local acceptance")
    if all(item["high-critical"]["totalRecords"] == 0 for item in candidates.values()):
        return False
    require(accept_local,
            "New image security review required; current runtime and all old images retained")
    for item in candidates.values():
        findings = item["high-critical"]
        ids = set(findings["ruleIds"])
        require(item["critical"]["totalRecords"] == 0 and
                item["fixable-high-critical"]["totalRecords"] == 0 and
                findings["totalRecords"] == len(ids) and
                ids == set(findings["cveIds"]) and ids <= (LOCAL_REVIEWED_CVES | additional),
                "Unreviewed or fixable security finding; activation refused")
    now = datetime.now(timezone.utc)
    save(out / "security-risk-acceptance.json", {
        "riskAccepted": True, "scope": "local-only; trusted media only",
        "images": images, "findings": candidates,
        "additionalExplicitCves": sorted(additional),
        "acceptedAt": now.isoformat(),
        "reviewBy": (now + timedelta(days=7)).isoformat(),
        "publicDeploymentAuthorized": False,
        "remediated": False,
    })
    print("Local-only risk accepted for the exact reviewed images; not remediated.", flush=True)
    return True


def env_of(obj):
    return dict(item.split("=", 1) for item in obj["Config"]["Env"])


def image_info(ref):
    return json.loads(run("docker", "image", "inspect", ref))[0]


def containers():
    return [a.info(cid) for cid in run("docker", "ps", "-aq").splitlines()]


def capture(obj):
    # Never write container environment or credentials to a receipt.
    return {k: obj[k] for k in ("Id", "Name", "Image", "Mounts", "State")}


def review_app(obj):
    return (
        re.fullmatch(r"/framepilot-review-[a-zA-Z0-9_-]+-(studio|worker)", obj["Name"])
        and any(n.startswith("framepilot-review-") for n in obj["NetworkSettings"]["Networks"])
        and any(m["Destination"] == "/app/data" and m["Type"] == "volume"
                and m["Name"].startswith("framepilot-review-") for m in obj["Mounts"])
    )


def ledger_matches(rows):
    paths = sorted((ROOT / "packages/storage/migrations").glob("[0-9][0-9][0-9]_*.sql"))
    expected = [{"version": int(p.name[:3]), "sha256": digest(p)} for p in paths]
    actual = [{k: row[k] for k in ("version", "sha256")} for row in rows]
    require(len(expected) == 27 and actual == expected,
            "Live migration ledger differs from main; no migration or replacement attempted")


def key_from_workspace():
    proc = subprocess.run([
        "pnpm", "--filter", "@framepilot/ai", "exec", "node",
        "--import", "tsx", "--input-type=module", "-e",
        'import {loadGatewayApiKey} from "./src/index.ts"; process.stdout.write(loadGatewayApiKey(process.argv[1]));',
        str(ROOT),
    ], cwd=ROOT, capture_output=True, text=True, timeout=30)
    key = proc.stdout
    if proc.returncode or not key or re.search(r"\s", key):
        return ""
    return key


def archive_rollback(out, rollback, old):
    """Preserve the rollback pair offline before removing its Docker images."""
    budget = sum(image_info(old[s]["Image"])["Size"] for s in SERVICES)
    if shutil.disk_usage(ROOT).free < 20*2**30 + budget + 2**30:
        print("Rollback pair retained in Docker: insufficient safe archive space.", flush=True)
        return False
    path = out / "rollback-images.tar.gz"
    try:
        # Stream compression so no additional full uncompressed copy is created.
        with (out / "rollback-image-save.log").open("w") as log:
            proc = subprocess.Popen(
                ["docker", "image", "save", *rollback.values()],
                cwd=ROOT, stdout=subprocess.PIPE, stderr=log)
            try:
                with gzip.open(path, "xb", compresslevel=3) as archive:
                    shutil.copyfileobj(proc.stdout, archive, length=1024*1024)
                require(proc.wait(timeout=120) == 0, "Docker rollback archive failed")
            finally:
                proc.stdout.close()
                if proc.poll() is None:
                    proc.kill()
                    proc.wait()
        # Verify the archive's image configuration digests and complete layer
        # roster; retain its checksum. This is not a second live stack or a
        # claim that a restore has already been executed.
        with tarfile.open(path, "r:gz") as archive:
            members = {member.name: member for member in archive.getmembers()}
            manifest = json.load(archive.extractfile("manifest.json"))
            for service in SERVICES:
                matches = [item for item in manifest if rollback[service] in (item.get("RepoTags") or [])]
                require(len(matches) == 1, "Rollback image tag missing in archive")
                item = matches[0]
                with archive.extractfile(item["Config"]) as config:
                    require("sha256:" + hashlib.file_digest(config, "sha256").hexdigest()
                            == old[service]["Image"], "Rollback image digest mismatch")
                require(item["Layers"] and all(layer in members and members[layer].isfile()
                            and members[layer].size > 0 for layer in item["Layers"]),
                        "Incomplete rollback image layers")
        save(out / "rollback-image-archive.json", {
            "file": path.name, "sha256": digest(path), "bytes": path.stat().st_size,
            "images": {s: old[s]["Image"] for s in SERVICES}, "tags": rollback,
            "restoreCommand": "docker image load -i " + str(path),
            "archiveVerified": True, "restoreExecuted": False})
        print("Rollback image pair archived:", path, flush=True)
        return True
    except Exception as error:
        # An archive failure must not endanger the already active replacement
        # or remove the sole rollback images.
        print("Rollback archive held; retaining its Docker images:", type(error).__name__, flush=True)
        return False


def retire(out, protected):
    # Remove only stopped, positively identified review application containers.
    # Their mounted database/media volumes, original logs and files are retained.
    retired_containers = []
    candidate_ids = set()
    for obj in containers():
        if not review_app(obj) or obj["State"]["Running"]:
            continue
        name = obj["Name"].lstrip("/")
        save(out / (name + "-retained.json"), capture(obj))
        with (out / (name + ".log")).open("w") as log:
            subprocess.run(["docker", "logs", obj["Id"]], stdout=log,
                           stderr=subprocess.STDOUT, timeout=60, check=True)
        (out / (name + "-filesystem-diff.txt")).write_text(
            run("docker", "diff", obj["Id"]) + "\n")
        # No -v, no force: the original data volumes are not removed.
        run("docker", "rm", obj["Id"])
        candidate_ids.add(obj["Image"])
        retired_containers.append(name)
    protected = set(protected) | {obj["Image"] for obj in containers()}
    removed, skipped = [], []
    rows = [json.loads(line) for line in run(
        "docker", "image", "ls", "--no-trunc", "--format", "{{json .}}").splitlines()]
    refs = {}
    for row in rows:
        image = row["ID"]
        if row["Repository"] in APP_REPOS and row["Tag"] != "<none>":
            refs.setdefault(image, []).append(row["Repository"] + ":" + row["Tag"])
            candidate_ids.add(image)
    for image in sorted(candidate_ids):
        if image in protected:
            skipped.append({"image": image, "reason": "active, rollback, or referenced"})
            continue
        obj = image_info(image)
        tags = obj.get("RepoTags") or []
        # Never delete an image with an unrelated tag or an active reference.
        if any(tag.rsplit(":", 1)[0] not in APP_REPOS for tag in tags):
            skipped.append({"image": image, "reason": "unrelated image tag"})
            continue
        for ref in tags or [image]:
            proc = subprocess.run(["docker", "image", "rm", ref],
                                  cwd=ROOT, capture_output=True, text=True, timeout=120)
            if proc.returncode:
                skipped.append({"image": image, "reference": ref, "reason": "Docker retained dependency"})
            else:
                removed.append(ref)
    receipt = {"removedReviewContainers": retired_containers,
               "removedImageReferences": removed, "protectedOrBlocked": skipped,
               "volumesDeleted": 0, "globalPrune": False}
    save(out / "retirement.json", receipt)
    print("Retirement:", json.dumps(receipt, indent=2), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--activate", action="store_true")
    mode.add_argument("--prepare-only", action="store_true",
                      help="Build and scan exact candidates; do not activate or accept security findings")
    parser.add_argument("--retire-old-images", action="store_true")
    parser.add_argument("--enable-host-resources", action="store_true",
                        help="Enable native macOS host preparation for the main Worker")
    parser.add_argument("--reuse-image-revision", help="Reuse an ancestor build for deployment-only changes")
    parser.add_argument("--accept-local-unfixable-high", action="store_true",
                        help="Accept only the documented unfixable HIGH findings on freshly scanned exact local images")
    parser.add_argument("--accept-additional-local-cve", action="append", default=[],
                        help="Explicitly accept one additional unfixable HIGH CVE from the current exact local image scan; repeat for each new finding")
    args = parser.parse_args()
    require(not args.prepare_only or not (args.retire_old_images or args.enable_host_resources or
                                          args.accept_local_unfixable_high or args.accept_additional_local_cve),
            "Preparation cannot activate host management, accept risk or retire images")
    require(not args.accept_additional_local_cve or args.accept_local_unfixable_high,
            "Additional CVE acceptance requires the local-only security exception")
    require(not (args.enable_host_resources and args.reuse_image_revision),
            "Build updated Worker source before enabling host resource management")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux",
            "Expected the existing Apple Silicon Docker Desktop")
    require(not any(os.environ.get(k) for k in (
        "DOCKER_HOST", "DOCKER_CONTEXT", "COMPOSE_FILE", "COMPOSE_ENV_FILES",
        "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES")),
        "Unexpected Docker or Compose override")
    source = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main" and
            source == run("git", "rev-parse", "origin/main") and
            not run("git", "status", "--porcelain"), "Expected clean synchronized main")
    image_source = source
    if args.reuse_image_revision:
        require(re.fullmatch(r"[a-f0-9]{40}", args.reuse_image_revision), "Full image source SHA required")
        image_source = args.reuse_image_revision
        run("git", "merge-base", "--is-ancestor", image_source, source)
        changed_paths = set(run("git", "diff", "--name-only", image_source, source).splitlines())
        require(changed_paths <= {"scripts/deploy-main.py", "scripts/framepilot-provision-preview-artwork.py",
                                  "compose.yaml", "todo.md", "docs/capability-catalog.md",
                                  "docs/container-deployment.md"},
                "Application source differs; reuse refused")
        if "compose.yaml" in changed_paths:
            prior_compose = run("git", "show", image_source + ":compose.yaml")
            current_compose = (ROOT / "compose.yaml").read_text()
            require(current_compose.count(PREVIEW_COMPOSE_BLOCK) == 1 and
                    current_compose.replace(PREVIEW_COMPOSE_BLOCK, "").strip() == prior_compose.strip(),
                    "Compose differs beyond exact preview artwork mount; reuse refused")
    old = {s: a.info("framepilot-" + s + "-1") for s in ("db", *SERVICES)}
    require(all(obj["State"]["Running"] for obj in old.values()), "Expected existing running main stack")
    require(old["db"]["State"]["Health"]["Status"] == "healthy" and
            len(old["db"]["Mounts"]) == 1 and
            old["db"]["Mounts"][0]["Name"] == "framepilot_postgres_data",
            "Unexpected live database boundary")
    require(not any(obj["State"]["Running"] and review_app(obj) for obj in containers()),
            "Private review workload still running; finish it before deployment")
    for service in SERVICES:
        obj = old[service]
        require(obj["Config"]["Labels"].get("com.docker.compose.project") == "framepilot" and
                obj["Config"]["Labels"].get("com.docker.compose.service") == service and
                obj["Config"]["User"] == "node" and not obj["HostConfig"]["Privileged"],
                "Unexpected application container identity")
    a.idle(a.ROLE)
    ledger_matches(a.inventory(a.ROLE)["ledger"])
    a.r.build.resources(25)
    media = ROOT / "data"
    require(not (media / ".native-illustration.lock").exists(), "Native media writer lock present")
    for path in a.r.MODELS:
        require((ROOT / path).is_file() and (ROOT / path).stat().st_size > 0,
                "Missing local model: " + path)
    require((ROOT / "local-assets/standard-architecture-v1/manifest.json").is_file(),
            "Missing provisioned architecture artwork")
    backup_root = ROOT / "backups"
    require(backup_root.is_dir() and not backup_root.is_symlink(), "Missing private backup root")
    out = Path(tempfile.mkdtemp(prefix="main-deployment-", dir=backup_root))
    print("Deployment evidence:", out, flush=True)
    save(out / "original-runtime.json", {s: capture(obj) for s, obj in old.items()})
    previous = {s: env_of(old[s]) for s in SERVICES}
    key = key_from_workspace()
    tag = "main-" + image_source[:12]
    env = dict(os.environ, FRAMEPILOT_IMAGE_TAG=tag, FRAMEPILOT_SOURCE_REVISION=image_source,
               OLLAMA_MODEL="gemma4:12b", DOCKER_OLLAMA_BASE_URL="http://host.docker.internal:11434",
               FRAMEPILOT_ALLOW_REMOTE_OLLAMA="0", FRAMEPILOT_ENABLE_CALIBRATED_PACING="1",
               FRAMEPILOT_ENABLE_HOSTED_GENERATION="1" if key else "0",
               FRAMEPILOT_HOST_RESOURCES="1" if args.enable_host_resources else previous["worker"].get("FRAMEPILOT_HOST_RESOURCES", "0"),
               FRAMEPILOT_ENABLE_HOSTED_RECOVERY=previous["worker"].get("FRAMEPILOT_ENABLE_HOSTED_RECOVERY", "0"),
               FRAMEPILOT_ENABLE_MICRO_DOCUMENTARY=previous["worker"].get("FRAMEPILOT_ENABLE_MICRO_DOCUMENTARY", "0"),
               FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY=previous["studio"].get("FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY", "0"),
               AI_GATEWAY_API_KEY=key)
    base = ["docker", "compose", "--project-name", "framepilot",
            "--project-directory", str(ROOT), "--env-file", str(ROOT / ".env"),
            "-f", str(ROOT / "compose.yaml"), "--profile", "app", "--profile", "worker"]
    preview_receipt = json.loads(subprocess.run(
        ["python3", "-B", str(ROOT / "scripts/framepilot-provision-preview-artwork.py"), "--provision-private"],
        cwd=ROOT, capture_output=True, text=True, timeout=240, check=True).stdout)
    save(out / "preview-artwork-receipt.json", preview_receipt)
    config = json.loads(a.compose(base, "config", "--format", "json", env=env))["services"]
    preview_mount_added = False
    require(set(config) == {"db", *SERVICES}, "Unexpected Compose services")
    for service in SERVICES:
        cfg = config[service]
        require(cfg["environment"]["DATABASE_URL"] == previous[service]["DATABASE_URL"] and
                cfg["environment"]["FRAMEPILOT_DATA_DIR"] == previous[service]["FRAMEPILOT_DATA_DIR"] == "/app/data" and
                cfg["environment"]["OLLAMA_BASE_URL"] == previous[service]["OLLAMA_BASE_URL"] and
                cfg["environment"]["FRAMEPILOT_ENABLE_CREATOR_WORKFLOW"] == "1" and
                cfg["environment"]["FRAMEPILOT_INFERENCE_CONCURRENCY"] == "1" and
                cfg["environment"]["FRAMEPILOT_RENDER_CONCURRENCY"] == "1",
                "New configuration changes existing database, model or media boundary")
        ports = cfg.get("ports", [])
        require((service == "studio" and len(ports) == 1 and
                 ports[0]["host_ip"] == "127.0.0.1" and str(ports[0]["published"]) == "3000"
                 and ports[0]["target"] == 3000) or (service == "worker" and not ports),
                "Unexpected port exposure")
        expected = {(m["source"], m["target"], bool(m.get("read_only", False))) for m in cfg["volumes"]}
        actual = {(m["Source"], m["Destination"], not m["RW"]) for m in old[service]["Mounts"]}
        if service == "studio" and expected - actual == {PREVIEW_MOUNT} and not actual - expected:
            preview_mount_added = True
        else:
            require(expected == actual, "Compose mount changes refused: " + service)
        if service == "studio":
            require(PREVIEW_MOUNT in expected, "Missing read-only Studio artwork mount")
    del config
    if args.reuse_image_revision:
        print("Reusing existing Studio and Worker images from", image_source, flush=True)
    else:
        print("Building the normal Studio and Worker images from", image_source, flush=True)
        subprocess.run(base + ["build", "studio", "worker"], cwd=ROOT, env=env,
                       timeout=3600, check=True)
    tags = {s: "framepilot-" + s + ":" + tag for s in SERVICES}
    images = {s: image_info(ref)["Id"] for s, ref in tags.items()}
    for service in SERVICES:
        obj = image_info(tags[service])
        require(obj["Config"]["Labels"]["org.opencontainers.image.revision"] == image_source and
                obj["Config"]["User"] == "node" and obj["Architecture"] == "arm64" and
                obj["Os"] == "linux", "Unexpected new image identity")
    save(out / "candidate-images.json", images)
    # Reuse the exact-image security gate. Earlier reviewed exceptions do not transfer.
    a.p.CANDIDATES, a.p.TAGS = images, tags
    security = a.p.security_scan(out)
    if args.prepare_only:
        a.idle(a.ROLE)
        ledger_matches(a.inventory(a.ROLE)["ledger"])
        current = {s: a.info("framepilot-" + s + "-1") for s in ("db", *SERVICES)}
        require(all(current[s]["Id"] == old[s]["Id"] and current[s]["Image"] == old[s]["Image"] and
                    current[s]["Mounts"] == old[s]["Mounts"] and current[s]["State"]["Running"]
                    for s in current), "Production runtime changed during preparation")
        require(all(image_info(tags[s])["Id"] == images[s] for s in SERVICES),
                "Candidate moved after security scan")
        save(out / "candidate-preparation-summary.json", {
            "source": source, "imageSource": image_source, "images": images, "tags": tags,
            "scanComplete": True, "securityRiskAccepted": False,
            "activationPerformed": False, "runtimeUnchanged": True,
            "migrationPerformed": False, "newInferenceRequests": 0,
            "retiredImages": False, "editorialApproval": False,
            "backupRestoreVerifiedForActivation": False,
        })
        print("MAIN CANDIDATES PREPARED:", image_source, flush=True)
        print("Security review and explicit activation required; no images retired.", flush=True)
        print("Evidence:", out, flush=True)
        return
    risk_accepted = qualify_security(out, security, images, args.accept_local_unfixable_high,
                                     args.accept_additional_local_cve)
    rollback = {s: "framepilot-" + s + ":rollback-" + source[:12] for s in SERVICES}
    for service in SERVICES:
        run("docker", "image", "tag", old[service]["Image"], rollback[service])
    # Canonical compose remains the only production deployment; rollback is
    # a pinned local emergency override, not a second active stack.
    overrides = {}
    for service in SERVICES:
        flags = {k: previous[service].get(k, "0") for k in (
            "FRAMEPILOT_ENABLE_CREATOR_WORKFLOW", "FRAMEPILOT_ENABLE_CALIBRATED_PACING",
            "FRAMEPILOT_ENABLE_HOSTED_GENERATION", "FRAMEPILOT_ENABLE_HOSTED_RECOVERY",
            "FRAMEPILOT_ENABLE_MICRO_DOCUMENTARY", "FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY",
            "FRAMEPILOT_HOST_RESOURCES", "FRAMEPILOT_EXECUTION_DIRECTOR", "FRAMEPILOT_REQUIRE_EXECUTION_EXAMPLE",
            "FRAMEPILOT_MECHANISM_FIRST_REVIEW")}
        flags["FRAMEPILOT_INFERENCE_TIMEOUT_MS"] = previous[service].get("FRAMEPILOT_INFERENCE_TIMEOUT_MS", "120000")
        overrides[service] = {"image": rollback[service], "environment": flags}
    overlay = out / "rollback.compose.json"
    save(overlay, {"services": overrides})
    rollback_env = dict(env, AI_GATEWAY_API_KEY=previous["worker"].get("AI_GATEWAY_API_KEY", ""))
    rollback_base = base.copy()
    if preview_mount_added:
        compose_source = (ROOT / "compose.yaml").read_text()
        require(compose_source.count(PREVIEW_COMPOSE_BLOCK) == 1, "Unexpected preview mount source")
        previous_compose = out / "rollback-base.compose.yaml"
        previous_compose.write_text(compose_source.replace(PREVIEW_COMPOSE_BLOCK, ""))
        rollback_base[rollback_base.index("-f") + 1] = str(previous_compose)
    rollback_base += ["-f", str(overlay)]
    up = ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "--force-recreate", *SERVICES]
    baseline = files = None
    changed = False
    shadow = "fp_main_backup_" + secrets.token_hex(6)
    try:
        # No jobs or external writes during the maintenance window.
        require(all(a.info("framepilot-" + s + "-1")["Id"] == old[s]["Id"]
                    for s in ("db", *SERVICES)), "Runtime changed during build")
        a.idle(a.ROLE)
        changed = True
        a.compose(base, "stop", *SERVICES, env=env)
        a.idle(a.ROLE, True)
        baseline = a.inventory(a.ROLE)
        ledger_matches(baseline["ledger"])
        files = a.r.media_inventory(media)
        media_bytes = sum(x.get("sizeBytes", 0) for x in files.values())
        db_bytes = int(a.sql(a.ROLE, "SELECT pg_database_size(current_database())"))
        require(shutil.disk_usage(ROOT).free >= 20*2**30 + media_bytes + 3*db_bytes,
                "Insufficient space for verified backup")
        save(out / "database-before.json", baseline)
        save(out / "media-inventory.json", files)
        dump = out / "database.dump"
        with dump.open("xb") as stream:
            subprocess.run(["docker", "exec", DB, "pg_dump", "--format=custom", "--no-password",
                            "-U", a.ROLE, "-d", a.ROLE], stdout=stream, timeout=300, check=True)
        require(dump.stat().st_size > 0, "Empty database backup")
        a.r.create_archive(media, out / "media.tar.gz", files)
        a.verify_archive(out / "media.tar.gz", files)
        save(out / "backup-fingerprints.json", {name: digest(out / name) for name in
             ("database.dump", "media.tar.gz")})
        a.sql("postgres", f'CREATE DATABASE "{shadow}" TEMPLATE template0 OWNER "{a.ROLE}"')
        with dump.open("rb") as stream:
            subprocess.run(["docker", "exec", "-i", DB, "pg_restore", "--single-transaction",
                            "--exit-on-error", "-U", a.ROLE, "-d", shadow],
                           stdin=stream, timeout=300, check=True)
        require(a.inventory(shadow) == baseline and a.inventory(a.ROLE) == baseline and
                a.r.media_inventory(media) == files, "Backup restore mismatch")
        a.sql("postgres", f'DROP DATABASE "{shadow}"')
        print("Fresh backup and unchanged schema verified; activating main.", flush=True)
        a.compose(base, *up, env=env)
        a.r.wait_studio(a.info("framepilot-studio-1")["Id"], ORIGIN)
        for service in SERVICES:
            current = a.info("framepilot-" + service + "-1")
            require(current["Image"] == images[service] and current["State"]["Running"] and
                    sorted([m for m in current["Mounts"] if not (service == "studio" and preview_mount_added and m["Destination"] == PREVIEW_TARGET)], key=lambda m: m["Destination"]) ==
                    sorted(old[service]["Mounts"], key=lambda m: m["Destination"]),
                    "New runtime image or mounts differ")
        mounts = a.info("framepilot-studio-1")["Mounts"]
        require(any((m["Source"], m["Destination"], not m["RW"]) == PREVIEW_MOUNT
                    and m["Type"] == "bind" for m in mounts), "Preview mount not active")
        for asset in preview_receipt["assets"]:
            filename = asset["concept"].replace(":", "-") + ".svg"
            with urllib.request.urlopen(ORIGIN + "/icons/" + filename, timeout=10) as response:
                require(response.status == 200 and response.headers.get_content_type() == "image/svg+xml"
                        and hashlib.sha256(response.read()).hexdigest() == asset["sha256"],
                        "Studio preview artwork differs: " + filename)
        print("Studio preview artwork verified:", len(preview_receipt["assets"]), flush=True)
        deadline = time.monotonic() + 120
        while "Workflow worker ready." not in run("docker", "logs", "framepilot-worker-1"):
            require(time.monotonic() < deadline and a.info("framepilot-worker-1")["State"]["Running"],
                    "Worker startup failed")
            time.sleep(2)
        require(a.info(DB)["Id"] == old["db"]["Id"] and
                a.inventory(a.ROLE) == baseline and a.r.media_inventory(media) == files,
                "Database or media changed during activation")
        for service in SERVICES:
            run("docker", "image", "tag", images[service], "framepilot-" + service + ":main")
        save(out / "active-runtime.json", {s: capture(a.info("framepilot-" + s + "-1"))
                                            for s in ("db", *SERVICES)})
        save(out / "activation-summary.json", {
            "passed": True, "source": source, "imageSource": image_source,
            "images": images, "rollback": rollback, "securityRiskAccepted": risk_accepted,
            "schema": 27, "migrationPerformed": False, "hostedEnabled": bool(key),
            "newInferenceRequests": 0, "mediaPreserved": True,
            "databasePreserved": True, "previewArtworkVerified": len(preview_receipt["assets"]), "editorialApproval": False})
    except BaseException:
        if changed:
            try:
                a.compose(base, "stop", *SERVICES, env=env)
                a.idle(a.ROLE, True)
                if baseline is not None:
                    require(a.inventory(a.ROLE) == baseline and
                            (files is None or a.r.media_inventory(media) == files),
                            "New data detected; automatic rollback refused")
                a.compose(rollback_base, *up, env=rollback_env)
                a.r.wait_studio(a.info("framepilot-studio-1")["Id"], ORIGIN)
                require(all(a.info("framepilot-" + s + "-1")["Image"] == old[s]["Image"] and
                            sorted(a.info("framepilot-" + s + "-1")["Mounts"], key=lambda m: m["Destination"]) ==
                            sorted(old[s]["Mounts"], key=lambda m: m["Destination"])
                            for s in SERVICES), "Rollback identity changed")
                print("Original application pair restored; no old images removed.", flush=True)
            except BaseException:
                print("Automatic rollback held; retain all data and images. Evidence:", out, flush=True)
        raise
    archived = False
    if args.retire_old_images:
        archived = archive_rollback(out, rollback, old)
        protected = set(images.values()) | {old["db"]["Image"]}
        if not archived:
            protected |= {old[s]["Image"] for s in SERVICES}
        retire(out, protected)
    print("MAIN APPLICATION ACTIVE:", source, flush=True)
    print("Hosted generation:", "enabled; each job still requires explicit grant" if key else "disabled: no valid local key", flush=True)
    print("Rollback pair:", "verified offline archive" if archived else rollback, flush=True)
    print("Evidence:", out, flush=True)
    print("Studio:", ORIGIN + "/channels", flush=True)


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
