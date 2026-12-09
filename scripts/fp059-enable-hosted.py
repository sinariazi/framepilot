#!/usr/bin/env python3
"""Enable qualified hosted Worker capability, not a paid job; preserve local state."""
import fcntl
import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "real", ROOT / "scripts/fp059-real-local-documentary.py")
real = importlib.util.module_from_spec(spec)
spec.loader.exec_module(real)
live, old, r, b = real.live, real.old, real.r, real.b
run, require, save, cutover = real.run, real.require, real.save, real.cutover
deployment = live.deployment
FAILED = "bc73c0d2f21c78d9a1bbdadcecc4ae5dfd7ddd9c07f6c1befaa7396e40e0d198"
JOB = "f89b1e5f-68d4-4817-a505-e24fcc35be4f"
FLAG = "FRAMEPILOT_ENABLE_HOSTED_GENERATION"
KEY = "AI_GATEWAY_API_KEY"
PACING = "FRAMEPILOT_ENABLE_CALIBRATED_PACING"


def main():
    raise SystemExit("Historical Qwen4 live execution is retired; existing evidence remains available.")
    require(sys.argv[1:] == ["--enable-hosted-capability"], "Explicit local capability opt-in required")
    head, state, before, result = real.preflight()
    db = real.boundary(state, before, result)
    require(len(b.verify_manifest(real.OUT, FAILED)) == 12, "Failed evidence inventory differs")
    failure = r.read(real.OUT / "outcome.json")
    require(failure["passed"] is False and failure["jobId"] == JOB
            and failure["status"] == "failed" and failure["attempt"] == 3
            and failure["historicalDataVerified"] is True, "Failed job evidence differs")
    require(real.http_json(3000, "/api/v1/jobs/" + JOB) ==
            r.read(real.OUT / "terminal-job.json"), "Failed job changed")
    require(real.http_json(3000, "/api/v1/revisions/" + failure["revisionId"]) ==
            r.read(real.OUT / "terminal-state.json"), "Failed draft changed")
    binding = r.read(real.OUT / "binding.json")
    studio = state["applications"]["studio"]["id"]
    worker = state["applications"]["worker"]["id"]
    image = live.IMAGES["worker"]
    original = old.verify_service(worker, "worker", image)
    original_runtime = old.runtime(original)
    env = old.environment(original)
    require(env.get(PACING) == "1" and deployment.disabled(dict(env, **{PACING: "0"})),
            "Existing Worker configuration differs")
    require(not any((ROOT / n).exists() or (ROOT / n).is_symlink() for n in (
        "compose.override.yaml", "compose.override.yml",
        "docker-compose.override.yaml", "docker-compose.override.yml")), "Unexpected Compose override")
    live.post.binding.build.fixture_clear()
    live.post.binding.build.resources(18)
    live.storage_diagnostics(state)
    require(not (ROOT / "data/.native-illustration.lock").exists()
            and not (ROOT / "data/.native-illustration.lock").is_symlink(), "Native writer lock present")
    # Resolve the secret without printing it or passing it as a command argument.
    proc = subprocess.run(["node", "--input-type=module", "-e",
        'import {readFileSync} from "node:fs"; import {parseEnv} from "node:util";'
        'process.stdout.write(process.env.AI_GATEWAY_API_KEY ?? parseEnv(readFileSync(".env","utf8")).AI_GATEWAY_API_KEY ?? "");'],
        cwd=ROOT, stdin=subprocess.DEVNULL, capture_output=True, timeout=15)
    require(proc.returncode == 0, "Cannot read local Gateway credential")
    key = proc.stdout.decode()
    require(bool(key) and len(key) <= 4096 and not re.search(r"\s|[\"']", key)
            and not re.match(r"^(?:your_.*(?:key|here).*|replace_.*|gw_xxx)$", key, re.I),
            "Set a valid local Gateway key in ignored .env; never paste it into chat")

    def compose(enabled, *args):
        command = list(deployment.COMPOSE) + ["-f", str(ROOT / "compose.fp059-pacing.yaml")]
        if enabled:
            command += ["-f", str(ROOT / "compose.fp059-hosted.yaml")]
        proc = subprocess.run([*command, *args], cwd=ROOT,
                              env=dict(deployment.ENV, AI_GATEWAY_API_KEY=key if enabled else ""),
                              stdin=subprocess.DEVNULL, capture_output=True, timeout=180)
        require(proc.returncode == 0, "Compose operation failed: " + args[0])
        return proc.stdout.decode().strip()

    base_cfg = json.loads(compose(False, "config", "--format", "json"))
    enabled_cfg = json.loads(compose(True, "config", "--format", "json"))
    expected = json.loads(json.dumps(base_cfg))
    base_env = expected["services"]["worker"]["environment"]
    require(all(env.get(k) == str(v) for k, v in base_env.items())
            and base_env.get(PACING) == "1" and base_env.get(FLAG) == "0"
            and not base_env.get(KEY), "Disabled Compose configuration differs")
    base_env.update({FLAG: "1", KEY: key})
    require(enabled_cfg == expected, "Hosted override changes more than credential and enable flag")
    require(enabled_cfg["services"]["worker"].get("image") in (
        None, "framepilot-worker", "framepilot-worker:latest"), "Unexpected Worker image reference")

    def snapshot():
        db_obj = old.verify_service(db, "db", state["db"]["image"])
        studio_obj = old.verify_service(studio, "studio", live.IMAGES["studio"])
        require(old.service_id("db") == db and old.service_id("studio") == studio
                and db_obj["State"]["Running"] and studio_obj["State"]["Running"]
                and db_obj["State"]["Health"]["Status"] == "healthy"
                and studio_obj["State"]["Health"]["Status"] == "healthy"
                and db_obj["State"]["StartedAt"] == state["db"]["started"]
                and studio_obj["State"]["StartedAt"] == state["applications"]["studio"]["started"],
                "Database or Studio identity changed")
        old.safe_runtime(studio_obj, "studio")
        require(deployment.disabled(old.environment(studio_obj)), "Studio hosted configuration changed")
        r.idle(db, "framepilot")
        old.pre.check_reservations(db, "framepilot")
        oids = json.loads(cutover.db_sql(db, "postgres", "SELECT json_object_agg(datname,oid::int) "
             "FROM pg_database WHERE datname IN ('framepilot','fp061_previous','fp061_shadow','fp061_migrated')"))
        value = {"oids": oids, "active": cutover.data(db, "framepilot"),
                 "retained": cutover.data(db, "fp061_previous"), "media": r.media_inventory(ROOT / "data"),
                 "configuration": r.digest(ROOT / ".env"), "models": {p: r.digest(ROOT / p) for p in r.MODELS}}
        require(all(value[k] == state[k] for k in ("oids", "retained", "media", "configuration", "models"))
                and value["active"]["ledger"] == state["active"]["ledger"], "Historical boundary changed")
        live.verify_images(result)
        return value

    baseline = snapshot()
    history = r.historical(deployment.ORIGIN, binding["historicalIds"], ROOT / "data")
    require(b.digest_json(history) == binding["historicalHash"], "Historical API changed")
    out = Path(tempfile.mkdtemp(prefix="fp059-hosted-capability-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "binding.json", {"failedManifest": FAILED, "activationManifest": real.ACTIVATION_HASH,
         "dataFingerprint": b.digest_json(baseline), "candidateImages": live.IMAGES,
         "paidJobSubmitted": False, "credentialRecorded": False})
    mutated = False
    rollback = False
    passed = False
    error = None
    cleanup = []

    def stop():
        cid = compose(False, "ps", "-a", "-q", "worker")
        if not cid:
            return
        require("\n" not in cid, "Ambiguous Worker identity")
        obj = old.verify_service(cid, "worker", image)
        if obj["State"]["Running"]:
            run("docker", "stop", "--time", "45", cid, timeout=70)
        require(not old.info(cid)["State"]["Running"], "Worker did not stop")

    def recreate(enabled):
        compose(enabled, "up", "--no-start", "--no-deps", "--no-build",
                "--pull", "never", "--force-recreate", "worker")
        cid = old.service_id("worker")
        obj = old.verify_service(cid, "worker", image)
        old.safe_runtime(obj, "worker")
        expected_runtime = json.loads(json.dumps(original_runtime))
        if enabled:
            expected_runtime["environment"].update({FLAG: "1", KEY: key})
        actual = old.runtime(obj)
        require(not obj["State"]["Running"]
                and {k: v for k, v in actual.items() if k != "networks"} ==
                    {k: v for k, v in expected_runtime.items() if k != "networks"},
                "Worker runtime differs beyond authorized hosted fields")
        require(snapshot() == baseline, "Production changed before Worker start")
        run("docker", "start", cid)
        old.wait_ready(studio, cid)
        require(old.runtime(old.verify_service(cid, "worker", image)) == expected_runtime,
                "Running Worker runtime differs")
        require(snapshot() == baseline, "Production changed during Worker recreation")
        require(b.digest_json(r.historical(deployment.ORIGIN, binding["historicalIds"], ROOT / "data"))
                == binding["historicalHash"], "Historical API changed")
        return cid

    try:
        require(snapshot() == baseline, "Production changed")
        mutated = True
        print("Recreating only the existing Worker with hosted capability.", flush=True)
        stop()
        require(snapshot() == baseline, "Production changed while stopping Worker")
        cid = recreate(True)
        save(out / "worker.json", {"id": cid, "image": image, "hostedEnabled": True,
             "calibratedPacingEnabled": True, "credentialPresent": True})
        require(run("git", "rev-parse", "HEAD") == head and not run("git", "status", "--porcelain"),
                "Repository changed")
        passed = True
    except BaseException as exc:
        error = type(exc).__name__
        print("Hosted capability activation failed:", error, flush=True)
        if mutated:
            try:
                stop()
                require(snapshot() == baseline, "Data changed; refusing automatic rollback")
                recreate(False)
                rollback = True
            except BaseException as exc2:
                cleanup.append("Rollback incomplete: " + type(exc2).__name__)
                try:
                    stop()
                except BaseException as exc3:
                    cleanup.append("Stop incomplete: " + type(exc3).__name__)
    finally:
        save(out / "outcome.json", {"task": "FP-059", "commit": head, "passed": passed,
             "failure": error, "cleanupErrors": cleanup, "rollbackVerified": rollback,
             "hostedCapabilityEnabled": passed, "paidJobSubmitted": False,
             "calibratedPacingEnabled": True if passed or rollback else None,
             "imageRebuildPerformed": False, "productionMigrationPerformed": False})
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.iterdir()):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(r.digest(path) + "  " + path.name + "\n")
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", r.digest(out / "SHA256SUMS"), flush=True)
    require(passed, "Hosted capability activation not accepted; review evidence")


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
