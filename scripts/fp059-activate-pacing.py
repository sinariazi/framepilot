#!/usr/bin/env python3
"""Explicit local Worker pacing opt-in; no image rebuild, migration or inference."""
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
spec = importlib.util.spec_from_file_location("live", ROOT / "scripts/fp059-live-boundary.py")
live = importlib.util.module_from_spec(spec)
spec.loader.exec_module(live)
run, require, save, r, old = live.run, live.require, live.save, live.r, live.old
deployment, cutover, b = live.deployment, live.cutover, live.b
PRIOR = ROOT / "tmp/fp059-live-boundary-sem11a79"
MANIFEST = "1db7b397f32f8f7ac27b954bedee1e0f5078aa5534255c1b11bc5f5ec70f5f61"
PRIOR_COMMIT = "24b6ce5ee7ee70496ed901c327957544e915dc4c"
PROFILE = "kokoro-af-sarah-en-us-1.0-fp059-v1"
FLAG = "FRAMEPILOT_ENABLE_CALIBRATED_PACING"
OVERRIDE = ROOT / "compose.fp059-pacing.yaml"
PROBE = r"""
import assert from "node:assert/strict";
globalThis.fetch = async () => { throw Error("Network forbidden during pacing probe"); };
const { preflightGenerationPacing, verifyCalibratedSpeech } =
  await import("./src/documentary-pacing.ts");
const { DOCUMENTARY_PACING_PROFILE: profile } = await import("@framepilot/ai");
assert.equal(profile.id, "kokoro-af-sarah-en-us-1.0-fp059-v1");
assert.equal(process.env.FRAMEPILOT_ENABLE_CALIBRATED_PACING ?? "0", process.argv[1]);
assert.equal(process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION ?? "0", "0");
assert.equal(process.env.AI_GATEWAY_API_KEY ?? "", "");
assert.equal(process.env.FRAMEPILOT_ALLOW_REMOTE_OLLAMA ?? "0", "0");
const signal = AbortSignal.timeout(60000);
const brief = {targetDurationSec: 900, language: "en"};
await preflightGenerationPacing("/app", brief, undefined, signal);
await verifyCalibratedSpeech("/app", {
  provider: profile.provider, voiceId: profile.voiceId,
  speed: profile.speed, language: "en"
}, signal);
if (process.argv[1] === "1") {
  await preflightGenerationPacing("/app", brief, profile.id, signal);
} else {
  await assert.rejects(preflightGenerationPacing("/app", brief, profile.id, signal),
    /Calibrated documentary pacing is disabled/);
}
console.log(JSON.stringify({profileId: profile.id, enabled: process.argv[1] === "1",
  speechFingerprintsVerified: true, legacyPreflightPassed: true}));
"""


def compose(enabled, *args):
    command = list(deployment.COMPOSE)
    if enabled:
        command += ["-f", str(OVERRIDE)]
    proc = subprocess.run([*command, *args], cwd=ROOT, env=deployment.ENV,
                          stdin=subprocess.DEVNULL, capture_output=True, timeout=180)
    require(proc.returncode == 0, "Compose operation failed: " + args[0])
    return proc.stdout.decode().strip()


def probe(cid, enabled):
    proc = subprocess.run(["docker", "exec", "--workdir", "/app/apps/worker", cid,
                           "node", "--import", "tsx", "--input-type=module", "-e",
                           PROBE, "1" if enabled else "0"],
                          stdin=subprocess.DEVNULL, capture_output=True, timeout=90)
    require(proc.returncode == 0, "Worker pacing preflight failed")
    value = json.loads(proc.stdout)
    require(value == {"profileId": PROFILE, "enabled": enabled,
                      "speechFingerprintsVerified": True, "legacyPreflightPassed": True},
            "Unexpected pacing probe result")
    return value


