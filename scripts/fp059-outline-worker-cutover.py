#!/usr/bin/env python3
"""Explicit exact-image private Worker cutover; no migration or paid submission."""
import fcntl
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "reconcile", ROOT / "scripts/fp059-outline-worker-reconcile.py")
rec = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rec)
candidate, hosted, live, old, r, b = rec.candidate, rec.hosted, rec.live, rec.old, rec.r, rec.b
run, require, save = rec.run, rec.require, rec.save
RECON = ROOT / "tmp/fp059-outline-worker-reconciled-7xs9_m1m"
RECON_HASH = "5e3185d4e6888d51e60f267059ba48636a421696cf90e640393c5e510624c7e4"
RECON_COMMIT = "475b7bc497b4f3c67c2438773ff9e58bed98cdf7"
PARENT = live.IMAGES["worker"]
IMAGE = rec.IMAGE
ALIAS = "framepilot-worker:latest"
ROLLBACK = "framepilot-worker:fp059-outline-rollback-" + PARENT[7:19]
FLAG = "--apply-exact-private-worker-accept-retained-security-risk"


def main():
    require(sys.argv[1:] == [FLAG],
            "Explicit owner authorization of this exact private image and residual risk required")
    head, state, db = hosted.preflight(qualified_source=candidate.SOURCE)
    require(b.verify_manifest(rec.PRIOR, rec.MANIFEST) == rec.FILES, "Original evidence differs")
    require(b.verify_manifest(RECON, RECON_HASH) ==
            {"binding.json", "normalized-test-log.txt", "outcome.json"},
            "Reconciliation evidence differs")
    proof = r.read(RECON / "outcome.json")
    require(proof["commit"] == RECON_COMMIT and proof["passed"] is True
            and proof["candidateImage"] == IMAGE and proof["candidateTag"] == rec.TAG
            and proof["originalManifest"] == rec.MANIFEST
            and proof["ansiFalseNegativeConfirmed"] is True
            and proof["focusedTestsPassed"] == 132 and proof["testFilesPassed"] == 4
            and proof["originalTestProcessSucceeded"] is True
            and proof["scannerCommandsVerified"] == 8
            and proof["vulnerabilityRecords"] == 154
            and proof["newOrChangedVulnerabilityRecords"] == 0
            and proof["productionUnchanged"] is True
            and not proof["securityQualificationPassed"]
            and not proof["securityExceptionInherited"]
            and not proof["riskDispositionApproved"]
            and not proof["productionDeploymentPerformed"]
            and proof["realHostedRequests"] == proof["realLocalModelRequests"] == 0,
            "Reconciliation outcome differs")
    binding = r.read(RECON / "binding.json")
    baseline = r.read(rec.PRIOR / "production-after.json")
    require(baseline == r.read(rec.PRIOR / "production-before.json")
            and b.digest_json(baseline) == binding["productionFingerprintHash"]
            and binding["candidateImage"] == IMAGE and binding["originalManifest"] == rec.MANIFEST
            and binding["qualifiedSourceCommit"] == candidate.SOURCE,
            "Production or source binding differs")
    require(candidate.verify_test_totals((rec.PRIOR / "candidate-tests.log").read_text()) ==
            (RECON / "normalized-test-log.txt").read_text(), "Test evidence differs")
    require(len(b.verify_manifest(hosted.OUT, candidate.FAILED)) == 13
            and r.digest(ROOT / "data/hosted-generation" /
                         (candidate.FAILED_JOB + ".jsonl")) == candidate.JOURNAL,
            "Failed hosted evidence differs")
    failed = r.read(hosted.OUT / "outcome.json")
    require(hosted.real.http_json(3000, "/api/v1/jobs/" + candidate.FAILED_JOB) ==
            r.read(hosted.OUT / "terminal-job.json")
            and hosted.real.http_json(3000, "/api/v1/revisions/" + failed["revisionId"]) ==
            r.read(hosted.OUT / "terminal-state.json"), "Failed hosted draft differs")
    require(not (ROOT / "data/.native-illustration.lock").exists()
            and not (ROOT / "data/.native-illustration.lock").is_symlink(), "Native writer lock present")
    live.post.binding.build.fixture_clear()
    live.post.binding.build.resources(18)
    require(not run("docker", "ps", "-aq", "--filter", "label=" + candidate.LABEL),
            "Candidate fixture remains")
    _, _, accepted = live.accepted_evidence()
    protected = live.verify_images(accepted)
    require(protected == r.read(rec.PRIOR / "build-boundary.json")["protectedImages"],
            "Protected image binding differs")
    inspect = live.post.binding.build.inspect
    obj = inspect(rec.TAG)
    require(obj["Id"] == IMAGE and obj["Architecture"] == "arm64" and obj["Os"] == "linux"
            and obj["Config"]["User"] == "node"
            and obj["Config"]["Labels"]["org.opencontainers.image.revision"] == candidate.SOURCE
            and not old.environment(obj).get("AI_GATEWAY_API_KEY"), "Candidate metadata differs")
    studio = baseline["services"]["studio"]["id"]
    worker = baseline["services"]["worker"]["id"]
    require(db == baseline["services"]["db"]["id"] and old.service_id("worker") == worker,
            "Original service identity changed")
    original = old.verify_service(worker, "worker", PARENT)
    old.safe_runtime(original, "worker")
    runtime = old.runtime(original)
    env = old.environment(original)
    key = env.get("AI_GATEWAY_API_KEY")
    require(key and env.get("FRAMEPILOT_ENABLE_HOSTED_GENERATION") == "1"
            and env.get("FRAMEPILOT_ENABLE_CALIBRATED_PACING") == "1", "Hosted or pacing capability differs")

    def compose(*args):
        command = list(live.deployment.COMPOSE) + [
            "-f", str(ROOT / "compose.fp059-pacing.yaml"),
            "-f", str(ROOT / "compose.fp059-hosted.yaml")]
        proc = subprocess.run([*command, *args], cwd=ROOT,
                              env=dict(live.deployment.ENV, AI_GATEWAY_API_KEY=key),
                              stdin=subprocess.DEVNULL, capture_output=True, timeout=180)
        require(proc.returncode == 0, "Compose operation failed: " + args[0])
        return proc.stdout.decode().strip()

    cfg = json.loads(compose("config", "--format", "json"))["services"]
    require(set(cfg) == {"db", "studio", "worker"}
            and all(env.get(k) == str(v) for k, v in cfg["worker"]["environment"].items())
            and cfg["worker"].get("image") in (None, "framepilot-worker", ALIAS),
            "Effective Worker Compose configuration differs")
    ids = r.inventory_ids(db, "framepilot")
    history = r.historical(live.deployment.ORIGIN, ids, ROOT / "data")
    require(b.digest_json(history) == binding["historicalHash"], "Historical API changed")

    def verify_fixed_boundary(alias):
        for service in ("db", "studio"):
            prior = baseline["services"][service]
            cid = old.service_id(service)
            obj = old.verify_service(cid, service, prior["image"])
            require(cid == prior["id"] and obj["State"]["Running"]
                    and obj["State"]["StartedAt"] == prior["started"]
                    and obj["State"]["Health"]["Status"] == "healthy", "Fixed service changed")
            if service == "studio":
                old.safe_runtime(obj, service)
                require(live.deployment.disabled(old.environment(obj)), "Studio configuration changed")
            else:
                require(old.old_cutover.mounts(obj) == state["db"]["mounts"]
                        and obj["HostConfig"]["PortBindings"] ==
                        {"5432/tcp": [{"HostIp": "127.0.0.1", "HostPort": "5433"}]},
                        "Database boundary changed")
        r.idle(db, "framepilot")
        old.pre.check_reservations(db, "framepilot")
        require(hosted.snapshot(db, state) == baseline["data"], "Production data changed")
        for reference, image in protected.items():
            require(inspect(reference)["Id"] == (alias if reference == ALIAS else image),
                    "Protected image identity changed")
        require(inspect(rec.TAG)["Id"] == IMAGE, "Candidate tag changed")

    verify_fixed_boundary(PARENT)
    require(original["State"]["Running"] and original["State"]["StartedAt"] ==
            baseline["services"]["worker"]["started"], "Original Worker changed")
    out = Path(tempfile.mkdtemp(prefix="fp059-outline-cutover-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", baseline)
    save(out / "authorization.json", {
        "candidateImage": IMAGE, "parentImage": PARENT, "reconciliationManifest": RECON_HASH,
        "privateLocalUseOnly": True, "licensePolicyNonBlocking": True,
        "securityRiskAcceptedByExplicitFlag": True, "securityReviewBy": "2027-01-05",
        "vulnerabilityRecords": 154, "newOrChangedVulnerabilityRecords": 0,
        "missingSpdxAttestation": True, "licenseFindingsRetained": True,
        "publicDeploymentAuthorized": False, "distributionAuthorized": False,
        "paidJobAuthorized": False, "rollbackTag": ROLLBACK})
    mutated = False
    passed = False
    rollback = False
    failure = None
    cleanup = []
    phase = "pre-mutation"

    def checkpoint(value):
        nonlocal phase
        phase = value
        temp = out / "phase.next"
        save(temp, {"phase": phase, "candidate": IMAGE, "parent": PARENT, "rollbackTag": ROLLBACK})
        temp.replace(out / "phase.json")
        print("Phase:", phase, flush=True)

    def stop():
        cid = compose("ps", "-a", "-q", "worker")
        if not cid:
            return
        require("\n" not in cid, "Ambiguous Worker identity")
        obj = old.info(cid)
        require(obj["Image"] in (PARENT, IMAGE), "Unexpected Worker image")
        old.verify_service(cid, "worker", obj["Image"])
        if obj["State"]["Running"]:
            run("docker", "stop", "--time", "45", cid, timeout=70)
        require(not old.info(cid)["State"]["Running"], "Worker did not stop")

    def deploy(image):
        run("docker", "image", "tag", image, ALIAS)
        require(inspect(ALIAS)["Id"] == image and inspect(ROLLBACK)["Id"] == PARENT,
                "Worker or rollback alias differs")
        compose("up", "--no-start", "--no-deps", "--no-build",
                "--pull", "never", "--force-recreate", "worker")
        cid = old.service_id("worker")
        obj = old.verify_service(cid, "worker", image)
        old.safe_runtime(obj, "worker")
        actual = old.runtime(obj)
        require(not obj["State"]["Running"]
                and {k: v for k, v in actual.items() if k != "networks"} ==
                    {k: v for k, v in runtime.items() if k != "networks"},
                "Stopped Worker runtime changed")
        verify_fixed_boundary(image)
        run("docker", "start", cid)
        old.wait_ready(studio, cid)
        obj = old.verify_service(cid, "worker", image)
        require(old.runtime(obj) == runtime, "Running Worker runtime changed")
        verify_fixed_boundary(image)
        require(r.historical(live.deployment.ORIGIN, ids, ROOT / "data") == history,
                "Historical API changed")
        net = json.loads(run("docker", "network", "inspect", runtime["networks"][0]))[0]
        require(net["Labels"].get("com.docker.compose.project") == "framepilot"
                and set(net["Containers"]) == {db, studio, cid}, "Unexpected network membership")
        return {"id": cid, "image": image, "started": obj["State"]["StartedAt"]}

    try:
        verify_fixed_boundary(PARENT)
        existing = run("docker", "image", "ls", "--no-trunc", "--quiet", ROLLBACK)
        require(not existing or existing == PARENT, "Rollback tag points elsewhere")
        run("docker", "image", "tag", PARENT, ROLLBACK)
        require(inspect(ROLLBACK)["Id"] == PARENT, "Rollback tag unavailable")
        checkpoint("quiescing-worker")
        mutated = True
        stop()
        verify_fixed_boundary(PARENT)
        checkpoint("replacing-worker")
        current = deploy(IMAGE)
        require(b.verify_manifest(rec.PRIOR, rec.MANIFEST) == rec.FILES
                and len(b.verify_manifest(RECON, RECON_HASH)) == 3, "Evidence changed")
        require(run("git", "rev-parse", "HEAD") == head and not run("git", "status", "--porcelain"),
                "Source changed")
        after = json.loads(json.dumps(baseline))
        after["services"]["worker"] = current
        save(out / "production-after.json", after)
        checkpoint("accepted")
        passed = True
    except BaseException as error:
        failure = type(error).__name__
        print("Cutover failed:", failure, flush=True)
        if mutated:
            try:
                stop()
                alias = inspect(ALIAS)["Id"]
                require(alias in (PARENT, IMAGE), "Unexpected alias; refusing rollback")
                verify_fixed_boundary(alias)
                checkpoint("restoring-parent")
                restored = deploy(PARENT)
                save(out / "rollback-worker.json", restored)
                checkpoint("rollback-verified")
                rollback = True
            except BaseException as err:
                cleanup.append("Rollback incomplete: " + type(err).__name__)
                try:
                    stop()
                except BaseException as stop_error:
                    cleanup.append("Fail-closed stop incomplete: " + type(stop_error).__name__)
    finally:
        save(out / "outcome.json", {"task": "FP-059", "slice": "outline-worker-cutover",
             "commit": head, "phase": phase, "passed": passed, "failure": failure,
             "cleanupErrors": cleanup, "candidateImage": IMAGE, "parentImage": PARENT,
             "reconciliationManifest": RECON_HASH, "rollbackTag": ROLLBACK,
             "rollbackVerified": rollback, "productionDeploymentAttempted": mutated,
             "productionDeploymentAccepted": passed, "securityQualificationPassed": False,
             "riskDispositionApproved": True, "productionMigrationPerformed": False,
             "imageRebuildPerformed": False, "paidJobSubmitted": False,
             "realHostedRequests": 0, "realLocalModelRequests": 0})
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.iterdir()):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(r.digest(path) + "  " + path.name + "\n")
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", r.digest(out / "SHA256SUMS"), flush=True)
    require(passed, "Worker cutover not accepted; review evidence before further operations")


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
