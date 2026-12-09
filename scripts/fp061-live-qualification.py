#!/usr/bin/env python3
"""One explicitly authorized live synthetic storyboard, exact images, no production writes."""
import fcntl
import importlib.util
import json
import os
import re
import secrets
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("cutover", ROOT / "scripts/fp061-controlled-cutover.py")
cutover = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cutover)
b, ready, binding = cutover.b, cutover.ready, cutover.binding
run, require, save, r, old = b.run, b.require, b.save, b.r, b.old
LABEL = "framepilot.fp061.live"
CUTOVER = ROOT / "tmp/fp061-cutover-028690hw"
MANIFEST = "8f1bcaf1b5633b1eb32aaae2100928c5d17c50957c0a5041432042877325510d"
MARKER = ROOT / "tmp/fp061-live-authorization-20261206.json"
ROLE_DATE = "2026-12-06"
SELECTION = {"provider": "vercel-ai-gateway", "model": "alibaba/qwen4-35b-a3b",
             "upstream": "alibaba", "authorized": True, "budgetNanoUsd": 100000000,
             "rates": {"inputNanoUsd": 60, "outputNanoUsd": 480, "verifiedDate": ROLE_DATE}}
ORIGIN = "http://127.0.0.1:3101"

SEED = r"""
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { WorkflowService, createPool, migrate } from "./src/index.ts";
const role = process.argv[1];
const pool = createPool(process.env.DATABASE_URL);
try {
  assert.deepEqual((await pool.query("SELECT current_database() AS name,current_user AS role")).rows,
    [{name:role,role}]);
  assert.deepEqual(await migrate(pool), Array.from({length:17},(_,i)=>i+1));
  const service = new WorkflowService(pool);
  const theme = JSON.parse(await readFile("/app/examples/theme.json","utf8"));
  const project = await service.create("FP-061 live synthetic HTTP fixture",{
    schemaVersion:1,topic:"HTTP requests and responses",
    audience:"Beginner software engineers",tone:"educational",language:"en",
    targetDurationSec:30,format:{width:1920,height:1080,fps:30},themeId:"minimal-ink"
  },theme);
  console.log(JSON.stringify(project));
} finally { await pool.end(); }
"""

STATE = r"""
import assert from "node:assert/strict";
import { WorkflowService, createPool } from "./src/index.ts";
const [role,revision] = process.argv.slice(1);
const pool = createPool(process.env.DATABASE_URL);
try {
  assert.deepEqual((await pool.query("SELECT current_database() AS name,current_user AS role")).rows,
    [{name:role,role}]);
  const service = new WorkflowService(pool);
  const state = await service.get(revision);
  const job = state.generation ? await service.getWorkflowJob(state.generation.id) : null;
  const counts = (await pool.query("SELECT (SELECT count(*)::int FROM projects) AS projects,(SELECT count(*)::int FROM revisions) AS revisions,(SELECT count(*)::int FROM jobs) AS jobs,(SELECT count(*)::int FROM exports) AS exports")).rows[0];
  console.log(JSON.stringify({state,job,counts}));
} finally { await pool.end(); }
"""

WORKER = r"""
import assert from "node:assert/strict";
import { WorkflowService, createPool } from "@framepilot/storage";
import { productionHandlers } from "./src/production.ts";
import { runWorker } from "./src/worker.ts";
const [role,project,jobId,selectionJson] = process.argv.slice(1);
const pool = createPool(process.env.DATABASE_URL);
const controller = new AbortController();
const stop = () => controller.abort();
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
try {
  assert.deepEqual((await pool.query("SELECT current_database() AS name,current_user AS role")).rows,
    [{name:role,role}]);
  const service = new WorkflowService(pool);
  const job = await service.getWorkflowJob(jobId);
  assert(job && job.status === "queued" && job.attempt === 0 && job.maxAttempts === 1);
  assert.equal(job.input.kind,"generate-storyboard");
  assert.deepEqual(job.input.generationSelection,JSON.parse(selectionJson));
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM jobs")).rows[0].n,1);
  const handlers = productionHandlers(service);
  await runWorker(service.queue,{"generate-storyboard":handlers["generate-storyboard"]},{
    workerId:"fp061-live-once",projectId:project,workflowOnly:true,once:true,
    signal:controller.signal
  });
} finally { await pool.end(); }
"""


