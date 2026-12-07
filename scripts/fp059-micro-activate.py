#!/usr/bin/env python3
"""Activate only the accepted private images; no inference, migration or rebuild."""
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
    "candidate", ROOT / "scripts/fp059-micro-release-candidates.py")
candidate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(candidate)
local, release = candidate.local, candidate.release
run, require, save = candidate.run, candidate.require, candidate.save
old, r, inspect = candidate.old, candidate.r, candidate.inspect
PARENTS = candidate.PARENTS
SERVICES = ("studio", "worker")
SOURCE = candidate.SOURCE
EVIDENCE = ROOT / "tmp/fp059-micro-release-7s7i8gq8"
MANIFEST = "ab4ae49ba06a81fba7d4be703411d4fa82da9e6b2474dd8e78d991e0b99b4d17"
BUILD_COMMIT = "c2d988127e54a05a9329f83a6bb9002c0e554be2"
IMAGES = {
    "studio": "sha256:3766041390c035ac980f384237526f2c9acfec7030df7697c80188542748a147",
    "worker": "sha256:93e883a76995c2f60989f347d01474ae6415e78c51b45a049bb93f3a1aa2314e",
}
TAGS = {s: "framepilot-" + s + ":fp059-micro-362d52c28aa2-7s7i8gq8" for s in SERVICES}
ALIASES = {s: "framepilot-" + s + ":latest" for s in SERVICES}
ROLLBACK = {s: "framepilot-" + s + ":fp059-micro-rollback-" + PARENTS[s][7:19]
            for s in SERVICES}
FLAGS = ("FRAMEPILOT_ENABLE_MICRO_DOCUMENTARY", "FRAMEPILOT_ENABLE_HOSTED_RECOVERY")
FLAG = "--activate-private-micro-accept-retained-security-risk"

PROBE = r"""
import assert from "node:assert/strict";
globalThis.fetch = async () => { throw Error("Network forbidden during activation probe"); };
const { preflightGenerationPacing } = await import("./src/documentary-pacing.ts");
const { preflightMicroDocumentary } = await import("./src/micro-documentary-generation.ts");
const { DOCUMENTARY_PACING_PROFILE: profile } = await import("@framepilot/ai");
assert.equal(profile.id, "kokoro-af-sarah-en-us-1.0-fp059-v1");
for (const name of ["FRAMEPILOT_ENABLE_CALIBRATED_PACING", "FRAMEPILOT_ENABLE_HOSTED_GENERATION", "FRAMEPILOT_ENABLE_MICRO_DOCUMENTARY", "FRAMEPILOT_ENABLE_HOSTED_RECOVERY"])
  assert.equal(process.env[name], "1");
assert.ok(process.env.AI_GATEWAY_API_KEY);
const brief = {targetDurationSec: 900, language: "en"};
await preflightGenerationPacing("/app", brief, profile.id, AbortSignal.timeout(60000));
preflightMicroDocumentary({input: {
  kind: "generate-storyboard", brief, pacingProfileId: profile.id,
  generationSelection: {provider: "ollama", documentaryEngine: "micro-documentary-v1"}
}});
console.log(JSON.stringify({profileId: profile.id, microEnabled: true,
  hostedRecoveryEnabled: true, speechFingerprintsVerified: true, realInference: false}));
"""


def read(path):
    return json.loads(path.read_text())


def verify_release():
    candidate.verify_evidence()
    release.b.verify_manifest(EVIDENCE, MANIFEST)
    outcome = read(EVIDENCE / "outcome.json")
    require(outcome["commit"] == BUILD_COMMIT
            and outcome["qualifiedSourceCommit"] == SOURCE
            and outcome["passed"] is True and outcome["failure"] is None
            and outcome["candidateTests"] == candidate.COUNTS
            and outcome["securityComparisonPassed"] == {s: True for s in SERVICES}
            and outcome["scannerCommandsRecorded"] == 10
            and outcome["productionUnchanged"] is True
            and not outcome["productionDeploymentPerformed"]
            and not outcome["productionMigrationPerformed"]
            and not outcome["securityQualificationPassed"]
            and outcome["realHostedRequests"] == outcome["realLocalModelRequests"] == 0,
            "Candidate release outcome differs")
    for s in SERVICES:
        require(outcome["candidateImages"][s] == {
            "tag": TAGS[s], "id": IMAGES[s], "parent": PARENTS[s]},
            "Candidate evidence identity differs")
        obj = inspect(TAGS[s])
        require(obj["Id"] == IMAGES[s] and obj["Architecture"] == "arm64"
                and obj["Os"] == "linux" and obj["Config"]["User"] == "node"
                and obj["Config"]["Labels"]["org.opencontainers.image.revision"] == SOURCE
                and not old.environment(obj).get("AI_GATEWAY_API_KEY"),
                "Candidate image identity or configuration differs")
        require(inspect(PARENTS[s])["Id"] == PARENTS[s], "Parent image unavailable")


