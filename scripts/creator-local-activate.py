#!/usr/bin/env python3
"""Explicit local Creator Studio activation. Restore/migrate a shadow DB first."""
import argparse
import fcntl
import importlib.util
import json
import os
import re
import secrets
import shutil
import subprocess
import tarfile
import tempfile
import time
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit, quote

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("pre", ROOT / "scripts/fp060-compact-predeploy.py")
p = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
r, run, require, save, digest = p.r, p.run, p.require, p.save, p.digest
SOURCE = "b929669b5d09880798ea0ee82abb977da24ba40b"
# Only this separately staged source tree can coexist with the earlier
# exact-image activation. It is not part of the activated images.
STAGED_BRAND_SOURCE = "0c726b8db90ec390ce5b26a6064252936e6f3215"
IMAGES = {
    "studio": "sha256:eea47e508c0e8da50dd1b3642e551c603dd2f0ac14601e9975bfbf7bb57419ba",
    "worker": "sha256:0b07b91fb43caf0cfd7db2bde60514b95ee4b5168ec599919f5e9488a6eacf13",
}
TAGS = {s: f"framepilot-{s}:fp060-review-{SOURCE[:8]}" for s in IMAGES}
REVIEW = ROOT / "tmp/fp060-auto-review-8l_szm2b"
ORIGIN = "http://127.0.0.1:3000"
DB = "framepilot-db-1"
ROLE = "framepilot"
KNOWN_HIGH = {"CVE-2026-116741", "CVE-2026-117610", "CVE-2026-118370",
              "CVE-2026-137992", "CVE-2026-141595", "CVE-2026-141596", "CVE-2026-148636"}
# Exact reviewed rule/package pairs, not a generic CVE bypass. Scores and
# fixed-version status must still match the reviewed Docker Scout evidence.
FFMPEG_HIGH = {"CVE-2026-" + n for n in (
    "151019","151021","151025","151029","151034","151035","151036","151040","151041","151042")}
REVIEWED_RULES = {cve: ("ffmpeg", "7:7.1.6-0+deb13u1", "7.3") for cve in FFMPEG_HIGH}
REVIEWED_RULES.update({
    "CVE-2026-148636": ("perl", "5.40.1-6+deb13u1", "7.5"),
    "CVE-2026-116741": ("speex", "1.2.1-3", "8.3"),
    **{cve: ("expat", "2.9.0-1~deb13u1", "8.2") for cve in (
        "CVE-2026-117610","CVE-2026-118370","CVE-2026-141596")},
    **{cve: ("expat", "2.9.0-1~deb13u1", "8.7") for cve in (
        "CVE-2026-137992","CVE-2026-141595")},
})
LOCAL = {"FRAMEPILOT_ENABLE_HOSTED_GENERATION": "0",
         "FRAMEPILOT_ENABLE_HOSTED_RECOVERY": "0",
         "FRAMEPILOT_ALLOW_REMOTE_OLLAMA": "0", "AI_GATEWAY_API_KEY": ""}
FLAG = {"FRAMEPILOT_ENABLE_CREATOR_WORKFLOW": "1"}


def info(name):
    return json.loads(run("docker", "inspect", name))[0]


def environment(obj):
    return dict(entry.split("=", 1) for entry in obj["Config"]["Env"])


def snapshot():
    return {s: {k: obj[k] for k in ("Id", "Image", "Mounts")}
            for s in ("db", *IMAGES)
            for obj in [info("framepilot-" + s + "-1")]}


def sql(database, query):
    require(re.fullmatch(r"[a-z][a-z0-9_]{0,62}", database), "Unsafe database identifier")
    return run("docker", "exec", DB, "psql", "-X", "-qAt", "-U", ROLE,
               "-d", database, "-v", "ON_ERROR_STOP=1", "-c", query, timeout=180)