def main():
    raise SystemExit("Historical Qwen4 live execution is retired; existing evidence remains available.")
    require(sys.argv[1:] == ["--one-authorized-job"], "Explicit one-job authorization required")
    require(datetime.now(timezone.utc).date().isoformat() == ROLE_DATE,
            "Pricing/authorization date expired; reverify before any paid call")
    require(not MARKER.exists() and not MARKER.is_symlink(),
            "Authorization already consumed or ambiguous; do not rerun")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected Docker environment")
    require(not any(os.environ.get(k) for k in ("COMPOSE_FILE", "COMPOSE_ENV_FILES",
                                               "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES")),
            "Unexpected Compose environment")
    head = run("git", "rev-parse", "HEAD")
    require(head == run("git", "rev-parse", "origin/main")
            and run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain"), "Expected synchronized clean main")
    require(not run("git", "diff", "--name-only", ready.BASE, head, "--",
                    "apps", "packages", "examples", "Dockerfile", ".dockerignore", "compose.yaml",
                    "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc"),
            "Candidate runtime source changed")
    require(b.verify_manifest(CUTOVER, MANIFEST) == {
        "backup-binding.json", "migration-diagnostics.json", "observed-state.json",
        "outcome.json", "phase.json", "production-after.json", "production-before.json",
        "shadow-verified.json"}, "Cutover evidence mismatch")
    accepted = r.read(CUTOVER / "outcome.json")
    require(accepted["passed"] is True and accepted["productionDeploymentAccepted"] is True
            and accepted["commit"] == "f605e26a9a111b2057f2037b4c199fa833da828b"
            and accepted["realHostedRequests"] == 0, "Production cutover not accepted")
    observed = r.read(CUTOVER / "observed-state.json")
    deployed = r.read(CUTOVER / "production-after.json")
    production_db = deployed["databaseContainer"]
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
            and not run("docker", "network", "ls", "-q", "--filter", "label=" + LABEL),
            "Existing live fixture")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 3101))
    binding.build.resources(18)

    def production():
        state = {}
        for service, image in ready.IMAGES.items():
            cid = old.service_id(service)
            obj = old.verify_service(cid, service, image)
            env = old.environment(obj)
            old.safe_runtime(obj, service)
            require(cid == observed[service]["id"] and obj["State"]["Running"]
                    and env.get("FRAMEPILOT_ENABLE_HOSTED_GENERATION", "0") == "0"
                    and not env.get("AI_GATEWAY_API_KEY")
                    and env.get("FRAMEPILOT_ALLOW_REMOTE_OLLAMA", "0") == "0",
                    "Production runtime boundary differs")
            state[service] = {"id": cid, "image": image,
                              "started": obj["State"]["StartedAt"], "mounts": old.old_cutover.mounts(obj)}
        db = old.verify_service(production_db, "db", old.pre.POSTGRES)
        require(old.service_id("db") == production_db and db["State"]["Running"]
                and db["State"]["Health"]["Status"] == "healthy", "Production DB differs")
        state["db"] = {"id": production_db, "image": db["Image"],
                       "started": db["State"]["StartedAt"], "mounts": old.old_cutover.mounts(db)}
        state["oids"] = json.loads(cutover.db_sql(production_db, "postgres",
            "SELECT json_object_agg(datname,oid::int) FROM pg_database WHERE datname IN "
            "('framepilot','fp061_previous','fp061_shadow','fp061_migrated')"))
        require(state["oids"] == observed["databaseOids"], "Production database identities changed")
        r.idle(production_db, "framepilot")
        old.pre.check_reservations(production_db, "framepilot")
        state["active"] = cutover.data(production_db, "framepilot")
        state["retained"] = cutover.data(production_db, "fp061_previous")
        require(state["retained"] == deployed["retainedOriginalDatabase"]
                and [x["version"] for x in state["active"]["ledger"]] == list(range(1,18)),
                "Database history differs")
        state["media"] = r.media_inventory(ROOT / "data")
        state["configuration"] = r.digest(ROOT / ".env")
        state["models"] = {p: r.digest(ROOT / p) for p in r.MODELS}
        require(state["configuration"] == deployed["configuration"]
                and state["models"] == deployed["models"], "Production configuration/models changed")
        return state

    before = production()
    # Read individual health checks without making hosted inference requests.
    with r.request("http://127.0.0.1:3000", "/api/health") as response:
        health = json.load(response)
    statuses = {x["id"]: x["status"] for x in health["checks"]}
    print("Production health checks:", json.dumps(
        {"status": health["status"], "checks": statuses}, sort_keys=True), flush=True)
    require(health["status"] in ("ready", "degraded")
            and len(statuses) == len(health["checks"]) == 10
            and statuses.get("storage") in ("ok", "warning")
            and all(status == "ok" for name, status in statuses.items() if name != "storage")
            and health["limits"]["inferenceConcurrency"] == 1
            and health["limits"]["renderConcurrency"] == 1,
            "Unexpected production health warning")
    # Use Node's .env parser, just as the real adapter does. Never print the key.
    proc = subprocess.run(["node", "--input-type=module", "-e",
        'import {readFileSync} from "node:fs"; import {parseEnv} from "node:util";'
        'process.stdout.write(process.env.AI_GATEWAY_API_KEY ?? parseEnv(readFileSync(".env","utf8")).AI_GATEWAY_API_KEY ?? "");'],
        cwd=ROOT, stdin=subprocess.DEVNULL, capture_output=True, timeout=15)
    require(proc.returncode == 0, "Cannot read local Gateway credential")
    key = proc.stdout.decode()
    require(bool(key) and len(key) <= 4096 and not re.search(r"\s|[\"']", key)
            and not re.match(r"^(?:your_.*(?:key|here).*|replace_.*|gw_xxx)$", key, re.I),
            "Configure a valid local Gateway key; never paste it into chat")
    out = Path(tempfile.mkdtemp(prefix="fp061-live-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "selection.json", SELECTION)
    save(out / "production-health.json", {"status": health["status"],
         "checks": [{"id": x["id"], "status": x["status"]} for x in health["checks"]]})
    save(out / "production-before.json", before)
    nonce = secrets.token_hex(8)
    role = "fp061_" + nonce
    password = secrets.token_hex(24)
    name = "fp061-live-" + nonce
    label = LABEL + "=" + nonce
    network = None
    containers = {}
    cleanup = []
    failure = None
    checks = {}
    worker_started = False
    project = None
    job_id = None
    journal = []
    final = None
    db_url = f"postgresql://{role}:{password}@live-db:5432/{role}"

    def redact(value):
        return value.replace(key, "[private key]").replace(db_url, "[private URL]").replace(
            password, "[private password]")

    def create(kind, image, options, env, command=()):
        # Only pass explicit environment keys into Docker, never the entire host environment.
        proc = subprocess.run(
            ["docker", "create", "--pull=never", "--name", name + "-" + kind,
             "--label", label, "--network", network, *options,
             *[arg for k in env for arg in ("--env", k)], image, *command],
            env=dict(os.environ, **env), stdin=subprocess.DEVNULL,
            capture_output=True, timeout=60)
        require(proc.returncode == 0, "Private container creation failed: " + kind)
        cid = proc.stdout.decode().strip()
        require(re.fullmatch(r"[a-f0-9]{64}", cid), "Invalid fixture container ID")
        containers[kind] = (cid, image)
        return cid

    def owned(kind):
        cid, image = containers[kind]
        obj = old.info(cid)
        require(obj["Id"] == cid and obj["Image"] == image
                and cid not in [before[k]["id"] for k in ("studio","worker","db")]
                and obj["Name"] == "/" + name + "-" + kind
                and obj["Config"]["Labels"].get(LABEL) == nonce
                and not obj["HostConfig"]["Privileged"], "Unsafe fixture identity")
        return obj

    def remove(kind):
        cid, _ = containers[kind]
        obj = owned(kind)
        if kind == "db":
            mounts = obj["Mounts"]
            require(len(mounts) == 1 and mounts[0]["Type"] == "volume"
                    and mounts[0]["Destination"] == "/var/lib/postgresql/data"
                    and re.fullmatch(r"[a-f0-9]{64}", mounts[0]["Name"])
                    and run("docker", "ps", "-aq", "--no-trunc", "--filter",
                            "volume=" + mounts[0]["Name"]) == cid, "Unsafe fixture volume")
            run("docker", "rm", "-fv", cid, timeout=90)
        else:
            require(not obj["Mounts"], "Unexpected fixture application mount")
            run("docker", "rm", "-f", cid, timeout=90)
        del containers[kind]

    def node_exec(cid, code, *args):
        require(cid == containers["studio"][0], "Private Studio required")
        owned("studio")
        proc = subprocess.run(["docker", "exec", "-w", "/app/packages/storage", cid,
                               "node", "--import", "tsx", "--input-type=module", "-e", code, *args],
                              stdin=subprocess.DEVNULL, capture_output=True, timeout=180)
        require(proc.returncode == 0, "Private database CLI failed")
        return json.loads(proc.stdout)

    def browser(mode):
        proc = subprocess.run(["node", "scripts/fp061-live-browser.mjs", mode], cwd=ROOT,
                              env=dict(os.environ, FP061_TARGET=str(out)),
                              stdin=subprocess.DEVNULL, capture_output=True, timeout=180)
        (out / ("browser-" + mode + ".log")).write_text(
            redact((proc.stdout + proc.stderr).decode(errors="replace")))
        require(proc.returncode == 0, "Actual browser " + mode + " failed")
        checks["browser" + mode.title()] = True

    try:
        network = run("docker", "network", "create", "--driver", "bridge", "--label", label, name)
        net = json.loads(run("docker", "network", "inspect", network))[0]
        require(net["Id"] == network and net["Labels"].get(LABEL) == nonce
                and not net.get("Containers"), "Unsafe private network")
        db = create("db", old.pre.POSTGRES, ["--memory", "512m", "--network-alias", "live-db"],
                    {"POSTGRES_USER": role, "POSTGRES_DB": role, "POSTGRES_PASSWORD": password})
        obj = owned("db")
        require(not obj["HostConfig"]["PortBindings"] and len(obj["Mounts"]) == 1
                and obj["Mounts"][0]["Type"] == "volume"
                and obj["Mounts"][0]["Destination"] == "/var/lib/postgresql/data"
                and obj["Mounts"][0]["Name"] != before["db"]["mounts"][0]["Name"],
                "Unsafe private database boundary")
        run("docker", "start", db)
        deadline = time.monotonic() + 60
        while True:
            proc = subprocess.run(["docker", "exec", db, "pg_isready", "-h", "127.0.0.1",
                                   "-U", role, "-d", role], stdin=subprocess.DEVNULL,
                                  capture_output=True, timeout=10)
            if proc.returncode == 0:
                break
            require(time.monotonic() < deadline, "Private database startup timeout")
            time.sleep(1)
        require(r.sql(db, role, "SELECT count(*) FROM pg_tables WHERE schemaname='public'") == "0",
                "Private database not empty")
        common = {"DATABASE_URL": db_url, "FRAMEPILOT_ENABLE_HOSTED_GENERATION": "0",
                  "AI_GATEWAY_API_KEY": "", "OLLAMA_BASE_URL": "http://127.0.0.1:1",
                  "OLLAMA_MODEL": "qwen3:4b", "FRAMEPILOT_ALLOW_HOST_OLLAMA": "0",
                  "FRAMEPILOT_ALLOW_REMOTE_OLLAMA": "0", "FRAMEPILOT_CONTAINER_STUDIO": "1",
                  "FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT": "0", "FRAMEPILOT_DATA_DIR": "/app/data",
                  "FRAMEPILOT_RENDER_CONCURRENCY": "1", "FRAMEPILOT_INFERENCE_CONCURRENCY": "1",
                  "FRAMEPILOT_INFERENCE_TIMEOUT_MS": "120000", "NEXT_TELEMETRY_DISABLED": "1"}
        studio = create("studio", ready.IMAGES["studio"],
                        ["--init", "--memory", "2g", "--publish", "127.0.0.1:3101:3000",
                         "--cap-drop", "ALL", "--security-opt", "no-new-privileges"], common)
        obj = owned("studio")
        require(obj["Config"]["User"] == "node" and not obj["Mounts"]
                and obj["HostConfig"]["PortBindings"] ==
                    {"3000/tcp": [{"HostIp": "127.0.0.1", "HostPort": "3101"}]}
                and not old.environment(obj).get("AI_GATEWAY_API_KEY"), "Unsafe Studio boundary")
        run("docker", "start", studio)
        project = node_exec(studio, SEED, role)
        require(set(project) == {"projectId", "revisionId"}
                and all(re.fullmatch(r"[a-f0-9-]{36}", v) for v in project.values()),
                "Unexpected synthetic project")
        save(out / "project.json", project)
        checks["privateDatabaseSeed"] = True
        deadline = time.monotonic() + 120
        while True:
            require(owned("studio")["State"]["Running"] and time.monotonic() < deadline,
                    "Private Studio startup failed")
            try:
                with urllib.request.urlopen(ORIGIN + "/projects", timeout=5) as response:
                    if response.status == 200:
                        break
            except OSError:
                time.sleep(1)
        require(set(owned("studio")["NetworkSettings"]["Networks"]) == {name}
                and set(owned("db")["NetworkSettings"]["Networks"]) == {name},
                "Private network membership changed")
        browser("submit")
        queued = node_exec(studio, STATE, role, project["revisionId"])
        save(out / "queued-state.json", queued)
        state, job = queued["state"], queued["job"]
        require(queued["counts"] == {"projects": 1, "revisions": 1, "jobs": 1, "exports": 0}
                and state["generationSelection"] == SELECTION
                and state["revision"]["status"] == "draft"
                and not state["revision"].get("storyboard")
                and state["generation"]["status"] == "queued"
                and state["generation"]["maxAttempts"] == 1
                and job["input"]["kind"] == "generate-storyboard"
                and job["input"]["generationSelection"] == SELECTION
                and job["status"] == "queued" and job["attempt"] == 0,
                "Persisted job differs from authorization")
        job_id = job["id"]
        require(re.fullmatch(r"[a-f0-9-]{36}", job_id), "Unexpected job ID")
        checks["durableSelection"] = True
        # The worker is never attached to production; its writable container layer
        # holds only the synthetic journal, not a host or production media mount.
        worker_env = dict(common, FRAMEPILOT_ENABLE_HOSTED_GENERATION="1", AI_GATEWAY_API_KEY=key)
        worker = create("worker", ready.IMAGES["worker"],
                        ["--init", "--memory", "2g", "--cap-drop", "ALL",
                         "--security-opt", "no-new-privileges", "--entrypoint", "node",
                         "--workdir", "/app/apps/worker"], worker_env,
                        ("--import", "tsx", "--input-type=module", "-e", WORKER, role,
                         project["projectId"], job_id, json.dumps(SELECTION)))
        obj = owned("worker")
        require(obj["Config"]["User"] == "node" and not obj["Mounts"]
                and not obj["HostConfig"]["PortBindings"]
                and old.environment(obj)["DATABASE_URL"] == db_url
                and old.environment(obj)["AI_GATEWAY_API_KEY"] == key,
                "Unsafe Worker boundary")
        require(production() == before, "Production changed before live authorization")
        # Persist the start intent before any billable process is started. Even
        # a crash or an ambiguous start consumes this one-job authorization.
        with MARKER.open("x") as stream:
            json.dump({"evidence": str(out), "jobId": job_id, "selection": SELECTION,
                       "startIntent": True}, stream)
            stream.write("\n")
            stream.flush()
            os.fsync(stream.fileno())
        worker_started = True
        print("Single-use authorization consumed. Starting actual hosted worker.", flush=True)
        try:
            proc = subprocess.run(["docker", "start", "-a", worker], stdin=subprocess.DEVNULL,
                                  capture_output=True, timeout=900)
            save(out / "worker-diagnostics.json", {"exitCode": proc.returncode,
                 "containerExitCode": owned("worker")["State"]["ExitCode"],
                 "oomKilled": owned("worker")["State"]["OOMKilled"],
                 "stdout": redact(proc.stdout.decode(errors="replace")),
                 "stderr": redact(proc.stderr.decode(errors="replace"))})
        except subprocess.TimeoutExpired:
            run("docker", "stop", "--time", "20", worker, timeout=45)
            save(out / "worker-diagnostics.json", {"timedOut": True})
        require(not owned("worker")["State"]["Running"], "Worker did not exit")
        final = node_exec(studio, STATE, role, project["revisionId"])
        save(out / "terminal-record.json", final)
        save(out / "terminal-state.json", final["state"])
        require(final["counts"] == queued["counts"]
                and final["state"]["generationSelection"] == SELECTION
                and final["job"]["id"] == job_id and final["job"]["attempt"] == 1
                and final["job"]["maxAttempts"] == 1
                and final["job"]["input"]["generationSelection"] == SELECTION
                and final["state"]["generation"]["status"] in ("completed", "failed", "cancelled"),
                "Single job did not reach expected terminal state")
        checks["singleTerminalJob"] = True
        # docker cp works on the stopped container. Preserve journal if present
        # even when generation fails. Never infer zero charges from missing data.
        journal_path = out / "usage.jsonl"
        copy = subprocess.run(["docker", "cp", worker + ":/app/data/hosted-generation/" +
                               job_id + ".jsonl", str(journal_path)], stdin=subprocess.DEVNULL,
                              capture_output=True, timeout=30)
        require(copy.returncode == 0 and journal_path.is_file() and not journal_path.is_symlink(),
                "Usage journal missing; billing may be unknown")
        raw = journal_path.read_text()
        require(key not in raw and password not in raw, "Private credential in journal")
        journal = [json.loads(line) for line in raw.splitlines()]
        require(journal and journal[0]["event"] == "authorized"
                and journal[0]["jobId"] == job_id and journal[0]["selection"] == SELECTION,
                "Journal authorization mismatch")
        reservations = {}
        settled = {}
        unknown = set()
        for event in journal:
            kind = event["event"]
            if kind == "reserved":
                n = event["request"]
                require(n == len(reservations) + 1 and n not in reservations,
                        "Reservation sequence differs")
                value = (event["inputTokenAllowance"] * 60 + event["outputTokenAllowance"] * 480)
                require(event["reservedNanoUsd"] == value and value > 0, "Reservation math differs")
                reservations[n] = value
                require(sum(reservations.values()) <= 100000000, "Authorized budget exceeded")
            elif kind in ("settled", "unknown"):
                n = event["request"]
                require(n in reservations and n not in settled and n not in unknown,
                        "Unreserved or duplicate request disposition")
                if kind == "settled":
                    require(event["estimatedNanoUsd"] ==
                            event["promptTokens"] * 60 + event["outputTokens"] * 480,
                            "Usage math differs")
                    settled[n] = event["estimatedNanoUsd"]
                else:
                    unknown.add(n)
        unresolved = set(reservations) - set(settled) - unknown
        summary = {"reservedRequests": len(reservations), "settledRequests": len(settled),
                   "unknownRequests": len(unknown), "unresolvedReservations": len(unresolved),
                   "reservedNanoUsd": sum(reservations.values()),
                   "estimatedReportedUsageNanoUsd": sum(settled.values()),
                   "budgetNanoUsd": 100000000, "providerBillingVerified": False,
                   "realTransmissionCountNotIndependentlyObserved": True}
        save(out / "usage-summary.json", summary)
        checks["usageJournalReconciled"] = not unresolved
        browser("verify")
        require(final["state"]["generation"]["status"] == "completed", "Hosted job failed")
        require(reservations and not unknown and not unresolved
                and journal[-1]["event"] == "generation-ready", "Hosted usage incomplete")
        usage = journal[-1]["usage"]
        require(usage["requests"] == len(reservations) and usage["unknownRequests"] == 0
                and usage["reservedNanoUsd"] == summary["reservedNanoUsd"]
                and usage["estimatedReportedUsageNanoUsd"] == summary["estimatedReportedUsageNanoUsd"]
                and usage["budgetNanoUsd"] == 100000000 and usage["blocked"] is False
                and usage["provider"] == SELECTION["provider"] and usage["upstream"] == SELECTION["upstream"]
                and usage["model"] == SELECTION["model"] and usage["rates"] == SELECTION["rates"],
                "Final usage summary mismatch")
        state = final["state"]
        board = state["revision"]["storyboard"]
        require(state["revision"]["status"] == "draft" and board["scenes"]
                and state["generation"]["progress"] == 100
                and state["provenance"]["model"] == SELECTION["model"], "Draft publication mismatch")
        save(out / "storyboard.json", board)
        checks["draftPublication"] = True
        print("Hosted draft published. Editorial approval remains pending.", flush=True)
    except BaseException as error:
        failure = redact(str(error)) if isinstance(error, RuntimeError) else type(error).__name__
        print("Qualification failed:", failure, flush=True)
    finally:
        # Preserve billing evidence even if interrupted before the normal
        # readback path. Stop the worker first to prevent further requests.
        if "worker" in containers:
            try:
                obj = owned("worker")
                if obj["State"]["Running"]:
                    run("docker", "stop", "--time", "20", obj["Id"], timeout=45)
                if worker_started and job_id and not (out / "usage.jsonl").exists():
                    proc = subprocess.run(["docker", "cp", obj["Id"] +
                        ":/app/data/hosted-generation/" + job_id + ".jsonl", str(out / "usage.jsonl")],
                        stdin=subprocess.DEVNULL, capture_output=True, timeout=30)
                    if proc.returncode == 0:
                        require(key not in (out / "usage.jsonl").read_text()
                                and password not in (out / "usage.jsonl").read_text(),
                                "Private credential in journal")
            except BaseException as error:
                cleanup.append("Worker evidence/stop: " + type(error).__name__)
        for kind in reversed(list(containers)):
            try:
                remove(kind)
            except BaseException as error:
                cleanup.append("Remove " + kind + ": " + type(error).__name__)
        if network and not containers:
            try:
                net = json.loads(run("docker", "network", "inspect", network))[0]
                require(net["Id"] == network and net["Labels"].get(LABEL) == nonce
                        and not net.get("Containers"), "Unsafe network removal")
                run("docker", "network", "rm", network)
            except BaseException as error:
                cleanup.append("Remove network: " + type(error).__name__)
        unchanged = False
        try:
            after = production()
            save(out / "production-after.json", after)
            unchanged = after == before
            require(unchanged, "Production changed")
            require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
                    and not run("docker", "network", "ls", "-q", "--filter", "label=" + LABEL),
                    "Live fixture remains")
            require(not run("git", "status", "--porcelain") and run("git", "rev-parse", "HEAD") == head,
                    "Source changed")
        except BaseException as error:
            cleanup.append("Final verification: " + type(error).__name__)
        # Refuse to package any text evidence containing credential bytes.
        for path in out.iterdir():
            if path.is_file() and path.suffix in (".json", ".jsonl", ".log"):
                raw = path.read_text()
                if key in raw or password in raw:
                    path.write_text(redact(raw))
                    cleanup.append("Redacted sensitive evidence: " + path.name)
        passed = failure is None and not cleanup and unchanged and all(checks.get(k) for k in (
            "privateDatabaseSeed", "browserSubmit", "durableSelection", "singleTerminalJob",
            "usageJournalReconciled", "browserVerify", "draftPublication"))
        save(out / "outcome.json", {"task": "FP-061", "commit": head, "passed": passed,
             "failure": failure, "cleanupErrors": cleanup, "checks": checks,
             "authorizationConsumed": worker_started, "productionUnchanged": unchanged,
             "productionHostedGenerationEnabled": False, "productionDeploymentPerformed": False,
             "productionMigrationPerformed": False, "simulatedGatewayOnly": False,
             "candidateImages": ready.IMAGES, "selection": SELECTION,
             "jobId": job_id, "editorialApproval": False, "providerBillingVerified": False})
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.iterdir()):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(r.digest(path) + "  " + path.name + "\n")
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", r.digest(out / "SHA256SUMS"), flush=True)
    require(passed, "Live qualification incomplete; do not retry consumed authorization")


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
