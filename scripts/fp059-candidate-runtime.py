#!/usr/bin/env python3
"""Approved exact-image FP-059 runtime qualification; never deploy or infer."""
import base64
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
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import wave
from datetime import date
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]

def load(name, file):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

post = load("postcutover", "fp059-postcutover.py")
holdout = load("holdout", "fp059-container-holdout.py")
scan = load("scan", "fp059-docker-security.py")
run, require, save, r, old = post.run, post.require, post.save, post.r, post.old
IMAGES = scan.EXPECTED
BASE = scan.BASE
SECURITY = ROOT / "tmp/fp059-security-zv9qaxa9"
SECURITY_HASH = "8f9ebf18f679973892f5067e22cc48dfb059815a1c4f7837b49ec7d01a17ae10"
PRIOR_SPEECH = ROOT / "tmp/fp059-container-holdout-wn_zy_dg"
PRIOR_SPEECH_HASH = "afbba9b66801fa845170b7b62bc3fb167db154a473c126b477d066c8d89a71e6"
PRIOR_INTEGRATION = ROOT / "tmp/fp059-pacing-integration-hl_v0_uc"
PRIOR_INTEGRATION_HASH = "cbc636d7d5de71145726a19e4f19e2e237135c4c394905d94b1de6bd3b31edc4"
LABEL = "framepilot.fp059.candidate-runtime"
ORIGIN = "http://127.0.0.1:3101"
PROFILE = "kokoro-af-sarah-en-us-1.0-fp059-v1"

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
  const project = await service.create("FP-059 calibrated documentary fixture",{
    schemaVersion:1,topic:"How computer systems work",
    audience:"Beginner software engineers",tone:"educational",language:"en",
    targetDurationSec:900,format:{width:1920,height:1080,fps:30},themeId:"minimal-ink"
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



def verify_candidates():
    require(post.b.verify_manifest(scan.PRIOR, scan.MANIFEST) == scan.CANDIDATE_FILES,
            "Candidate build evidence changed")
    require(len(post.b.verify_manifest(SECURITY, SECURITY_HASH)) == 34, "Security evidence changed")
    prior = r.read(SECURITY / "outcome.json")
    require(prior["passed"] and prior["candidateImages"] == IMAGES
            and prior["scannerCommandsRecorded"] == 16 and prior["productionUnchanged"]
            and not prior["productionDeploymentPerformed"] and prior["realHostedRequests"] == 0,
            "Security evidence differs")
    for kind, identity in IMAGES.items():
        obj = json.loads(run("docker", "image", "inspect",
                         "framepilot-" + kind + ":fp059-d94d95ec7199-sfn6jbmq"))[0]
        require(obj["Id"] == identity and obj["Os"] == "linux" and obj["Architecture"] == "arm64"
                and obj["Config"]["User"] == "node"
                and obj["Config"]["Labels"]["org.opencontainers.image.revision"] == BASE,
                "Candidate image identity changed")
        delta = r.read(SECURITY / (kind + "-vulnerability-delta.json"))
        require(delta["candidateId"] == identity and not delta["addedOrChanged"]
                and not delta["removedOrChanged"], "Security delta differs")
    protected = r.read(scan.PRIOR / "build-boundary.json")["protectedImages"]
    require(scan.build.protected_images() == protected, "Protected images changed")
    return protected


def main():
    require(sys.argv[1:] == ["--qualify-private-runtime"], "Explicit isolated qualification required")
    require(date.today() < date(2027, 1, 5), "Bounded exception requires review")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected Docker environment")
    require(not any(os.environ.get(k) for k in ("COMPOSE_FILE", "COMPOSE_ENV_FILES",
                                               "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES")),
            "Unexpected Compose environment")
    head = run("git", "rev-parse", "HEAD")
    require(head == run("git", "rev-parse", "origin/main") and run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain"), "Expected clean synchronized main")
    require(not run("git", "diff", "--name-only", BASE, head, "--", "apps", "packages", "examples",
                    "Dockerfile", ".dockerignore", "compose.yaml", "package.json", "pnpm-lock.yaml",
                    "pnpm-workspace.yaml", ".npmrc"), "Candidate runtime source changed")
    protected = verify_candidates()
    require(len(post.b.verify_manifest(PRIOR_SPEECH, PRIOR_SPEECH_HASH)) == 12
            and r.read(PRIOR_SPEECH / "outcome.json")["passed"], "Prior Linux speech evidence changed")
    require(len(post.b.verify_manifest(PRIOR_INTEGRATION, PRIOR_INTEGRATION_HASH)) == 17
            and r.read(PRIOR_INTEGRATION / "outcome.json")["passed"], "Prior integration evidence changed")
    native, scenes, hashes = holdout.accepted()
    holdout.self_test()
    observed, deployed = post.accepted_evidence()
    post.binding.build.fixture_clear()
    post.binding.build.resources(18)
    for label in (LABEL, "framepilot.fp059.pacing-integration", "framepilot.fp059.speech-holdout",
                  "framepilot.fp061.live", "framepilot.fp061.integration"):
        require(not run("docker", "ps", "-aq", "--filter", "label=" + label)
                and not run("docker", "network", "ls", "-q", "--filter", "label=" + label),
                "Existing fixture: " + label)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 3101))
    before = post.production_fingerprint(observed, deployed)
    historical = r.read(SECURITY / "production-before.json")
    require(historical == r.read(SECURITY / "production-after.json"),
            "Historical production fingerprints differ")
    # Only the exact owner-observed restart is accepted; all other fields remain strict.
    restart = {
        "db": "2026-12-06T22:19:10.781877169Z",
        "studio": "2026-12-06T22:19:10.784190752Z",
        "worker": "2026-12-06T22:19:16.275491588Z",
    }
    restarted = json.loads(json.dumps(historical))
    for service, timestamp in restart.items():
        restarted[service]["started"] = timestamp
    require(before == historical or before == restarted, "Production baseline changed")
    print("Production baseline:", "historical" if before == historical else "verified restart", flush=True)
    mounts = []
    for rel, key in zip(holdout.MODEL_PATHS, ("modelSha256", "voicesSha256")):
        path = ROOT / rel
        require(path.is_file() and not path.is_symlink() and r.digest(path) == hashes[key],
                "Model identity differs")
        mounts += ["--mount", f"type=bind,source={path},target=/app/{rel},readonly"]
    out = Path(tempfile.mkdtemp(prefix="fp059-pacing-integration-candidate-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    save(out / "restart-baseline.json", {"historical": {k: historical[k]["started"] for k in restart},
         "current": {k: before[k]["started"] for k in restart},
         "securityManifest": SECURITY_HASH, "matchedExactBaseline": True})
    save(out / "boundary.json", {"images": IMAGES, "buildCommit": BASE,
         "securityManifest": SECURITY_HASH, "protectedImages": protected,
         "ownerApprovedBoundedLocalUse": True, "reviewBy": "2027-01-05",
         "paidInferenceAuthorized": False, "productionDeploymentAuthorized": False,
         "modelHashes": hashes})
    nonce = secrets.token_hex(8)
    role = "fp059_" + nonce
    password = secrets.token_hex(24)
    name = "fp059-candidate-" + nonce
    label = LABEL + "=" + nonce
    db_url = f"postgresql://{role}:{password}@fixture-db:5432/{role}"
    network = None
    relay = None
    relay_thread = None
    containers = {}
    checks = {}
    cleanup = []
    failure = None

    def redact(value):
        return value.replace(db_url, "[fixture-url]").replace(password, "[fixture-password]")

    def create(kind, image, net, options, env, command=()):
        # No host environment forwarded except the explicitly named fixture variables.
        proc = subprocess.run(["docker", "create", "--pull=never", "--name", name + "-" + kind,
            "--label", label, "--network", net, *options,
            *[arg for k in env for arg in ("--env", k)], image, *command],
            env=dict(os.environ, **env), stdin=subprocess.DEVNULL, capture_output=True, timeout=60)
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

    def app_boundary(kind, expected_mounts, expected_ports, expected_db, net, pacing):
        obj = owned(kind)
        env = old.environment(obj)
        host = obj["HostConfig"]
        actual_mounts = {m["Destination"]: (m["Source"], m["RW"], m["Type"]) for m in obj["Mounts"]}
        require(obj["Config"]["User"] == "node" and actual_mounts == expected_mounts
                and (host["PortBindings"] or {}) == expected_ports
                and host["NetworkMode"] in ({"none"} if net == "none" else {net, name})
                and "ALL" in host["CapDrop"]
                and env.get("DATABASE_URL", "") == expected_db and not env.get("AI_GATEWAY_API_KEY")
                and env.get("FRAMEPILOT_ENABLE_HOSTED_GENERATION") == "0"
                and env.get("FRAMEPILOT_ENABLE_CALIBRATED_PACING") == pacing
                and env.get("FRAMEPILOT_ALLOW_REMOTE_OLLAMA") == "0"
                and env.get("FRAMEPILOT_ALLOW_HOST_OLLAMA") == "0", "Unsafe private app boundary")
        return obj

    model_mounts = {"/app/" + rel: (str(ROOT / rel), False, "bind") for rel in holdout.MODEL_PATHS}

    def remove(kind):
        cid, _ = containers[kind]
        obj = owned(kind)
        if kind == "db":
            actual = obj["Mounts"]
            require(len(actual) == 1 and actual[0]["Type"] == "volume"
                    and actual[0]["Destination"] == "/var/lib/postgresql/data"
                    and re.fullmatch(r"[a-f0-9]{64}", actual[0]["Name"])
                    and actual[0]["Name"] not in [m.get("Name") for m in before["db"]["mounts"]]
                    and run("docker", "ps", "-aq", "--no-trunc", "--filter",
                            "volume=" + actual[0]["Name"]) == cid, "Unsafe fixture volume")
            run("docker", "rm", "-fv", cid, timeout=90)
        else:
            actual = {m["Destination"]: (m["Source"],m["RW"],m["Type"]) for m in obj["Mounts"]}
            require(actual == ({} if kind == "studio" else model_mounts), "Unexpected fixture mount")
            run("docker", "rm", "-f", cid, timeout=90)
        del containers[kind]

    def node_exec(code, *args):
        cid = owned("studio")["Id"]
        proc = subprocess.run(["docker", "exec", "-w", "/app/packages/storage", cid,
              "node", "--import", "tsx", "--input-type=module", "-e", code, *args],
              stdin=subprocess.DEVNULL, capture_output=True, timeout=180)
        if proc.returncode != 0:
            (out / "database-cli-error.log").write_text(redact((proc.stdout + proc.stderr).decode(errors="replace")[-16000:]))
            raise RuntimeError("Private database CLI failed")
        return json.loads(proc.stdout)

    def start_relay():
        # Docker Desktop may not forward published ports on an internal-only
        # bridge. Keep the bridge internal and use a loopback-only host relay
        # through docker exec into the owned Studio's loopback interface.
        node = r"""
const http = require("node:http");
const fs = require("node:fs");
const input = JSON.parse(fs.readFileSync(0, "utf8"));
const request = http.request({
  hostname: "127.0.0.1", port: 3000, method: input.method,
  path: input.path, headers: input.headers, timeout: 20000,
}, response => {
  const chunks = [];
  let size = 0;
  response.on("data", chunk => {
    size += chunk.length;
    if (size > 32 * 1024 * 1024) response.destroy(new Error("Response too large"));
    else chunks.push(chunk);
  });
  response.on("error", () => { process.exitCode = 1; });
  response.on("end", () => process.stdout.write(JSON.stringify({
    status: response.statusCode, headers: response.rawHeaders,
    body: Buffer.concat(chunks).toString("base64"),
  })));
});
request.on("timeout", () => request.destroy(new Error("Timeout")));
request.on("error", () => { process.exitCode = 1; });
request.end(Buffer.from(input.body, "base64"));
"""
        hop = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
               "te", "trailer", "transfer-encoding", "upgrade", "content-length"}

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def forward(self):
                try:
                    require(self.headers.get("Host") == "127.0.0.1:3101"
                            and self.path.startswith("/") and not self.path.startswith("//")
                            and not self.headers.get("Transfer-Encoding"),
                            "Invalid relay request")
                    length = int(self.headers.get("Content-Length", "0"))
                    require(0 <= length <= 2 * 1024 * 1024, "Relay request too large")
                    self.connection.settimeout(30)
                    body = self.rfile.read(length)
                    require(len(body) == length, "Incomplete relay request")
                    headers = {k: v for k, v in self.headers.items()
                               if k.lower() not in hop}
                    headers["Content-Length"] = str(length)
                    cid = owned("studio")["Id"]
                    proc = subprocess.run(["docker", "exec", "-i", cid, "node", "-e", node],
                        input=json.dumps({"method": self.command, "path": self.path,
                            "headers": headers, "body": base64.b64encode(body).decode()}).encode(),
                        capture_output=True, timeout=30)
                    require(proc.returncode == 0, "Studio relay upstream failed")
                    result = json.loads(proc.stdout)
                    data = base64.b64decode(result["body"], validate=True)
                    require(100 <= result["status"] <= 599 and len(data) <= 32 * 1024 * 1024,
                            "Invalid relay response")
                except Exception as error:
                    self.send_error(502, "Private Studio relay failed: " + type(error).__name__)
                    return
                self.send_response(result["status"])
                for key, value in zip(result["headers"][::2], result["headers"][1::2]):
                    if key.lower() not in hop:
                        self.send_header(key, value)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                if self.command != "HEAD":
                    self.wfile.write(data)

            do_GET = do_POST = do_HEAD = do_PATCH = do_PUT = do_DELETE = forward

        server = ThreadingHTTPServer(("127.0.0.1", 3101), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        return server, thread

    def browser(mode):
        proc = subprocess.run(["node", "scripts/fp059-pacing-integration-browser.mjs", mode],
                cwd=ROOT, env=dict(os.environ, FP059_TARGET=str(out)),
                stdin=subprocess.DEVNULL, capture_output=True, timeout=180)
        (out / ("browser-" + mode + ".log")).write_text(redact((proc.stdout+proc.stderr).decode(errors="replace")))
        require(proc.returncode == 0, "Actual candidate browser " + mode + " failed")
        checks["browser" + mode.title()] = True

    env_safe = {"AI_GATEWAY_API_KEY": "", "FRAMEPILOT_ENABLE_HOSTED_GENERATION": "0",
                "FRAMEPILOT_ENABLE_CALIBRATED_PACING": "0", "FRAMEPILOT_ALLOW_REMOTE_OLLAMA": "0",
                "FRAMEPILOT_ALLOW_HOST_OLLAMA": "0", "PYTHONDONTWRITEBYTECODE": "1",
                "ONNX_PROVIDER": "CPUExecutionProvider", "OLLAMA_BASE_URL": "http://127.0.0.1:1",
                "OLLAMA_MODEL": "qwen3:4b", "NEXT_TELEMETRY_DISABLED": "1"}
    hardening = ["--init", "--memory", "2g", "--cpus", "2", "--cap-drop", "ALL",
                 "--security-opt", "no-new-privileges"]
    try:
        # Stage 1: actual speech in a completely networkless Worker.
        print("=== Candidate speech holdout ===", flush=True)
        speech = create("speech", IMAGES["worker"], "none",
                   hardening + mounts + ["--entrypoint", "node", "--workdir", "/app/apps/worker"],
                   dict(env_safe, DATABASE_URL=""),
                   ("--import", "tsx", "--input-type=module", "-e", holdout.NODE,
                    json.dumps({"hashes": hashes, "scenes": scenes})))
        app_boundary("speech", model_mounts, {}, "", "none", "0")
        proc = subprocess.run(["docker", "start", "-a", speech], stdin=subprocess.DEVNULL,
                              capture_output=True, timeout=780)
        state = owned("speech")["State"]
        save(out / "speech-diagnostics.json", {"exitCode": proc.returncode,
             "containerExitCode": state["ExitCode"], "oomKilled": state["OOMKilled"],
             "stderr": redact(proc.stderr.decode(errors="replace")[-32000:])})
        require(proc.returncode == state["ExitCode"] == 0 and not state["OOMKilled"]
                and not state["Running"], "Candidate speech failed")
        result = json.loads(proc.stdout)
        require(result["hashes"] == hashes and result["platform"] == "linux" and result["arch"] == "arm64"
                and re.fullmatch(r"[a-f0-9]{64}", result["runtimeFingerprint"])
                and len(result["rows"]) == 3, "Speech provenance differs")
        measured = []
        for i, (source, row) in enumerate(zip(native, result.pop("rows")), 1):
            require(row["sceneId"] == source["sceneId"], "Speech scene identity differs")
            audio = base64.b64decode(row.pop("audioBase64"), validate=True)
            require(44 < len(audio) <= 16*1024*1024, "Unexpected WAV size")
            path = out / f"holdout-{i:02d}.wav"
            path.write_bytes(audio)
            with wave.open(str(path), "rb") as wav:
                frames, rate = wav.getnframes(), wav.getframerate()
                pcm = wav.readframes(frames)
                require(wav.getnchannels() == 1 and wav.getsampwidth() == 2 and rate == 24000
                        and wav.getcomptype() == "NONE" and frames > 0
                        and len(pcm) == frames*2 and any(pcm), "Invalid PCM")
            require(row["info"]["frames"] == frames and row["info"]["sampleRate"] == rate,
                    "Independent PCM measurement differs")
            measured.append({"sceneId": source["sceneId"], "words": source["words"],
                 "audioSeconds": frames/rate, "pcmFrames": frames, "sampleRate": rate,
                 "audioSha256": r.digest(path), "elapsedMs": row["elapsedMs"]})
        save(out / "speech-provenance.json", result)
        save(out / "speech-measurements.json", measured)
        comparison = holdout.evaluate(native, measured)
        save(out / "speech-comparison.json", comparison)
        require(comparison["passed"], "Candidate speech timing outside accepted bounds")
        checks["candidateSpeechTiming"] = True
        remove("speech")
        # Stage 2: private internal network, no default route to external services.
        print("=== Candidate Studio and database ===", flush=True)
        network = run("docker", "network", "create", "--driver", "bridge", "--internal", "--label", label, name)
        net = json.loads(run("docker", "network", "inspect", network))[0]
        require(net["Id"] == network and net["Internal"] and net["Labels"].get(LABEL) == nonce
                and not net.get("Containers"), "Unsafe fixture network")
        db = create("db", old.pre.POSTGRES, network, ["--memory", "512m", "--network-alias", "fixture-db"],
                    {"POSTGRES_USER": role, "POSTGRES_DB": role, "POSTGRES_PASSWORD": password})
        obj = owned("db")
        require(not obj["HostConfig"]["PortBindings"] and len(obj["Mounts"]) == 1
                and obj["Mounts"][0]["Type"] == "volume"
                and obj["Mounts"][0]["Destination"] == "/var/lib/postgresql/data"
                and obj["Mounts"][0]["Name"] not in [m.get("Name") for m in before["db"]["mounts"]],
                "Unsafe private DB boundary")
        run("docker", "start", db)
        deadline = time.monotonic() + 60
        while True:
            proc = subprocess.run(["docker","exec",db,"pg_isready","-h","127.0.0.1","-U",role,"-d",role],
                                  stdin=subprocess.DEVNULL,capture_output=True,timeout=10)
            if proc.returncode == 0:
                break
            require(time.monotonic() < deadline, "Private DB startup timeout")
            time.sleep(1)
        require(r.sql(db, role, "SELECT count(*) FROM pg_tables WHERE schemaname='public'") == "0",
                "Private DB not empty")
        common = dict(env_safe, DATABASE_URL=db_url, FRAMEPILOT_CONTAINER_STUDIO="1",
                      FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT="0", FRAMEPILOT_DATA_DIR="/app/data",
                      FRAMEPILOT_RENDER_CONCURRENCY="1", FRAMEPILOT_INFERENCE_CONCURRENCY="1",
                      FRAMEPILOT_INFERENCE_TIMEOUT_MS="120000")
        studio = create("studio", IMAGES["studio"], network,
                       hardening, common)
        app_boundary("studio", {}, {}, db_url, network, "0")
        run("docker", "start", studio)
        project = node_exec(SEED, role)
        require(set(project) == {"projectId", "revisionId"}
                and all(re.fullmatch(r"[a-f0-9-]{36}", value) for value in project.values()),
                "Unexpected project identity")
        save(out / "project.json", project)
        checks["privateDatabaseSeed"] = True
        relay, relay_thread = start_relay()
        save(out / "studio-transport.json", {"transport": "loopback-docker-exec-http",
             "hostBind": "127.0.0.1:3101", "containerBind": "127.0.0.1:3000",
             "publishedPorts": False, "internalNetwork": True})
        deadline = time.monotonic() + 120
        while True:
            require(owned("studio")["State"]["Running"] and time.monotonic() < deadline,
                    "Candidate Studio startup timeout")
            try:
                with urllib.request.urlopen(ORIGIN + "/projects", timeout=5) as response:
                    if response.status == 200:
                        break
            except OSError:
                time.sleep(1)
        checks["candidateStudioStartup"] = True
        require(all(set(owned(kind)["NetworkSettings"]["Networks"]) == {name}
                    for kind in ("studio", "db")), "Private network membership changed")
        browser("submit")
        queued = node_exec(STATE, role, project["revisionId"])
        save(out / "queued-record.json", queued)
        state, job = queued["state"], queued["job"]
        require(queued["counts"] == {"projects":1,"revisions":1,"jobs":1,"exports":0}
                and state["generationSelection"] == {"provider":"ollama"}
                and state["pacingProfileId"] == PROFILE and state["generation"]["status"] == "queued"
                and job["input"]["pacingProfileId"] == PROFILE
                and job["input"]["generationSelection"] == {"provider":"ollama"}
                and job["input"]["kind"] == "generate-storyboard"
                and job["attempt"] == 0 and job["maxAttempts"] == 3,
                "Durable private job differs")
        checks["durableSelection"] = True
        # The test driver is copied only into the private disposable writable layer.
        # All runtime implementation and dependencies come from the exact image.
        print("=== Candidate Worker, simulated Ollama ===", flush=True)
        target = "/app/tmp/fp059-pacing-integration-candidate-" + nonce
        worker_env = dict(common, FRAMEPILOT_ENABLE_CALIBRATED_PACING="1",
                          FRAMEPILOT_DATA_DIR=target + "/data", FP059_TARGET=target,
                          FP059_TEST_ROLE=role, FP059_DATABASE_URL=db_url,
                          FP059_PROJECT_JSON=json.dumps(project))
        worker = create("worker", IMAGES["worker"], network,
                        hardening + mounts + ["--entrypoint","sh","--workdir","/app/apps/worker"],
                        worker_env, ("-eu","-c",
                        'mkdir -p "$FP059_TARGET/data"; printf "%s\\n" "$FP059_PROJECT_JSON" > "$FP059_TARGET/project.json"; exec node --import tsx src/candidate-runtime-fixture.ts verify'))
        app_boundary("worker", model_mounts, {}, db_url, network, "1")
        fixture = ROOT / "scripts/fp059-candidate-runtime-fixture.ts"
        run("docker", "cp", str(fixture), worker + ":/app/apps/worker/src/candidate-runtime-fixture.ts")
        net = json.loads(run("docker", "network", "inspect", network))[0]
        require(net["Internal"] and net["Labels"].get(LABEL) == nonce
                and set(net.get("Containers") or {}) <= {containers[k][0] for k in ("studio","db","worker")},
                "Unexpected private network membership before Worker")
        require(post.production_fingerprint(observed, deployed) == before, "Production changed before Worker")
        proc = subprocess.run(["docker","start","-a",worker],stdin=subprocess.DEVNULL,
                              capture_output=True,timeout=300)
        state = owned("worker")["State"]
        save(out / "worker-diagnostics.json", {"exitCode":proc.returncode,
             "containerExitCode":state["ExitCode"], "oomKilled":state["OOMKilled"],
             "stdout":redact(proc.stdout.decode(errors="replace")[-32000:]),
             "stderr":redact(proc.stderr.decode(errors="replace")[-32000:])})
        final = node_exec(STATE, role, project["revisionId"])
        save(out / "terminal-record.json", final)
        for file in ("queued-state.json","terminal-state.json","final-checkpoint.json","report.json"):
            copy = subprocess.run(["docker","cp",worker+":"+target+"/"+file,str(out/file)],
                                  stdin=subprocess.DEVNULL,capture_output=True,timeout=30)
            if copy.returncode == 0:
                require((out/file).is_file() and not (out/file).is_symlink(), "Invalid private evidence")
        require(proc.returncode == state["ExitCode"] == 0 and not state["OOMKilled"]
                and not state["Running"], "Candidate Worker failed")
        report = r.read(out / "report.json")
        terminal = r.read(out / "terminal-state.json")
        checkpoint = r.read(out / "final-checkpoint.json")
        require(final["state"] == terminal and final["counts"] == queued["counts"]
                and final["job"]["id"] == job["id"] and final["job"]["attempt"] == 1
                and terminal["generation"]["status"] == "completed"
                and terminal["pacingProfileId"] == PROFILE
                and terminal["provenance"]["promptVersion"].endswith("/fp059-visual-v1/fp059-pacing-v1")
                and report["passed"] and report["simulatedChatRequests"] == 17
                and report["realHostedRequests"] == report["realLocalModelRequests"] == 0
                and report["scenes"] == 64 and report["checkpointSectionsObserved"] == list(range(9))
                and report["visualPlanningVersion"] == "fp059-visual-v1"
                and checkpoint["data"]["visualPlanningVersion"] == "fp059-visual-v1"
                and checkpoint["data"]["pacingProfileId"] == PROFILE,
                "Candidate Worker publication differs")
        checks["candidateWorkerPublication"] = True
        browser("verify")
        require(all(set(owned(kind)["NetworkSettings"]["Networks"]) == {name}
                    for kind in ("studio","db","worker")), "Private network membership changed")
        checks["isolatedNetwork"] = True
        print("Candidate runtime gates completed.", flush=True)
    except BaseException as error:
        failure = redact(str(error)) if isinstance(error,RuntimeError) else type(error).__name__
        print("Qualification failure:", failure, flush=True)
    finally:
        if relay is not None:
            try:
                relay.shutdown()
                relay.server_close()
                relay_thread.join(timeout=5)
                require(not relay_thread.is_alive(), "Studio relay did not stop")
                with socket.socket() as sock:
                    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                    sock.bind(("127.0.0.1", 3101))
            except BaseException as error:
                cleanup.append("Studio relay cleanup: " + type(error).__name__)
        if "studio" in containers:
            try:
                proc = subprocess.run(["docker","logs",owned("studio")["Id"]],
                                     stdin=subprocess.DEVNULL,capture_output=True,timeout=30)
                (out/"studio.log").write_text(redact((proc.stdout+proc.stderr).decode(errors="replace")[-32000:]))
            except BaseException as error:
                cleanup.append("Studio diagnostics: " + type(error).__name__)
        for kind in reversed(list(containers)):
            try:
                remove(kind)
            except BaseException as error:
                cleanup.append("Remove " + kind + ": " + type(error).__name__)
        if network and not containers:
            try:
                net = json.loads(run("docker","network","inspect",network))[0]
                require(net["Id"] == network and net["Labels"].get(LABEL) == nonce
                        and net["Internal"] and not net.get("Containers"), "Unsafe network removal")
                run("docker","network","rm",network)
            except BaseException as error:
                cleanup.append("Remove network: " + type(error).__name__)
        try:
            require(not run("docker","ps","-aq","--filter","label="+LABEL)
                    and not run("docker","network","ls","-q","--filter","label="+LABEL), "Fixture remains")
            checks["fixtureCleanup"] = True
            after = post.production_fingerprint(observed, deployed)
            save(out/"production-after.json",after)
            require(after == before and verify_candidates() == protected, "Production or protected images changed")
            checks["productionUnchanged"] = True
            require(run("git","rev-parse","HEAD") == head and not run("git","status","--porcelain"),
                    "Repository changed")
            checks["sourceUnchanged"] = True
        except BaseException as error:
            cleanup.append("Final verification: " + type(error).__name__)
        for path in out.iterdir():
            if path.is_file() and path.suffix in (".json",".log"):
                raw = path.read_text()
                if password in raw:
                    path.write_text(redact(raw))
                    cleanup.append("Redacted private evidence: " + path.name)
        required = ("candidateSpeechTiming","privateDatabaseSeed","candidateStudioStartup","browserSubmit",
                    "durableSelection","candidateWorkerPublication","browserVerify","isolatedNetwork",
                    "fixtureCleanup","productionUnchanged","sourceUnchanged")
        passed = failure is None and not cleanup and all(checks.get(k) is True for k in required)
        save(out/"outcome.json", {"task":"FP-059","slice":"exact-candidate-runtime",
             "commit":head,"passed":passed,"failure":failure,"cleanupErrors":cleanup,
             "checks":checks,"candidateImages":IMAGES,"realHostedRequests":0,"realLocalModelRequests":0,
             "ownerApprovedBoundedLocalUse":True,"productionDeploymentPerformed":False,
             "productionMigrationPerformed":False,"productionPacingPolicyActivated":False,
             "editorialApproval":False,"fullAudiovisualQualification":False})
        with (out/"SHA256SUMS").open("x") as manifest:
            for path in sorted(out.iterdir()):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(r.digest(path)+"  "+path.name+"\n")
        print((out/"outcome.json").read_text(),flush=True)
        print("Evidence directory:",out,flush=True)
        print("Manifest SHA-256:",r.digest(out/"SHA256SUMS"),flush=True)
    require(passed,"Candidate runtime qualification incomplete")


if __name__ == "__main__":
    with (ROOT/"tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        main()