def inventory(database):
    require(sql(database, "SELECT current_database() || '|' || current_user") ==
            database + "|" + ROLE, "Unexpected database identity")
    tables = json.loads(sql(database,
        "SELECT json_agg(tablename ORDER BY tablename) FROM pg_tables WHERE schemaname='public'"))
    require(tables and all(re.fullmatch(r"[a-z][a-z0-9_]*", x) for x in tables), "Unexpected table")
    statements = ["BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY", "SET LOCAL TIME ZONE 'UTC'"]
    for name in tables:
        statements.append(
            f"SELECT json_build_object('table','{name}','rows',count(*),'sha256',"
            "encode(sha256(convert_to(coalesce(string_agg(row_to_json(t)::text,"
            "chr(10) ORDER BY row_to_json(t)::text COLLATE \"C\"),''),'UTF8')),'hex')) "
            f"FROM public.{name} t")
    statements.append("COMMIT")
    rows = [json.loads(line) for line in sql(database, "; ".join(statements)).splitlines()]
    require(len(rows) == len(tables), "Incomplete table inventory")
    sequences = json.loads(sql(database,
        "SELECT coalesce(json_agg(row_to_json(s) ORDER BY sequencename),'[]'::json) "
        "FROM pg_sequences s WHERE schemaname='public'"))
    for seq in sequences:
        name = seq["sequencename"]
        require(re.fullmatch(r"[a-z][a-z0-9_]*", name), "Unexpected sequence")
        seq["state"] = json.loads(sql(database,
            f"SELECT json_build_object('last',last_value,'called',is_called) FROM public.{name}"))
    ledger = json.loads(sql(database,
        "SELECT json_agg(row_to_json(t) ORDER BY version) FROM framepilot_migrations t"))
    return {"tables": {row["table"]: row for row in rows},
            "sequences": sequences, "ledger": ledger}


def idle(database, exclusive=False):
    require(sql(database, "SELECT count(*) FROM jobs WHERE status IN ('queued','running')") == "0",
            "Queued or running jobs; close Studio and finish jobs before activation")
    if exclusive:
        require(sql(database, "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() "
                    "AND backend_type='client backend' AND pid<>pg_backend_pid()") == "0",
                "Another database client is present")


def oids():
    return json.loads(sql("postgres", "SELECT json_object_agg(datname,oid::int) FROM pg_database"))


def database_metadata(database):
    require(re.fullmatch(r"[a-z][a-z0-9_]{0,62}", database), "Unsafe database identifier")
    return json.loads(sql("postgres",
        "SELECT (to_jsonb(d)-'oid'-'datname'-'datfrozenxid'-'datminmxid') "
        "|| jsonb_build_object('owner',pg_get_userbyid(datdba)) "
        "FROM pg_database d WHERE datname='" + database + "'"))


def compose(command, *args, timeout=240, env=None):
    result = subprocess.run([*command, *args], cwd=ROOT, env=env,
                            stdin=subprocess.DEVNULL, capture_output=True, timeout=timeout)
    require(result.returncode == 0, "Compose operation failed: " + args[0])
    return result.stdout.decode()


def verify_archive(path, expected):
    # Stream verification, without an extra on-disk copy of all media.
    import hashlib
    seen = set()
    with tarfile.open(path, "r:gz") as archive:
        for member in archive:
            require(member.name in expected and member.name not in seen, "Unexpected media archive entry")
            entry = expected[member.name]
            if entry.get("directory"):
                require(member.isdir(), "Invalid archive directory")
            else:
                require(member.isfile() and member.size == entry["sizeBytes"], "Invalid archive file")
                with archive.extractfile(member) as content:
                    require(hashlib.file_digest(content, "sha256").hexdigest() == entry["sha256"],
                            "Archived media digest mismatch")
            seen.add(member.name)
    require(seen == set(expected), "Incomplete media archive")


def verify_ledger(before, after):
    expected = []
    for version in range(1, 26):
        files = list((ROOT / "packages/storage/migrations").glob(f"{version:03d}_*.sql"))
        require(len(files) == 1, "Migration identity mismatch")
        expected.append({"version": version, "sha256": digest(files[0])})
    normalized = lambda rows: [{k: row[k] for k in ("version", "sha256")} for row in rows]
    require(len(before) == 23 and normalized(before) == expected[:23],
            "Unexpected live migration ledger (expected 1–23)")
    require(after[:23] == before and normalized(after) == expected,
            "Migrated ledger mismatch")


