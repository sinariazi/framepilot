#!/usr/bin/env python3
"""Explicit additive local schema maintenance (026–029); no image rebuild. 029 is native-only."""
import argparse
import importlib.util
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import tempfile

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "local_activation_helpers", ROOT / "scripts/creator-local-activate.py")
a = importlib.util.module_from_spec(spec)
spec.loader.exec_module(a)
run, require, save, digest = a.run, a.require, a.save, a.digest
DB, ROLE = a.DB, a.ROLE
SERVICES = ("studio", "worker")

MIGRATE = """
import assert from "node:assert/strict";
import { loadRuntimeConfig } from "@framepilot/runtime";
import { createPool, migrate } from "./src/index.ts";
const [name,port,oid,targetText] = process.argv.slice(1);
const target=Number(targetText);
assert.ok([26,27,28,29].includes(target));
assert.match(name,/^(framepilot|fp_style_shadow_[a-f0-9]{12})$/);
const url = new URL(loadRuntimeConfig().databaseUrl);
assert.ok(["localhost","127.0.0.1","[::1]"].includes(url.hostname));
assert.equal(url.port,port);
assert.equal(url.pathname,"/framepilot");
assert.equal(url.username,"framepilot");
assert.equal(url.search+url.hash,"");
url.pathname="/"+name;
const pool=createPool(url.toString());
try {
 const result=await pool.query("SELECT current_database() AS name,current_user AS role,(SELECT oid::text FROM pg_database WHERE datname=current_database()) AS oid");
 assert.deepEqual(result.rows,[{name,role:"framepilot",oid}]);
 const ledger=(await pool.query("SELECT version FROM framepilot_migrations ORDER BY version")).rows;
 assert.deepEqual(ledger.map(r=>r.version),Array.from({length:target-1},(_,i)=>i+1));
 assert.deepEqual(await migrate(pool),[target]);
 assert.deepEqual(await migrate(pool),[]);
 console.log("Migration "+target+" committed; second invocation no-op.");
} finally { await pool.end(); }
"""


def ledger_expected(target):
    paths = sorted((ROOT / "packages/storage/migrations").glob("[0-9][0-9][0-9]_*.sql"))
    require([int(p.name[:3]) for p in paths] == list(range(1,target+1)),
            "Unexpected migration roster")
    return [{"version": int(p.name[:3]), "sha256": digest(p)} for p in paths]


def normalized(rows):
    return [{k: row[k] for k in ("version", "sha256")} for row in rows]


def verify_additive(before, after, expected, target):
    require(after["ledger"][:target-1] == before["ledger"]
            and normalized(after["ledger"]) == expected, "Ledger changed unexpectedly")
    if target == 29:
        require(set(after["tables"]) == set(before["tables"]), "Unexpected table roster")
    else:
        name = {26: "creator_channel_editorial_styles", 27: "project_trash", 28: "project_purge_receipts"}[target]
        require(set(after["tables"]) == set(before["tables"]) | {name}
                and after["tables"][name]["rows"] == 0, "Unexpected new table contents")
    for table, record in before["tables"].items():
        if table != "framepilot_migrations":
            require(after["tables"][table] == record, "Historical table changed: " + table)
    require(before["sequences"] == after["sequences"], "Sequence changed")


def migrate_exact(database, port, target):
    oid = str(a.oids()[database])
    subprocess.run(["pnpm", "--filter", "@framepilot/storage", "exec",
                    "node", "--import", "tsx", "--input-type=module", "-e", MIGRATE,
                    database, port, oid, str(target)], cwd=ROOT, timeout=180, check=True)