def main():
    require(sys.argv[1:] == [FLAG], "Explicit private activation and retained-risk authorization required")
    require(date.today() < date(2027, 1, 5), "Private security exception requires review")
    require(run("uname", "-m") == "arm64"
            and run("docker", "context", "show") == "desktop-linux"
            and not any(os.environ.get(k) for k in (
                "DOCKER_HOST", "COMPOSE_FILE", "COMPOSE_ENV_FILES", "COMPOSE_PROJECT_NAME",
                "COMPOSE_PROFILES", "BUILDX_BUILDER")), "Unexpected environment")
    head = candidate.check_source()
    require(not run("git", "diff", "--name-only", BUILD_COMMIT, head, "--",
                    "compose.fp059-micro.yaml", "compose.fp059-pacing.yaml",
                    "compose.fp059-hosted.yaml"), "Activation overlays changed")
    verify_release()
    release.live.post.binding.build.fixture_clear()
    for label in (candidate.LABEL, "framepilot.fp059.micro-integration",
                  "framepilot.fp059.hosted-micro-integration"):
        require(not run("docker", "ps", "-aq", "--filter", "label=" + label)
                and not run("docker", "network", "ls", "-q", "--filter", "label=" + label),
                "Existing qualification fixture")
    require(run("ollama", "ps").splitlines()[1:] == [], "Ollama model already loaded")
    before = candidate.snapshot()
    # JSON serialization normalizes tuples in the recorded service fingerprint.
    require(json.loads(json.dumps(before)) == read(EVIDENCE / "production-after.json")
            == read(EVIDENCE / "production-before.json"), "Production changed since candidate build")
    require(before["aliases"] == PARENTS, "Parent aliases changed")
    db = before["services"]["db"][0]
    originals = {}
    for s in SERVICES:
        cid, image, started = before["services"][s]
        require(image == PARENTS[s], "Unexpected parent image")
        obj = old.verify_service(cid, s, image)
        old.safe_runtime(obj, s)
        originals[s] = old.runtime(obj)
        require(obj["State"]["StartedAt"] == started, "Parent service changed")
    worker_env = originals["worker"]["environment"]
    key = worker_env.get("AI_GATEWAY_API_KEY")
    require(key and worker_env.get("FRAMEPILOT_ENABLE_HOSTED_GENERATION") == "1"
            and worker_env.get("FRAMEPILOT_ENABLE_CALIBRATED_PACING") == "1"
            and all(worker_env.get(flag, "0") == "0" for flag in FLAGS)
            and not originals["studio"]["environment"].get("AI_GATEWAY_API_KEY"),
            "Unexpected existing provider configuration")
    cutover = release.hosted.cutover
    origin = release.live.deployment.ORIGIN
    ids = r.inventory_ids(db, "framepilot")
    historical = r.historical(origin, ids, ROOT / "data")
    models = {p: r.digest(ROOT / p) for p in r.MODELS}
    db_obj = old.info(db)
    require(db_obj["State"]["Health"]["Status"] == "healthy", "Database not healthy")

    def compose(enabled, *args):
        command = list(release.live.deployment.COMPOSE) + [
            "-f", str(ROOT / "compose.fp059-pacing.yaml"),
            "-f", str(ROOT / "compose.fp059-hosted.yaml")]
        if enabled:
            command += ["-f", str(ROOT / "compose.fp059-micro.yaml")]
        env = dict(release.live.deployment.ENV, AI_GATEWAY_API_KEY=key)
        env.update({flag: "0" for flag in FLAGS})
        proc = subprocess.run([*command, *args], cwd=ROOT, env=env,
                              stdin=subprocess.DEVNULL, capture_output=True, timeout=180)
        require(proc.returncode == 0, "Compose operation failed: " + args[0])
        return proc.stdout.decode().strip()

    def expected_runtime(service, enabled):
        # Do not record the environment in evidence (contains credentials).
        obj = json.loads(json.dumps(originals[service]))
        if service == "worker":
            for flag in FLAGS:
                obj["environment"][flag] = "1" if enabled else "0"
        return obj

    for enabled in (False, True):
        cfg = json.loads(compose(enabled, "config", "--format", "json"))["services"]
        require(set(cfg) == {"db", *SERVICES}, "Unexpected Compose services")
        for s in SERVICES:
            want = expected_runtime(s, enabled)["environment"]
            require(all(want.get(k) == str(v) for k, v in cfg[s]["environment"].items())
                    and cfg[s].get("image") in (None, "framepilot-" + s, ALIASES[s]),
                    "Effective application configuration changed")
    require(local.identities() == before["services"], "Parent service changed during preflight")
    out = Path(tempfile.mkdtemp(prefix="fp059-micro-activation-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    save(out / "authorization.json", {
        "qualifiedSourceCommit": SOURCE, "candidateManifest": MANIFEST,
        "privateLocalUseOnly": True, "retainedSecurityRiskAcceptedByFlag": True,
        "securityReviewBy": "2027-01-05", "publicDeploymentAuthorized": False,
        "paidJobAuthorized": False, "parentImages": PARENTS, "rollbackTags": ROLLBACK,
        "candidateImages": IMAGES})
    phase = "pre-mutation"
    mutated = passed = rolled_back = False
    failure = None
    cleanup = []

    def checkpoint(value):
        nonlocal phase
        phase = value
        temp = out / "phase.next"
        save(temp, {"phase": phase})
        temp.replace(out / "phase.json")
        print("Phase:", phase, flush=True)

    def verify_data():
        require(old.service_id("db") == db, "Database container changed")
        current = old.info(db)
        require(current["Image"] == db_obj["Image"]
                and current["State"]["StartedAt"] == db_obj["State"]["StartedAt"]
                and current["State"]["Health"]["Status"] == "healthy"
                and current["Mounts"] == db_obj["Mounts"],
                "Database runtime changed")
        r.idle(db, "framepilot")
        old.pre.check_reservations(db, "framepilot")
        require(cutover.data(db, "framepilot") == before["active"]
                and cutover.data(db, "fp061_previous") == before["retained"]
                and r.media_inventory(ROOT / "data") == before["media"]
                and r.digest(ROOT / ".env") == before["configuration"]
                and {p: r.digest(ROOT / p) for p in r.MODELS} == models,
                "Production data or configuration changed")

    def stop_apps(allow_missing=False):
        errors = []
        # Stop Studio first to prevent new browser submissions.
        for s in SERVICES:
            try:
                ref = compose(False, "ps", "-a", "-q", s)
                if not ref and allow_missing:
                    continue
                require(ref and "\n" not in ref, "Missing or ambiguous application")
                obj = old.info(ref)
                cid = obj["Id"]
                require(obj["Image"] in (PARENTS[s], IMAGES[s]), "Unexpected application image")
                old.verify_service(cid, s, obj["Image"])
                if obj["State"]["Running"]:
                    run("docker", "stop", "--time", "45", cid, timeout=70)
                require(not old.info(cid)["State"]["Running"], "Application did not stop")
            except BaseException as error:
                errors.append(s + ": " + type(error).__name__)
        require(not errors, "Application quiescence incomplete: " + ", ".join(errors))

    def verify_apps(images, enabled, running):
        current = {}
        for s in SERVICES:
            cid = old.service_id(s)
            obj = old.verify_service(cid, s, images[s])
            old.safe_runtime(obj, s)
            actual = old.runtime(obj)
            wanted = expected_runtime(s, enabled)
            require(obj["State"]["Running"] == running
                    and {k: v for k, v in actual.items() if k != "networks"} ==
                        {k: v for k, v in wanted.items() if k != "networks"}
                    and (not running or actual["networks"] == wanted["networks"]),
                    "Application runtime changed: " + s)
            require(inspect(ALIASES[s])["Id"] == images[s]
                    and inspect(ROLLBACK[s])["Id"] == PARENTS[s], "Image alias differs")
            current[s] = cid
        return current

    def deploy(images, enabled):
        for s in SERVICES:
            require(inspect(ALIASES[s])["Id"] in (PARENTS[s], IMAGES[s]),
                    "Unexpected live alias")
            run("docker", "image", "tag", images[s], ALIASES[s])
        compose(enabled, "up", "--no-start", "--no-deps", "--no-build",
                "--pull", "never", "--force-recreate", *SERVICES)
        current = verify_apps(images, enabled, False)
        verify_data()
        for s in SERVICES:
            run("docker", "start", current[s])
        old.wait_ready(current["studio"], current["worker"])
        require(verify_apps(images, enabled, True) == current, "Application identity changed")
        verify_data()
        require(r.historical(origin, ids, ROOT / "data") == historical,
                "Historical API/media readback changed")
        return current

    try:
        verify_data()
        for s in SERVICES:
            existing = run("docker", "image", "ls", "--no-trunc", "--quiet", ROLLBACK[s])
            require(not existing or existing == PARENTS[s], "Rollback tag already points elsewhere")
            run("docker", "image", "tag", PARENTS[s], ROLLBACK[s])
            require(inspect(ROLLBACK[s])["Id"] == PARENTS[s], "Rollback image unavailable")
        checkpoint("quiescing-applications")
        mutated = True
        stop_apps()
        verify_data()
        checkpoint("activating-qualified-images")
        current = deploy(IMAGES, True)
        checkpoint("read-only-capability-probe")
        raw = run("docker", "exec", current["worker"], "node", "--import", "tsx",
                  "--input-type=module", "-e", PROBE, timeout=90)
        probe = json.loads(raw)
        require(probe == {"profileId": "kokoro-af-sarah-en-us-1.0-fp059-v1",
                         "microEnabled": True, "hostedRecoveryEnabled": True,
                         "speechFingerprintsVerified": True, "realInference": False},
                "Micro capability probe differs")
        save(out / "capability-probe.json", probe)
        verify_data()
        after = candidate.snapshot()
        require(all(after[k] == before[k] for k in ("active", "retained", "media", "configuration"))
                and after["aliases"] == IMAGES and after["services"]["db"] == before["services"]["db"],
                "Post-activation data changed")
        require(candidate.check_source() == head, "Source changed")
        verify_release()
        save(out / "production-after.json", after)
        checkpoint("accepted")
        passed = True
    except BaseException as error:
        # Never output resolved secrets, arbitrary stderr or environment values.
        failure = type(error).__name__
        print("Activation stopped in", phase + ":", failure, flush=True)
        if mutated:
            try:
                stop_apps(allow_missing=True)
                verify_data()
                checkpoint("restoring-parent-images")
                current = deploy(PARENTS, False)
                save(out / "rollback.json", {"applications": current,
                     "snapshot": candidate.snapshot(), "verified": True})
                checkpoint("rollback-verified")
                rolled_back = True
            except BaseException as error:
                cleanup.append("Rollback incomplete: " + type(error).__name__)
                try:
                    stop_apps(allow_missing=True)
                except BaseException as stop_error:
                    cleanup.append("Fail-closed stop incomplete: " + type(stop_error).__name__)
    finally:
        passed = passed and not cleanup
        save(out / "outcome.json", {"task": "FP-059", "commit": head,
             "qualifiedSourceCommit": SOURCE, "candidateManifest": MANIFEST,
             "phase": phase, "passed": passed, "failure": failure, "cleanupErrors": cleanup,
             "candidateImages": IMAGES, "rollbackImages": PARENTS, "rollbackTags": ROLLBACK,
             "rollbackVerified": rolled_back, "productionDeploymentAttempted": mutated,
             "productionDeploymentAccepted": passed, "productionMigrationPerformed": False,
             "productionMicroDocumentaryActivated": passed, "hostedRecoveryActivated": passed,
             "securityQualificationPassed": False, "paidJobSubmitted": False,
             "realHostedRequests": 0, "realLocalModelRequests": 0, "editorialApproval": False})
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.iterdir()):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(r.digest(path) + "  " + path.name + "\n")
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", r.digest(out / "SHA256SUMS"), flush=True)
    require(passed, "Activation not accepted; review retained evidence")


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
