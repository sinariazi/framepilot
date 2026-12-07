#!/usr/bin/env python3
"""Reconcile the exact retained Worker build after its ANSI summary false negative."""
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
    "candidate", ROOT / "scripts/fp059-outline-worker-candidate.py")
candidate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(candidate)
hosted, live, old, r, b = candidate.hosted, candidate.live, candidate.old, candidate.r, candidate.b
run, require, save = candidate.run, candidate.require, candidate.save
PRIOR = ROOT / "tmp/fp059-outline-worker-kgaqfbos"
MANIFEST = "2a23638c61adeed9f3ff1f8b711a34c85d896cb6353500032df2d0f01d264f2f"
BUILD_COMMIT = "f50ade7f9f9346047cb6b39485b60ecbfd7ce9ed"
IMAGE = "sha256:37500c0e9f0a6a81570e945326adae0bbfc4bf81712d68e0dabf7a5d6d8aec08"
TAG = "framepilot-worker:fp059-outline-5d601df78cd6-kgaqfbos"
FILES = {
    "build-boundary.json", "candidate-image.json", "candidate-tests.log",
    "command-status.json", "outcome.json", "package-delta.json",
    "production-after.json", "production-before.json", "scout-version.txt",
    "source.tar", "vulnerability-delta.json", "worker-build.log",
} | {
    role + suffix for role in ("parent", "candidate") for suffix in (
        "-fixable-critical-high.txt", "-policy.txt", "-sarif.txt", "-sbom.txt",
        ".sarif.json", ".spdx.json")
}


def self_test():
    good = " Test Files  4 passed (4)\n      Tests  132 passed (132)\n"
    decorated = good.replace("passed", "\x1b[32mpassed\x1b[39m")
    require(candidate.verify_test_totals(decorated) == good, "ANSI parser self-test failed")
    for bad in (good.replace("132", "131", 1),
                good.replace("4 passed", "4 failed"),
                good + " Tests  132 passed (132)\n"):
        try:
            candidate.verify_test_totals(bad)
        except RuntimeError:
            continue
        raise RuntimeError("Incorrect test totals accepted")