def install_native_qwen(qualification):
    # Explicit native maintenance. Do not start/stop applications automatically,
    # use stale app-image assumptions or target another database.
    target = 29
    require(run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain")
            and subprocess.run(["git", "merge-base", "--is-ancestor", "origin/main", "HEAD"],
                               cwd=ROOT, check=False).returncode == 0, "Expected clean non-divergent local main")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not any(os.environ.get(k) for k in ("DOCKER_HOST", "DOCKER_CONTEXT", "COMPOSE_FILE")),
            "Expected native Apple Silicon and local Docker Desktop")
    source = run("git", "rev-parse", "HEAD")
    qualification = qualification.resolve()
    require(qualification.parent == (ROOT / "tmp").resolve()
            and qualification.name.startswith("qwen-recovery-qualification-"), "Unexpected qualification directory")
    require(json.loads((qualification / "qualification-summary.json").read_text()) ==
            {"passed": True, "sourceRevision": source, "qwenUpgradeFrom28": True,
             "productionDatabaseNotTargeted": True}, "Run exact-source isolated Qwen qualification first")
    require((qualification / "production-before.txt").read_bytes() ==
            (qualification / "production-after.txt").read_bytes(), "Isolated database container identity changed")
    require(run("docker", "compose", "ps", "--status", "running", "--services") == "db",
            "Only PostgreSQL may be running in Compose")
    processes = run("ps", "-ax", "-o", "command=")
    require(not re.search(r"next dev|next-server|tsx(?:/dist/cli\.mjs)? src/index\.ts|tsx/dist/loader\.mjs src/index\.ts", processes),
            "Stop native Studio and Worker normally before migration")
    old = a.info(DB)
    require(old["State"]["Running"] and old["State"]["Health"]["Status"] == "healthy"
            and len(old["Mounts"]) == 1 and old["Mounts"][0]["Name"] == "framepilot_postgres_data",
            "Unexpected live database")
    bindings = old["HostConfig"]["PortBindings"]["5432/tcp"]
    require(len(bindings) == 1 and bindings[0]["HostIp"] == "127.0.0.1"
            and re.fullmatch(r"[0-9]+", bindings[0]["HostPort"]), "Unexpected database exposure")
    port = bindings[0]["HostPort"]
    a.idle(ROLE, True)
    expected = ledger_expected(target)
    baseline = a.inventory(ROLE)
    if normalized(baseline["ledger"]) == expected:
        print("Migration 029 already installed; no changes.")
        return
    require(normalized(baseline["ledger"]) == expected[:28], "Expected exact schema 28")
    db_size = int(a.sql(ROLE, "SELECT pg_database_size(current_database())"))
    require(shutil.disk_usage(ROOT).free >= 25*2**30 + 3*db_size, "Insufficient safe database scratch")
    require(not (ROOT / "data/.native-illustration.lock").exists(), "Native media writer active")
    backup = ROOT / "backups"
    require(backup.is_dir() and not backup.is_symlink(), "Missing private backup root")
    out = Path(tempfile.mkdtemp(prefix="schema-29-native-migration-", dir=backup))
    print("Migration evidence:", out, flush=True)
    save(out / "database-before.json", baseline)
    media = a.r.media_inventory(ROOT / "data")
    dump = out / "database.dump"
    with dump.open("xb") as stream:
        subprocess.run(["docker", "exec", DB, "pg_dump", "-Fc", "-U", ROLE, "-d", ROLE],
                       stdout=stream, timeout=300, check=True)
    require(dump.stat().st_size > 0, "Empty database backup")
    save(out / "backup-sha256.json", {"database.dump": digest(dump)})
    shadow = "fp_style_shadow_" + secrets.token_hex(6)
    require(shadow not in a.oids(), "Shadow database already exists")
    a.sql("postgres", f'CREATE DATABASE "{shadow}" TEMPLATE template0 OWNER "{ROLE}"')
    try:
        with dump.open("rb") as stream:
            subprocess.run(["docker", "exec", "-i", DB, "pg_restore", "--single-transaction",
                            "--exit-on-error", "-U", ROLE, "-d", shadow],
                           stdin=stream, timeout=300, check=True)
        require(a.inventory(shadow) == baseline, "Restored database differs")
        migrate_exact(shadow, port, target)
        upgraded = a.inventory(shadow)
        verify_additive(baseline, upgraded, expected, target)
        save(out / "shadow-upgraded.json", upgraded)
        require(a.inventory(ROLE) == baseline and a.r.media_inventory(ROOT / "data") == media,
                "Production changed during rehearsal")
        a.idle(ROLE, True)
        migrate_exact(ROLE, port, target)
        after = a.inventory(ROLE)
        verify_additive(baseline, after, expected, target)
        require(a.r.media_inventory(ROOT / "data") == media and a.info(DB)["Id"] == old["Id"],
                "Media or database runtime changed unexpectedly")
        save(out / "database-after.json", after)
    finally:
        a.sql("postgres", f'DROP DATABASE "{shadow}"')
    save(out / "migration-summary.json", {"passed": True, "sourceRevision": source,
         "migration": target, "oldTablesPreserved": True, "mediaPreserved": True,
         "databaseContainerReused": True, "newInferenceRequests": 0})
    print("SCHEMA 029 ACTIVE — native apps remain stopped; verify new runtime before starting production.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", required=True)
    parser.add_argument("--qualification", type=Path, required=True)
    parser.add_argument("--target", type=int, choices=(26,27,28,29), default=26)
    args = parser.parse_args()
    target = args.target
    if target == 29:
        install_native_qwen(args.qualification)
        return
    require(run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain")
            and run("git", "rev-parse", "HEAD") == run("git", "rev-parse", "origin/main"),
            "Expected clean synchronized main")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not any(os.environ.get(k) for k in ("DOCKER_HOST", "DOCKER_CONTEXT", "COMPOSE_FILE")),
            "Expected local Apple Silicon Docker Desktop")
    source = run("git", "rev-parse", "HEAD")
    qualification = args.qualification.resolve()
    require(qualification.parent == (ROOT / "tmp").resolve()
            and qualification.name.startswith("channel-style-qualification-"), "Unexpected qualification directory")
    result = json.loads((qualification / "qualification-summary.json").read_text())
    require(result == {"passed": True, "sourceRevision": source, "productionContainersUnchanged": True},
            "Run exact-source isolated qualification first")
    require(json.loads((qualification / "database-verification.json").read_text())["passed"] is True,
            "Missing database qualification")
    if target == 27:
        require(json.loads((qualification / "database-verification.json").read_text()).get("videoTrash") is True,
                "Missing video trash qualification")
    if target == 28:
        require(json.loads((qualification / "database-verification.json").read_text()).get("projectPurge") is True,
                "Missing isolated permanent-deletion qualification")
    expected = ledger_expected(target)
    before = a.snapshot()
    old = {s: a.info("framepilot-" + s + "-1") for s in ("db", *SERVICES)}
    require(all(obj["State"]["Running"] for obj in old.values())
            and old["db"]["State"]["Health"]["Status"] == "healthy"
            and len(old["db"]["Mounts"]) == 1
            and old["db"]["Mounts"][0]["Name"] == "framepilot_postgres_data", "Unexpected live stack")
    for service in SERVICES:
        labels = old[service]["Config"]["Labels"]
        require(labels.get("com.docker.compose.project") == "framepilot"
                and labels.get("com.docker.compose.service") == service, "Unexpected app container")
    bindings = old["db"]["HostConfig"]["PortBindings"]["5432/tcp"]
    require(len(bindings) == 1 and bindings[0]["HostIp"] == "127.0.0.1"
            and re.fullmatch(r"[0-9]+", bindings[0]["HostPort"]), "Unexpected database exposure")
    port = bindings[0]["HostPort"]
    a.idle(ROLE)
    ledger = a.inventory(ROLE)["ledger"]
    if normalized(ledger) == expected:
        print(f"Migration {target:03d} already installed; no changes.")
        return
    require(normalized(ledger) == expected[:target-1], f"Expected exact schema {target-1}")
    a.r.build.resources(25)
    require(not (ROOT / "data/.native-illustration.lock").exists(), "Native media writer active")
    db_size = int(a.sql(ROLE, "SELECT pg_database_size(current_database())"))
    require(shutil.disk_usage(ROOT).free >= 20*2**30 + 3*db_size, "Insufficient safe database scratch")
    backup = ROOT / "backups"
    require(backup.is_dir() and not backup.is_symlink(), "Missing private backup root")
    out = Path(tempfile.mkdtemp(prefix=f"schema-{target}-migration-", dir=backup))
    print("Migration evidence:", out, flush=True)
    save(out / "original-runtime.json", before)
    shadow = "fp_style_shadow_" + secrets.token_hex(6)
    require(shadow not in a.oids(), "Shadow database already exists")
    baseline = None
    live_attempted = False
    verified = False
    shadow_created = False
    stopped = []
    try:
        # Same exact containers are stopped/start again, never replaced.
        for service in SERVICES:
            stopped.append(service)
            run("docker", "stop", "--time", "45", old[service]["Id"], timeout=75)
        a.idle(ROLE, True)
        baseline = a.inventory(ROLE)
        require(normalized(baseline["ledger"]) == expected[:target-1], "Live ledger changed")
        save(out / "database-before.json", baseline)
        media = a.r.media_inventory(ROOT / "data")
        dump = out / "database.dump"
        with dump.open("xb") as stream:
            subprocess.run(["docker", "exec", DB, "pg_dump", "-Fc", "-U", ROLE, "-d", ROLE],
                           stdout=stream, timeout=300, check=True)
        require(dump.stat().st_size > 0, "Empty database backup")
        save(out / "backup-sha256.json", {"database.dump": digest(dump)})
        a.sql("postgres", f'CREATE DATABASE "{shadow}" TEMPLATE template0 OWNER "{ROLE}"')
        shadow_created = True
        with dump.open("rb") as stream:
            subprocess.run(["docker", "exec", "-i", DB, "pg_restore", "--single-transaction",
                            "--exit-on-error", "-U", ROLE, "-d", shadow],
                           stdin=stream, timeout=300, check=True)
        require(a.inventory(shadow) == baseline, "Restored database differs")
        migrate_exact(shadow, port, target)
        upgraded = a.inventory(shadow)
        verify_additive(baseline, upgraded, expected, target)
        save(out / "shadow-upgraded.json", upgraded)
        require(a.inventory(ROLE) == baseline and a.r.media_inventory(ROOT / "data") == media,
                "Live data changed during rehearsal")
        a.idle(ROLE, True)
        live_attempted = True
        migrate_exact(ROLE, port, target)
        after = a.inventory(ROLE)
        verify_additive(baseline, after, expected, target)
        require(a.r.media_inventory(ROOT / "data") == media, "Media changed unexpectedly")
        save(out / "database-after.json", after)
        verified = True
    finally:
        try:
            if shadow_created:
                a.sql("postgres", f'DROP DATABASE "{shadow}"')
        finally:
            safe_to_resume = not live_attempted or verified
            if live_attempted and not verified and baseline is not None:
                try:
                    safe_to_resume = a.inventory(ROLE) == baseline
                except Exception:
                    safe_to_resume = False
            if safe_to_resume:
                for service in stopped:
                    run("docker", "start", old[service]["Id"], timeout=120)
                if stopped:
                    a.r.wait_studio(old["studio"]["Id"], a.ORIGIN)
                require(a.snapshot() == before and all(
                    a.info("framepilot-" + s + "-1")["State"]["Running"] for s in ("db", *SERVICES)),
                    "Existing runtime identity or readiness changed")
            else:
                print("Live verification failed; applications held stopped. Preserve backup and inspect evidence.", flush=True)
    require(verified, "Migration not verified")
    save(out / "migration-summary.json", {"passed": True, "sourceRevision": source,
         "migration": target, "oldTablesPreserved": True, "mediaPreserved": True,
         "existingContainersReused": True, "newInferenceRequests": 0})
    print(f"SCHEMA {target:03d} ACTIVE — existing application images unchanged.")


if __name__ == "__main__":
    main()