def main():
    require(sys.argv[1:] == ["--activate-local-calibrated-pacing"],
            "Explicit owner opt-in required; keep all FramePilot writers closed")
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
    require(head == run("git", "rev-parse", "origin/main") and run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain"), "Expected synchronized clean main")
    require(not run("git", "diff", "--name-only", live.candidate.BASE, head, "--",
                    "apps", "packages", "examples", "Dockerfile", ".dockerignore", "compose.yaml",
                    "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc"),
            "Candidate application source changed")
    require(b.verify_manifest(PRIOR, MANIFEST) == {"docker-disk-usage.txt", "outcome.json",
                "production-fingerprint.json", "storage-diagnostics.json"}, "Live evidence differs")
    prior = r.read(PRIOR / "outcome.json")
    require(prior["commit"] == PRIOR_COMMIT and prior["passed"] is True
            and prior["productionUnchanged"] is True and prior["storageWarningClassified"] is True
            and prior["candidateImages"] == live.IMAGES
            and prior["cutoverManifestSha256"] == live.MANIFEST
            and prior["productionPacingPolicyActivated"] is False
            and prior["realHostedRequests"] == prior["realLocalModelRequests"] == 0,
            "Live acceptance differs")
    baseline, before, result = live.accepted_evidence()
    state = live.fingerprint(baseline, before, result)
    require(state == r.read(PRIOR / "production-fingerprint.json"), "Live boundary changed")
    live.post.binding.build.fixture_clear()
    resources = live.post.binding.build.resources(18)
    require(not (ROOT / "data/.native-illustration.lock").exists()
            and not (ROOT / "data/.native-illustration.lock").is_symlink(), "Native writer lock present")
    db, studio, worker = state["db"]["id"], state["applications"]["studio"]["id"], state["applications"]["worker"]["id"]
    image = live.IMAGES["worker"]
    original = old.verify_service(worker, "worker", image)
    original_runtime = old.runtime(original)
    original_env = old.environment(original)
    require(deployment.disabled(original_env), "Existing Worker is not disabled")
    base_cfg = json.loads(compose(False, "config", "--format", "json"))
    enabled_cfg = json.loads(compose(True, "config", "--format", "json"))
    expected = json.loads(json.dumps(base_cfg))
    base_env = expected["services"]["worker"]["environment"]
    require(deployment.disabled(base_env)
            and all(original_env.get(k) == str(v) for k, v in base_env.items()),
            "Base Worker configuration differs")
    base_env[FLAG] = "1"
    require(enabled_cfg == expected, "Pacing override changes more than the intended Worker flag")
    require(enabled_cfg["services"]["worker"].get("image") in (
        None, "framepilot-worker", "framepilot-worker:latest"), "Unexpected Worker image reference")
    disabled_probe = probe(worker, False)
    out = Path(tempfile.mkdtemp(prefix="fp059-pacing-activation-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", state)
    save(out / "disabled-probe.json", disabled_probe)
    save(out / "activation-binding.json", {"liveManifestSha256": MANIFEST, "profileId": PROFILE,
         "overrideSha256": r.digest(OVERRIDE), "candidateImages": live.IMAGES,
         "resources": resources, "hostedGenerationAuthorized": False})
    phase = "pre-mutation"
    failure = None
    errors = []
    mutation = False
    rollback = False
    accepted = False

    def checkpoint(value):
        nonlocal phase
        phase = value
        temporary = out / "phase.next"
        save(temporary, {"phase": phase, "workerImage": image, "profileId": PROFILE})
        temporary.replace(out / "phase.json")
        print("Phase:", phase, flush=True)

    def verify_data():
        db_obj = old.verify_service(db, "db", state["db"]["image"])
        require(old.service_id("db") == db and db_obj["State"]["Running"]
                and db_obj["State"]["StartedAt"] == state["db"]["started"]
                and old.old_cutover.mounts(db_obj) == state["db"]["mounts"], "Database changed")
        studio_obj = old.verify_service(studio, "studio", live.IMAGES["studio"])
        require(old.service_id("studio") == studio and studio_obj["State"]["Running"]
                and studio_obj["State"]["StartedAt"] == state["applications"]["studio"]["started"],
                "Studio changed")
        oids = json.loads(cutover.db_sql(db, "postgres", "SELECT json_object_agg(datname,oid::int) "
             "FROM pg_database WHERE datname IN ('framepilot','fp061_previous','fp061_shadow','fp061_migrated')"))
        r.idle(db, "framepilot")
        old.pre.check_reservations(db, "framepilot")
        require(oids == state["oids"] and cutover.data(db, "framepilot") == state["active"]
                and cutover.data(db, "fp061_previous") == state["retained"]
                and r.media_inventory(ROOT / "data") == state["media"]
                and r.digest(ROOT / ".env") == state["configuration"]
                and {p: r.digest(ROOT / p) for p in r.MODELS} == state["models"],
                "Production data changed; manual reconciliation required")

    def stop_worker(allow_missing=False):
        cid = compose(False, "ps", "-a", "-q", "worker")
        if not cid and allow_missing:
            return
        require(cid and "\n" not in cid, "Worker identity ambiguous")
        obj = old.verify_service(cid, "worker", image)
        if obj["State"]["Running"]:
            run("docker", "stop", "--time", "45", cid, timeout=70)
        require(not old.info(cid)["State"]["Running"], "Worker did not stop")

    def expected_runtime(enabled):
        value = json.loads(json.dumps(original_runtime))
        if enabled:
            value["environment"][FLAG] = "1"
        return value

    def recreate(enabled):
        compose(enabled, "up", "--no-start", "--no-deps", "--no-build", "--pull", "never",
                "--force-recreate", "worker")
        cid = old.service_id("worker")
        obj = old.verify_service(cid, "worker", image)
        old.safe_runtime(obj, "worker")
        actual = old.runtime(obj)
        expected = expected_runtime(enabled)
        # Network attachment is checked after start; the configured mode is
        # part of the unchanged host settings and is checked before start.
        require(not obj["State"]["Running"]
                and {k: v for k, v in actual.items() if k != "networks"} ==
                    {k: v for k, v in expected.items() if k != "networks"},
                "Stopped Worker runtime differs beyond pacing flag")
        verify_data()
        run("docker", "start", cid)
        old.wait_ready(studio, cid)
        obj = old.verify_service(cid, "worker", image)
        require(old.runtime(obj) == expected, "Running Worker runtime differs")
        return cid

    def verify_live(cid, enabled):
        expected = json.loads(json.dumps(state))
        obj = old.verify_service(cid, "worker", image)
        expected["applications"]["worker"] = {"id": cid, "image": image,
                                                 "started": obj["State"]["StartedAt"]}
        actual = live.fingerprint(expected, before, result, worker_pacing_enabled=enabled)
        proof = probe(cid, enabled)
        storage = live.storage_diagnostics(actual)
        require(live.fingerprint(expected, before, result, worker_pacing_enabled=enabled) == actual,
                "Production changed during pacing verification")
        return actual, proof, storage

    try:
        require(live.fingerprint(baseline, before, result) == state, "Live boundary changed")
        checkpoint("quiescing-worker")
        mutation = True
        stop_worker()
        verify_data()
        checkpoint("enabling-worker-pacing")
        cid = recreate(True)
        checkpoint("verifying-enabled-worker")
        after, proof, storage = verify_live(cid, True)
        require(run("git", "rev-parse", "HEAD") == head and not run("git", "status", "--porcelain"),
                "Source changed")
        save(out / "production-after.json", after)
        save(out / "enabled-probe.json", proof)
        save(out / "storage-diagnostics.json", storage)
        checkpoint("accepted")
        accepted = True
    except BaseException as error:
        failure = type(error).__name__
        # Controlled RuntimeError messages from require() do not contain config
        # values; avoid arbitrary command/driver stderr in retained evidence.
        print("Activation failed:", failure, flush=True)
        if mutation:
            try:
                stop_worker(allow_missing=True)
                verify_data()
                checkpoint("restoring-disabled-worker")
                cid = recreate(False)
                after, proof, storage = verify_live(cid, False)
                save(out / "rollback-fingerprint.json", after)
                save(out / "rollback-probe.json", proof)
                checkpoint("rollback-verified")
                rollback = True
            except BaseException as err:
                errors.append("Rollback incomplete: " + type(err).__name__)
                try:
                    stop_worker(allow_missing=True)
                except BaseException as stop_error:
                    errors.append("Fail-closed stop incomplete: " + type(stop_error).__name__)
    finally:
        passed = accepted and not errors and failure is None
        save(out / "outcome.json", {"task": "FP-059", "slice": "pacing-activation",
             "commit": head, "phase": phase, "passed": passed, "failure": failure,
             "cleanupErrors": errors, "rollbackVerified": rollback,
             "candidateImages": live.IMAGES, "profileId": PROFILE,
             "liveManifestSha256": MANIFEST, "productionPacingPolicyActivated": passed,
             "productionWorkerRecreationAttempted": mutation,
             "productionMigrationPerformed": False, "imageRebuildPerformed": False,
             "realHostedRequests": 0, "realLocalModelRequests": 0,
             "editorialApproval": False, "fullAudiovisualQualification": False})
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.iterdir()):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(r.digest(path) + "  " + path.name + "\n")
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", r.digest(out / "SHA256SUMS"), flush=True)
    require(passed, "Pacing activation not accepted; review evidence before further operations")


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