def main():
    require(sys.argv[1:] == ["--reconcile-retained-evidence"], "Read-only reconciliation required")
    self_test()
    head, state, db = hosted.preflight(qualified_source=candidate.SOURCE)
    require(b.verify_manifest(PRIOR, MANIFEST) == FILES, "Candidate evidence changed")
    result = r.read(PRIOR / "outcome.json")
    parent = live.IMAGES["worker"]
    require(result == {
        "task": "FP-059", "slice": "outline-worker-candidate", "commit": BUILD_COMMIT,
        "qualifiedSourceCommit": candidate.SOURCE, "passed": False,
        "failure": "Candidate test totals differ", "cleanupErrors": [],
        "candidateImage": IMAGE, "candidateTag": TAG, "parentWorkerImage": parent,
        "securityEvidenceCollected": True, "scannerCommandsRecorded": 8,
        "networklessFocusedTestsPassed": False, "productionUnchanged": True,
        "securityQualificationPassed": False, "securityExceptionInherited": False,
        "productionDeploymentPerformed": False, "productionMigrationPerformed": False,
        "realHostedRequests": 0, "realLocalModelRequests": 0}, "Original outcome differs")
    require(r.read(PRIOR / "candidate-image.json") ==
            {"id": IMAGE, "tag": TAG, "source": candidate.SOURCE}, "Candidate identity evidence differs")
    build = r.read(PRIOR / "build-boundary.json")
    require(build["qualifiedSourceCommit"] == candidate.SOURCE
            and build["failedHostedManifest"] == candidate.FAILED
            and build["parentWorkerImage"] == parent
            and build["securityExceptionInherited"] is False, "Build binding differs")
    require(len(b.verify_manifest(hosted.OUT, candidate.FAILED)) == 13
            and r.digest(ROOT / "data/hosted-generation" /
                         (candidate.FAILED_JOB + ".jsonl")) == candidate.JOURNAL,
            "Failed hosted evidence changed")
    failed = r.read(hosted.OUT / "outcome.json")
    require(hosted.real.http_json(3000, "/api/v1/jobs/" + candidate.FAILED_JOB) ==
            r.read(hosted.OUT / "terminal-job.json")
            and hosted.real.http_json(3000, "/api/v1/revisions/" + failed["revisionId"]) ==
            r.read(hosted.OUT / "terminal-state.json"), "Failed hosted draft changed")
    baseline = r.read(PRIOR / "production-before.json")
    require(baseline == r.read(PRIOR / "production-after.json"), "Original production fingerprints differ")
    _, _, accepted = live.accepted_evidence()
    protected = live.verify_images(accepted)
    require(protected == build["protectedImages"], "Protected image identity differs")
    require(not run("docker", "ps", "-aq", "--filter", "label=" + candidate.LABEL),
            "Candidate fixture remains")
    live.post.binding.build.fixture_clear()

    def fingerprint():
        _, current_state, current_db = hosted.preflight(qualified_source=candidate.SOURCE)
        require(current_db == db and current_state == state, "Live boundary changed")
        r.idle(db, "framepilot")
        old.pre.check_reservations(db, "framepilot")
        data = hosted.snapshot(db, state)
        services = {}
        for service in ("db", "studio", "worker"):
            cid = old.service_id(service)
            obj = old.info(cid)
            services[service] = {"id": cid, "image": obj["Image"],
                                 "started": obj["State"]["StartedAt"]}
        require(live.verify_images(accepted) == protected, "Protected images changed")
        obj = live.post.binding.build.inspect(TAG)
        require(obj["Id"] == IMAGE and obj["Architecture"] == "arm64"
                and obj["Os"] == "linux" and obj["Config"]["User"] == "node"
                and obj["Config"]["Labels"]["org.opencontainers.image.revision"] == candidate.SOURCE
                and not old.environment(obj).get("AI_GATEWAY_API_KEY"),
                "Candidate identity or image configuration differs")
        return {"data": data, "services": services}

    require(fingerprint() == baseline, "Production differs from retained build baseline")
    # Bind the original source archive to the exact qualified Git tree.
    with tempfile.TemporaryFile() as archive:
        subprocess.run(["git", "archive", "--format=tar", candidate.SOURCE],
                       cwd=ROOT, stdout=archive, check=True, timeout=120)
        archive.seek(0)
        import hashlib
        require(hashlib.file_digest(archive, "sha256").hexdigest() == r.digest(PRIOR / "source.tar"),
                "Source archive differs")
    statuses = r.read(PRIOR / "command-status.json")
    require(statuses == {role + "-" + key: 0 for role in ("parent", "candidate")
                         for key in ("sarif", "sbom", "fixable-critical-high", "policy")},
            "Scanner command status differs")
    security, scan = candidate.security, candidate.scan
    previous = security.records(PRIOR / "parent.sarif.json")
    current = security.records(PRIOR / "candidate.sarif.json")
    require(previous == current and sum(current.values()) == 154, "Vulnerability records differ")
    delta = {"parentId": parent, "candidateId": IMAGE, "parentRecords": 154,
             "candidateRecords": 154, "addedOrChanged": [], "removedOrChanged": []}
    require(r.read(PRIOR / "vulnerability-delta.json") == delta, "Stored vulnerability delta differs")
    p = scan.package_inventory(PRIOR / "parent.spdx.json")
    c = scan.package_inventory(PRIOR / "candidate.spdx.json")
    packages = {"parentPackages": sum(p.values()), "candidatePackages": sum(c.values()),
                "addedOrChanged": scan.package_difference(p, c),
                "removedOrChanged": scan.package_difference(c, p)}
    require(packages == r.read(PRIOR / "package-delta.json")
            and packages["parentPackages"] == packages["candidatePackages"] == 1487
            and packages["addedOrChanged"] == [{"count": 1, "package": {
                "name": "framepilot-worker", "versionInfo": TAG.split(":", 1)[1]}}]
            and packages["removedOrChanged"] == [{"count": 1, "package": {
                "name": "framepilot-worker", "versionInfo": "fp059-d94d95ec7199-sfn6jbmq"}}],
            "Unexpected package delta")
    raw = (PRIOR / "candidate-tests.log").read_text()
    plain = candidate.verify_test_totals(raw)
    require(raw != plain, "ANSI formatting hypothesis not confirmed")
    # Original subprocess used check=True; reaching this named failure proves
    # zero test-process exit status, independently of terminal summary text.
    require("132 passed (132)" in plain and "4 passed (4)" in plain,
            "Normalized test summary missing")
    ids = r.inventory_ids(db, "framepilot")
    history = r.historical(live.deployment.ORIGIN, ids, ROOT / "data")
    require(b.digest_json(history) == build["historicalHash"], "Historical API changed")
    require(fingerprint() == baseline and b.verify_manifest(PRIOR, MANIFEST) == FILES,
            "Production or original evidence changed")
    require(run("git", "rev-parse", "HEAD") == head and not run("git", "status", "--porcelain"),
            "Source changed")
    out = Path(tempfile.mkdtemp(prefix="fp059-outline-worker-reconciled-", dir=ROOT / "tmp"))
    (out / "normalized-test-log.txt").write_text(plain)
    save(out / "binding.json", {"originalManifest": MANIFEST, "originalBuildCommit": BUILD_COMMIT,
         "candidateImage": IMAGE, "candidateTag": TAG, "qualifiedSourceCommit": candidate.SOURCE,
         "productionFingerprintHash": b.digest_json(baseline), "historicalHash": build["historicalHash"]})
    save(out / "outcome.json", {"task": "FP-059", "slice": "outline-worker-reconciliation",
         "commit": head, "passed": True, "candidateImage": IMAGE, "candidateTag": TAG,
         "originalManifest": MANIFEST, "ansiFalseNegativeConfirmed": True,
         "focusedTestsPassed": 132, "testFilesPassed": 4,
         "originalTestProcessSucceeded": True, "scannerCommandsVerified": 8,
         "vulnerabilityRecords": 154, "newOrChangedVulnerabilityRecords": 0,
         "productionUnchanged": True, "securityQualificationPassed": False,
         "securityExceptionInherited": False, "riskDispositionApproved": False,
         "imageRebuildPerformed": False, "securityRescanPerformed": False,
         "testsRerun": False, "productionDeploymentPerformed": False,
         "realHostedRequests": 0, "realLocalModelRequests": 0})
    with (out / "SHA256SUMS").open("x") as manifest:
        for path in sorted(out.iterdir()):
            if path.name != "SHA256SUMS":
                manifest.write(r.digest(path) + "  " + path.name + "\n")
    print(plain, flush=True)
    print((out / "outcome.json").read_text(), flush=True)
    print("Evidence directory:", out, flush=True)
    print("Manifest SHA-256:", r.digest(out / "SHA256SUMS"), flush=True)


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