def reviewed_security_rules(path):
    data = json.loads(path.read_text())
    require(data.get("version") == "2.1.0" and data.get("runs"), "Invalid security evidence")
    observed = {}
    for entry in data["runs"]:
        rules = {rule["id"]: rule for rule in entry["tool"]["driver"]["rules"]}
        for result in entry.get("results", []):
            cve = result["ruleId"]
            require(cve in REVIEWED_RULES and cve not in observed,
                    "Unknown or duplicate reviewed security finding")
            package, version, score = REVIEWED_RULES[cve]
            properties = rules[cve]["properties"]
            expected_purl = ("pkg:deb/debian/" + package + "@" + quote(version, safe="")
                             + "?os_distro=trixie&os_name=debian&os_version=13")
            require(properties["purls"] == [expected_purl] and
                    properties["fixed_version"] == "not fixed" and
                    properties["cvssV3_severity"] == "HIGH" and
                    str(properties["security-severity"]) == score,
                    "Reviewed vulnerability package, fix or severity changed: " + cve)
            observed[cve] = {"package": package, "version": version, "score": score}
    return observed


def source_package_versions(command):
    output = run(*command, "dpkg-query", "-W", "-f=${source:Package}\t${source:Version}\n")
    inventory = {}
    for line in output.splitlines():
        package, version = line.split("\t", 1)
        if package in {value[0] for value in REVIEWED_RULES.values()}:
            inventory.setdefault(package, set()).add(version)
    return {package: sorted(versions) for package,versions in inventory.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--activate-local-ui", action="store_true", required=True)
    parser.add_argument("--activate-qualified-baseline", action="store_true",
                        help="Activate the previously qualified exact images while the separately staged brand source remains unqualified; no newer runtime code is deployed.")
    parser.add_argument("--accept-known-local-high", action="store_true",
                        help="Accept only the previously documented local-only high CVEs, no new or fixable high/critical findings.")
    parser.add_argument("--accept-reviewed-local-high", action="store_true",
                        help="Explicitly accept only the 17 reviewed high findings for these exact local images, trusted media only, review by 2027-01-05.")
    args = parser.parse_args()
    require(not (args.accept_known_local_high and args.accept_reviewed_local_high),
            "Use only one explicit security exception option")
    require(date.today() < date(2027, 1, 5), "Security exception requires reassessment")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not any(os.environ.get(k) for k in ("DOCKER_HOST", "DOCKER_CONTEXT", "COMPOSE_FILE",
                     "COMPOSE_ENV_FILES", "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES")),
            "Expected local Docker Desktop and explicit existing Compose configuration")
    require(run("git", "branch", "--show-current") == "main" and not run("git", "status", "--porcelain")
            and run("git", "rev-parse", "HEAD") == run("git", "rev-parse", "origin/main"),
            "Expected clean synchronized main")
    runtime_paths = ("apps", "packages", "examples", "Dockerfile", "compose.yaml",
                     ".dockerignore", ".npmrc", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml")
    changes = run("git", "diff", "--name-only", SOURCE, "HEAD", "--", *runtime_paths)
    if changes:
        require(args.activate_qualified_baseline and
                not run("git", "diff", "--name-only", STAGED_BRAND_SOURCE, "HEAD", "--", *runtime_paths)
                and not run("git", "diff", "--name-only", SOURCE, "HEAD", "--",
                            "packages/storage/migrations", "examples", "Dockerfile", "compose.yaml",
                            ".dockerignore", ".npmrc", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml"),
                "Runtime differs from qualified candidate or exact staged source")
        print("Deploying earlier qualified b929669b images only; staged brand integration is NOT deployed.", flush=True)
    require(run("git", "rev-parse", "fp060-technical-accepted-2026-12-14^{commit}") ==
            "467cd3e119130ae9e0e967a603ef3640bcef19ac", "Technical baseline changed")
    r.build.resources(25)
    require(json.loads((REVIEW / "candidate-images.json").read_text()) == IMAGES and
            json.loads((REVIEW / "candidate-source.json").read_text())["imageSource"] == SOURCE,
            "Qualified image receipt mismatch")
    result = json.loads((REVIEW / "video-results.json").read_text())["psychology"]
    require(result["passed"] and result["scenes"] == 6 and result["executionBindings"] == 0,
            "Missing actual storybook export acceptance")
    require((REVIEW / "production-before.txt").read_bytes() == (REVIEW / "production-after.txt").read_bytes(),
            "Isolated production preservation receipt mismatch")
    for service, image in IMAGES.items():
        candidate = r.build.inspect(TAGS[service])
        require(candidate["Id"] == image and candidate["Architecture"] == "arm64"
                and candidate["Config"]["User"] == "node"
                and candidate["Config"]["Labels"]["org.opencontainers.image.revision"] == SOURCE,
                "Candidate image identity mismatch")
        r.build.probe(TAGS[service], json.loads((REVIEW / "source-hashes.json").read_text()))
    old = {s: info("framepilot-" + s + "-1") for s in ("db", *IMAGES)}
    before = snapshot()
    require(all(obj["State"]["Running"] for obj in old.values()), "Expected running original services")
    require(old["db"]["State"]["Health"]["Status"] == "healthy" and
            old["db"]["HostConfig"]["PortBindings"] == {"5432/tcp":[{"HostIp":"127.0.0.1","HostPort":"5433"}]} and
            len(old["db"]["Mounts"]) == 1 and
            old["db"]["Mounts"][0]["Name"] == "framepilot_postgres_data", "Unexpected database volume")
    networks = set(old["db"]["NetworkSettings"]["Networks"])
    require(len(networks) == 1 and all(set(obj["NetworkSettings"]["Networks"]) == networks
                for obj in old.values()), "Unexpected runtime network")
    network = next(iter(networks))
    net = json.loads(run("docker", "network", "inspect", network))[0]
    require(net["Labels"].get("com.docker.compose.project") == "framepilot" and
            set(net["Containers"]) == {obj["Id"] for obj in old.values()} and
            "db" in old["db"]["NetworkSettings"]["Networks"][network]["Aliases"], "Unsafe network membership")
    originals = {s: environment(old[s]) for s in IMAGES}
    for s in IMAGES:
        require(old[s]["Config"]["User"] == "node" and not old[s]["HostConfig"]["Privileged"]
                and old[s]["HostConfig"]["Init"]
                and old[s]["Config"]["Labels"].get("com.docker.compose.project") == "framepilot"
                and old[s]["Config"]["Labels"].get("com.docker.compose.service") == s,
                "Unexpected application runtime")
        require(all(originals[s].get(k, "0" if v == "0" else "") == v for k,v in LOCAL.items())
                and originals[s]["OLLAMA_MODEL"] == "gemma4:12b"
                and originals[s]["OLLAMA_BASE_URL"] == "http://host.docker.internal:11434"
                and originals[s]["FRAMEPILOT_DATA_DIR"] == "/app/data"
                and originals[s]["FRAMEPILOT_INFERENCE_CONCURRENCY"] ==
                    originals[s]["FRAMEPILOT_RENDER_CONCURRENCY"] == "1", "Unexpected provider/runtime policy")
    require(old["studio"]["HostConfig"]["PortBindings"] ==
            {"3000/tcp": [{"HostIp": "127.0.0.1", "HostPort": "3000"}]}
            and not old["worker"]["HostConfig"]["PortBindings"], "Unexpected app ports")
    url = originals["worker"]["DATABASE_URL"]
    endpoint = urlsplit(url)
    require(url == originals["studio"]["DATABASE_URL"] and endpoint.scheme == "postgresql"
            and endpoint.hostname == "db" and endpoint.port == 5432
            and endpoint.username == ROLE and endpoint.password and endpoint.path == "/" + ROLE
            and not endpoint.query and not endpoint.fragment, "Unexpected database endpoint")
    paths = old["studio"]["Config"]["Labels"]["com.docker.compose.project.config_files"].split(",")
    require(paths == old["worker"]["Config"]["Labels"]["com.docker.compose.project.config_files"].split(",")
            and paths and all(Path(x).is_absolute() and Path(x).is_file() and
                Path(x).resolve().is_relative_to(ROOT) for x in paths), "Existing Compose file identity mismatch")
    base = ["docker", "compose", "--project-name", "framepilot", "--project-directory", str(ROOT),
            "--env-file", str(ROOT / ".env"), "--profile", "app", "--profile", "worker"]
    for file in paths:
        base += ["-f", file]
    compose_env = dict(os.environ)
    # Preserve the prior local-only environment even if the historical overlay
    # originally required interpolation. No secrets written into evidence.
    if originals["worker"].get("AI_GATEWAY_API_KEY"):
        compose_env["AI_GATEWAY_API_KEY"] = originals["worker"]["AI_GATEWAY_API_KEY"]
    config = json.loads(compose(base, "config", "--format", "json", env=compose_env))["services"]
    require(set(config) == {"db", *IMAGES}, "Unexpected Compose services")
    for s in IMAGES:
        require(all(originals[s].get(k) == str(v) for k,v in config[s]["environment"].items()),
                "Existing Compose environment differs; do not override it")
    media = ROOT / "data"
    require(not (media / ".native-illustration.lock").exists(), "Native writer lock present")
    idle(ROLE)
    old_ledger = r.ledger(DB, ROLE)
    require([row["version"] for row in old_ledger] == list(range(1,24)),
            "Unexpected active schema; no automatic repeat activation")
    nonce = secrets.token_hex(6)
    shadow = "fp_creator_shadow_" + nonce
    previous = "fp_creator_previous_" + nonce
    failed = "fp_creator_failed_" + nonce
    initial_oids = oids()
    require(not set((shadow, previous, failed)) & set(initial_oids), "Database name collision")
    require(sql("postgres", f"SELECT count(*) FROM pg_db_role_setting WHERE setdatabase={initial_oids[ROLE]}") == "0",
            "Database-specific role settings need review")
    original_metadata = database_metadata(ROLE)
    require(original_metadata["owner"] == ROLE and original_metadata["datacl"] is None
            and original_metadata["datallowconn"] and not original_metadata["datistemplate"],
            "Custom database ownership or privileges need review")
    backup_root = ROOT / "backups"
    require(backup_root.is_dir() and not backup_root.is_symlink(), "Missing private backup root")
    out = Path(tempfile.mkdtemp(prefix="creator-local-activation-", dir=backup_root))
    print("Activation evidence:", out, flush=True)
    save(out / "original-runtime.json", before)
    # Exact-image security check before stopping any application.
    p.CANDIDATES, p.TAGS = IMAGES, TAGS
    security = p.security_scan(out)
    allowed = set(REVIEWED_RULES) if args.accept_reviewed_local_high else KNOWN_HIGH
    accepted = {}
    for service, findings in security["candidates"].items():
        high = findings["high-critical"]
        require(findings["imageId"] == IMAGES[service] and
                findings["critical"]["totalRecords"] == 0 and
                findings["fixable-high-critical"]["totalRecords"] == 0 and
                set(high["ruleIds"]) <= allowed and set(high["cveIds"]) <= allowed,
                "New, fixable or critical security finding; activation held")
        require(high["totalRecords"] == 0 or
                ((args.accept_known_local_high or args.accept_reviewed_local_high) and high["cveIds"]),
                "Residual high findings require explicit security risk acceptance")
        if args.accept_reviewed_local_high:
            observed = reviewed_security_rules(out / (service + "-high-critical.sarif"))
            require(set(observed) == set(high["ruleIds"]) == set(high["cveIds"]) and
                    len(observed) == high["totalRecords"], "Security record identity mismatch")
            expected = {package: [version] for package,version,score in REVIEWED_RULES.values()}
            current = source_package_versions(["docker", "exec", old[service]["Id"]])
            candidate = source_package_versions(["docker", "run", "--rm", "--pull=never",
                "--network", "none", "--read-only", "--entrypoint", "/usr/bin/env", IMAGES[service]])
            require(current == candidate == expected, "Reviewed source package inventory changed")
            accepted[service] = {"imageId": IMAGES[service], "findings": observed,
                                 "sourcePackages": current}
    if args.accept_reviewed_local_high:
        save(out / "reviewed-local-risk-acceptance.json", {
            "explicitOperatorFlag": "--accept-reviewed-local-high",
            "scope": "exact private local images, trusted media only; no public hosting or distribution",
            "reviewBy": "2027-01-05",
            "candidates": accepted,
            "originalSecurityScanRetained": True,
        })
        print("Exact reviewed local risk exception recorded; vulnerabilities remain unresolved.", flush=True)
    # Keep both the original image references and full existing configuration.
    rollback_tags = {s: f"framepilot-{s}:creator-rollback-{nonce}" for s in IMAGES}
    for s in IMAGES:
        run("docker", "image", "tag", old[s]["Image"], rollback_tags[s])
        require(r.build.inspect(rollback_tags[s])["Id"] == old[s]["Image"], "Rollback image mismatch")
    for file in paths + [str(ROOT / ".env")]:
        require(Path(file).is_file(), "Missing deployment configuration")
    save(out / "configuration-hashes.json", {file:digest(Path(file)) for file in paths + [str(ROOT / ".env")]})
    overlay = out / "creator.compose.json"
    rollback_overlay = out / "rollback.compose.json"
    save(overlay, {"services": {s: {"image": TAGS[s], "environment": FLAG} for s in IMAGES}})
    save(rollback_overlay, {"services": {s: {"image": rollback_tags[s]} for s in IMAGES}})
    command = base + ["-f", str(overlay)]
    rollback_command = base + ["-f", str(rollback_overlay)]
    updated = json.loads(compose(command, "config", "--format", "json", env=compose_env))["services"]
    for s in IMAGES:
        want = dict(config[s])
        want["image"] = TAGS[s]
        want["environment"] = dict(want["environment"], **FLAG)
        require(updated[s] == want, "Unexpected Compose configuration change")
    require(updated["db"] == config["db"], "Database Compose configuration changed")
    save(out / "rollback-plan.json", {"originalDatabase": ROLE, "retainedOriginalName": previous,
         "shadow": shadow, "failedCandidateName": failed, "originalOid": initial_oids[ROLE],
         "rollbackTags": rollback_tags, "composeFiles": paths, "activationOverlay": str(overlay),
         "rollbackOverlay": str(rollback_overlay)})
    ids = r.inventory_ids(DB, ROLE)
    history = r.historical(ORIGIN, ids, media)
    require(r.inventory_ids(DB, ROLE) == ids, "Historical record set changed before maintenance")
    save(out / "historical-before.json", history)
    require(snapshot() == before and all(digest(Path(file)) == sha for file,sha in
            json.loads((out / "configuration-hashes.json").read_text()).items()),
            "Runtime or configuration changed before maintenance")
    phase = "preflight"
    swapped = False
    maintenance = False
    success = False
    baseline = None
    upgraded = None
    files = None

    def checkpoint(value):
        nonlocal phase
        phase = value
        save(out / "phase.next", {"phase": value, "databases": oids()})
        (out / "phase.next").replace(out / "phase.json")
        print("Phase:", value, flush=True)

    def stop_apps():
        for s in IMAGES:
            obj = info("framepilot-" + s + "-1")
            require(obj["Image"] in {old[s]["Image"], IMAGES[s]} and
                    obj["Config"]["Labels"].get("com.docker.compose.service") == s,
                    "Refusing unexpected application")
            if obj["State"]["Running"]:
                run("docker", "stop", "--time", "45", obj["Id"], timeout=75)

    def deploy(cmd, images, activate):
        compose(cmd, "up", "-d", "--no-deps", "--no-build", "--pull", "never",
                "--force-recreate", "studio", "worker", env=compose_env)
        for s in IMAGES:
            obj = info("framepilot-" + s + "-1")
            require(obj["Image"] == images[s] and obj["State"]["Running"] and
                    set(obj["NetworkSettings"]["Networks"]) == networks and
                    sorted(obj["Mounts"], key=lambda m:m["Destination"]) ==
                    sorted(old[s]["Mounts"], key=lambda m:m["Destination"]), "Runtime image or mounts changed")
            for key in ("Init","Memory","ShmSize","PortBindings","LogConfig","SecurityOpt",
                        "Privileged","ReadonlyRootfs","CapAdd","CapDrop","RestartPolicy","NetworkMode"):
                require(obj["HostConfig"].get(key) == old[s]["HostConfig"].get(key),
                        "Runtime safeguard changed: " + key)
            want = dict(originals[s], **(FLAG if activate else {}))
            actual = environment(obj)
            require(all(actual.get(k) == v for k,v in want.items()
                if k.startswith(("FRAMEPILOT_", "OLLAMA_", "FP_NATIVE_")) or
                k in ("DATABASE_URL","AI_GATEWAY_API_KEY")), "Runtime environment changed")
        r.wait_studio(info("framepilot-studio-1")["Id"], ORIGIN)
        deadline = time.monotonic() + 120
        while True:
            s,w = info("framepilot-studio-1"), info("framepilot-worker-1")
            require(s["State"]["Running"] and w["State"]["Running"], "Application stopped")
            if s["State"].get("Health", {}).get("Status") == "healthy" and \
                    "Workflow worker ready." in run("docker", "logs", w["Id"]):
                break
            require(time.monotonic() < deadline, "Application readiness timed out")
            time.sleep(2)

    try:
        # Only the two application containers stop. PostgreSQL/volume stays.
        r.build.resources(25)
        require(snapshot() == before and all(info("framepilot-" + s + "-1")["State"]["Running"]
                for s in ("db", *IMAGES)), "Runtime changed during preflight")
        idle(ROLE)
        maintenance = True
        checkpoint("maintenance")
        stop_apps()
        idle(ROLE, True)
        baseline = inventory(ROLE)
        require(baseline["ledger"] == old_ledger and r.inventory_ids(DB, ROLE) == ids,
                "Live schema or historical records changed")
        files = r.media_inventory(media)
        media_bytes = sum(x.get("sizeBytes",0) for x in files.values())
        db_bytes = int(sql(ROLE, "SELECT pg_database_size(current_database())"))
        require(shutil.disk_usage(ROOT).free >= 20*2**30 + media_bytes + 3*db_bytes,
                "Insufficient space for backup and retained database")
        save(out / "database-before.json", baseline)
        save(out / "media-inventory.json", files)
        dump = out / "database.dump"
        with dump.open("xb") as stream:
            subprocess.run(["docker","exec",DB,"pg_dump","--format=custom","--no-password",
                            "-U",ROLE,"-d",ROLE], stdout=stream, check=True, timeout=300)
        require(dump.stat().st_size > 0, "Database archive empty")
        r.create_archive(media, out / "media.tar.gz", files)
        verify_archive(out / "media.tar.gz", files)
        archive_hashes = {name:digest(out/name) for name in ("database.dump","media.tar.gz")}
        save(out / "backup-fingerprints.json", archive_hashes)
        require(inventory(ROLE) == baseline and r.media_inventory(media) == files,
                "Historical data changed during backup")
        checkpoint("restore-shadow")
        sql("postgres", f'CREATE DATABASE "{shadow}" TEMPLATE template0 OWNER "{ROLE}"')
        with dump.open("rb") as stream:
            subprocess.run(["docker","exec","-i",DB,"pg_restore","--single-transaction","--exit-on-error",
                            "-U",ROLE,"-d",shadow], stdin=stream, check=True, timeout=300)
        require(inventory(shadow) == baseline and database_metadata(shadow) == original_metadata,
                "Restored database or database metadata differs")
        print("Fresh database and media backup: VERIFIED", flush=True)
        checkpoint("migrate-shadow")
        shadow_url = urlunsplit(endpoint._replace(path="/" + shadow))
        with (out / "migration.log").open("w") as log:
            migrated = subprocess.run(["docker","run","--rm","--pull=never","--network",network,
                "--entrypoint","node","-w","/app/packages/storage","--env","DATABASE_URL",
                IMAGES["worker"],"--import","tsx","src/cli.ts","migrate"],
                env=dict(os.environ,DATABASE_URL=shadow_url),stdout=log,stderr=subprocess.STDOUT,timeout=180)
        require(migrated.returncode == 0, "Shadow migration failed")
        upgraded = inventory(shadow)
        verify_ledger(baseline["ledger"], upgraded["ledger"])
        require(upgraded["sequences"] == baseline["sequences"] and
                all(upgraded["tables"].get(k)==v for k,v in baseline["tables"].items()
                    if k!="framepilot_migrations") and
                set(upgraded["tables"])-set(baseline["tables"]) ==
                {"creator_channels","creator_channel_themes","creator_channel_projects","creator_native_project_themes"}
                and all(upgraded["tables"][k]["rows"]==0 for k in set(upgraded["tables"])-set(baseline["tables"])),
                "Migration changed historical data")
        save(out / "database-migrated.json", upgraded)
        require(inventory(ROLE) == baseline and database_metadata(ROLE) == original_metadata
                and r.media_inventory(media) == files, "Original data changed")
        idle(ROLE, True)
        idle(shadow, True)
        require(all(digest(Path(file)) == sha for file,sha in
            json.loads((out / "configuration-hashes.json").read_text()).items()),
            "Deployment configuration changed during maintenance")
        require(shutil.disk_usage(ROOT).free >= 20*2**30, "Storage floor reached; activation held")
        checkpoint("atomic-database-swap")
        sql("postgres", f'BEGIN; ALTER DATABASE "{ROLE}" RENAME TO "{previous}"; '
                        f'ALTER DATABASE "{shadow}" RENAME TO "{ROLE}"; COMMIT;')
        swapped = True
        require(oids()[previous] == initial_oids[ROLE] and inventory(ROLE) == upgraded
                and database_metadata(ROLE) == original_metadata,
                "Database swap mismatch")
        checkpoint("activate-applications")
        deploy(command, IMAGES, True)
        checkpoint("verify-active-ui")
        for path in ("/channels","/standalone","/channels/native-themes","/projects/new?savedTheme=1"):
            with r.request(ORIGIN, path) as response:
                html = response.read().decode()
                require("Standalone videos" in html and "Channels" in html, "New navigation missing")
        for path in ("/api/v1/creator-channels","/api/v1/creator-native-themes","/api/v1/creator-standalone-projects"):
            with r.request(ORIGIN,path) as response:
                require(isinstance(json.load(response),dict), "New API response invalid")
        with r.request(ORIGIN,"/api/health") as response:
            health = json.load(response)
        require(health["status"] in ("healthy","ok","degraded") and
                health["limits"]["inferenceConcurrency"] == health["limits"]["renderConcurrency"] == 1 and
                all(x["status"]=="ok" or (x["id"]=="storage" and x["status"]=="warning") for x in health["checks"]),
                "Active health check failed")
        save(out / "health-after.json", health)
        for path in ("/api/health","/api/v1/creator-channels"):
            with r.request(ORIGIN,path,403,{"Origin":"http://evil.example"}):
                pass
        p.compare_existing(history, r.historical(ORIGIN, ids, media))
        require(inventory(ROLE) == upgraded and inventory(previous) == baseline and
                r.media_inventory(media) == files and snapshot()["db"] == before["db"] and
                info(DB)["State"]["Running"] and database_metadata(ROLE) == original_metadata and
                all(digest(out/k)==v for k,v in archive_hashes.items()), "Historical preservation check failed")
        save(out / "active-runtime.json", snapshot())
        checkpoint("accepted")
        save(out / "activation-summary.json", {
            "localOnly": True, "migrationsApplied": [24,25],
            "verifiedHistoricalProjects": len(ids["projects"]),
            "verifiedHistoricalRevisions": len(ids["revisions"]),
            "verifiedHistoricalExports": len(ids["exports"]),
            "verifiedHistoricalFiles": history["verifiedFiles"],
            "originalDatabase": previous, "originalDatabaseOid": initial_oids[ROLE],
            "rollbackTags": rollback_tags, "creatorWorkflowEnabled": True,
            "knownHighRiskExplicitlyAccepted": args.accept_known_local_high or args.accept_reviewed_local_high,
            "reviewedLocalHighRiskExplicitlyAccepted": args.accept_reviewed_local_high,
        })
        success = True
    except BaseException as error:
        print("Activation stopped:", str(error) if isinstance(error,RuntimeError) else type(error).__name__, flush=True)
        if maintenance:
            try:
                stop_apps()
                # Roll back only if no new user/job/media writes are present.
                # Always retain both databases; never drop/overwrite one.
                current = oids()
                if current.get(previous) == initial_oids[ROLE]:
                    require(upgraded is not None and inventory(ROLE) == upgraded and
                            inventory(previous) == baseline and r.media_inventory(media) == files,
                            "New data or uncertain state; automatic rollback refused")
                    idle(ROLE, True)
                    idle(previous, True)
                    sql("postgres", f'BEGIN; ALTER DATABASE "{ROLE}" RENAME TO "{failed}"; '
                                    f'ALTER DATABASE "{previous}" RENAME TO "{ROLE}"; COMMIT;')
                    require(oids()[ROLE] == initial_oids[ROLE] and inventory(ROLE) == baseline,
                            "Rollback database mismatch")
                    deploy(rollback_command, {s:old[s]["Image"] for s in IMAGES}, False)
                elif current.get(ROLE) == initial_oids[ROLE]:
                    for s in IMAGES:
                        run("docker","start",old[s]["Id"])
                    r.wait_studio(old["studio"]["Id"],ORIGIN)
                else:
                    raise RuntimeError("Unknown database identity; manual recovery required")
                checkpoint("original-restored")
                print("Original applications and database restored; candidate retained.", flush=True)
            except BaseException:
                print("Automatic recovery refused or failed. Retain all data; inspect rollback-plan.json and phase.json.", flush=True)
        raise
    finally:
        save(out / "activation-report.json", {"passed":success,"phase":phase,"source":SOURCE,
             "candidateImages":IMAGES,"databaseSwapPerformed":swapped,"originalDatabaseRetained":success,
             "qualifiedBaselineOnly":args.activate_qualified_baseline,
             "productionActivationPassed":success,"newInferenceRequests":0,
             "editorialApproval":False,"overlay":str(overlay),"backup":str(out)})
        print("Evidence:",out,flush=True)
    print("CREATOR STUDIO LOCAL UI ACTIVATED — historical database and exports preserved.",flush=True)
    print("Channels: " + ORIGIN + "/channels",flush=True)


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
