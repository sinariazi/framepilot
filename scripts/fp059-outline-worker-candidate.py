#!/usr/bin/env python3
"""Build and scan only the corrected Worker; never replace production containers."""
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
    "hosted", ROOT / "scripts/fp059-real-hosted-documentary.py")
hosted = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hosted)
live, old, r, b = hosted.live, hosted.old, hosted.r, hosted.b
run, require, save = hosted.run, hosted.require, hosted.save
scan = live.candidate.scan
security = scan.security
SOURCE = "5d601df78cd6f167d39bbd3c5e8ae8ec2d597ffc"
FAILED = "6bc8740cd0a68fcbff6d8435e2569c6648772879fe4520586ab66ca89de5dfd8"
FAILED_JOB = "ace14c0b-b753-478c-bb4d-b8fa2e840a62"
JOURNAL = "d0d6d2d125f71c264207627f369a4f115bb92097336cc776f8d18d72dc72b665"
FILES = {
    "packages/ai/src/documentary.ts",
    "packages/ai/src/documentary.test.ts",
    "packages/ai/src/generation.ts",
    "packages/ai/src/ollama.ts",
}
TESTS = [
    "packages/ai/src/documentary.test.ts",
    "packages/ai/src/gateway.test.ts",
    "packages/ai/src/ollama.test.ts",
    "packages/ai/src/generation.test.ts",
]
LABEL = "framepilot.fp059.outline-worker"


def verify_test_totals(raw):
    """Match complete Vitest summary lines, ignoring terminal formatting only."""
    import re
    plain = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", raw)
    require(re.findall(r"(?m)^[ \t]*Test Files[ \t]+(.+?)[ \t]*$", plain)
            == ["4 passed (4)"]
            and re.findall(r"(?m)^[ \t]*Tests[ \t]+(.+?)[ \t]*$", plain)
            == ["132 passed (132)"], "Candidate test totals differ")
    return plain



def main():
    require(sys.argv[1:] == ["--build-and-scan-private-worker"],
            "Explicit private candidate qualification required")
    require(not os.environ.get("BUILDX_BUILDER"), "Unexpected builder override")
    head, state, db = hosted.preflight(qualified_source=SOURCE)
    runtime_paths = ("apps", "packages", "examples", "Dockerfile", ".dockerignore",
                     "compose.yaml", "package.json", "pnpm-lock.yaml",
                     "pnpm-workspace.yaml", ".npmrc")
    require(set(run("git", "diff", "--name-only", live.candidate.BASE, SOURCE,
                    "--", *runtime_paths).splitlines()) == FILES,
            "Unreviewed runtime source delta")
    require(len(b.verify_manifest(hosted.OUT, FAILED)) == 13,
            "Failed hosted evidence changed")
    failed = r.read(hosted.OUT / "outcome.json")
    require(failed["jobId"] == FAILED_JOB and failed["passed"] is False
            and failed["historicalDataVerified"] is True
            and failed["usage"]["reservedRequests"] == failed["usage"]["settledRequests"] == 2,
            "Failed hosted outcome differs")
    require(r.digest(ROOT / "data/hosted-generation" / (FAILED_JOB + ".jsonl")) == JOURNAL,
            "Failed hosted journal changed")
    require(hosted.real.http_json(3000, "/api/v1/jobs/" + FAILED_JOB) ==
            r.read(hosted.OUT / "terminal-job.json"), "Failed hosted job changed")
    require(hosted.real.http_json(3000, "/api/v1/revisions/" + failed["revisionId"]) ==
            r.read(hosted.OUT / "terminal-state.json"), "Failed hosted draft changed")
    require(not (ROOT / "data/.native-illustration.lock").exists()
            and not (ROOT / "data/.native-illustration.lock").is_symlink(), "Native writer lock present")
    live.post.binding.build.fixture_clear()
    resources = live.post.binding.build.resources(25)
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL),
            "Existing candidate test container")
    _, _, accepted = live.accepted_evidence()
    protected = live.verify_images(accepted)

    def fingerprint():
        _, current_state, current_db = hosted.preflight(qualified_source=SOURCE)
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
        return {"data": data, "services": services}

    before = fingerprint()
    ids = r.inventory_ids(db, "framepilot")
    history = r.historical(live.deployment.ORIGIN, ids, ROOT / "data")
    require(fingerprint() == before, "Production changed before candidate build")
    parent = live.IMAGES["worker"]
    out = Path(tempfile.mkdtemp(prefix="fp059-outline-worker-", dir=ROOT / "tmp"))
    tag = "framepilot-worker:fp059-outline-" + SOURCE[:12] + "-" + out.name[-8:]
    name = "fp059-outline-tests-" + out.name[-8:]
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    save(out / "build-boundary.json", {"qualifiedSourceCommit": SOURCE,
         "sourceVerificationReportedByOwner": {"focusedTests": 132, "fullTests": 1313,
                                               "testFiles": 116},
         "failedHostedManifest": FAILED, "parentWorkerImage": parent,
         "protectedImages": protected, "resources": resources,
         "historicalHash": b.digest_json(history), "securityExceptionInherited": False})
    status = {}
    identity = None
    scan_complete = False
    runtime_tests_passed = False
    comparison = None
    failure_message = None
    cleanup = []
    try:
        require(tag not in run("docker", "image", "ls", "--format",
                               "{{.Repository}}:{{.Tag}}").splitlines(), "Candidate tag exists")
        archive = out / "source.tar"
        with tempfile.TemporaryDirectory(prefix="fp059-outline-context-") as directory:
            with archive.open("xb") as stream:
                subprocess.run(["git", "archive", "--format=tar", SOURCE], cwd=ROOT,
                               stdout=stream, check=True, timeout=120)
            subprocess.run(["tar", "-xf", str(archive), "-C", directory],
                           check=True, timeout=120)
            context = Path(directory)
            require(not any((context / p).exists() or (context / p).is_symlink()
                            for p in (".env", "data", "models", "backups", "tmp")),
                    "Private runtime data present in build context")
            for path in context.rglob("*"):
                require(not path.is_symlink() and
                        not (path.name.startswith(".env") and path.name not in
                             (".env.example", ".env.test.example")),
                        "Unexpected tracked symlink or environment file")
            print("Building private Worker:", tag, flush=True)
            with (out / "worker-build.log").open("xb") as log:
                subprocess.run(["docker", "buildx", "build", "--load",
                                "--platform", "linux/arm64", "--target", "worker", "--tag", tag,
                                "--label", "org.opencontainers.image.revision=" + SOURCE, directory],
                               cwd=ROOT, stdin=subprocess.DEVNULL, stdout=log,
                               stderr=subprocess.STDOUT, check=True, timeout=7200)
        obj = live.post.binding.build.inspect(tag)
        identity = obj["Id"]
        require(identity not in {x["image"] for x in before["services"].values()}
                and obj["Architecture"] == "arm64" and obj["Os"] == "linux"
                and obj["Config"]["User"] == "node"
                and obj["Config"]["Labels"]["org.opencontainers.image.revision"] == SOURCE,
                "Unexpected candidate identity")
        require(not old.environment(obj).get("AI_GATEWAY_API_KEY"), "Unexpected image credential")
        save(out / "candidate-image.json", {"tag": tag, "id": identity, "source": SOURCE})
        print("Candidate image:", identity, flush=True)

        print("Collecting exact parent and candidate security evidence.", flush=True)
        version = run("docker", "scout", "version")
        (out / "scout-version.txt").write_text(version + "\n")
        for role, image in (("parent", parent), ("candidate", identity)):
            sarif = out / (role + ".sarif.json")
            sbom = out / (role + ".spdx.json")
            security.scout(out, role + "-sarif",
                           ["cves", "--format", "sarif", "--output", str(sarif)],
                           image, status, sarif)
            security.scout(out, role + "-sbom",
                           ["sbom", "--format", "spdx", "--output", str(sbom)],
                           image, status, sbom)
            security.scout(out, role + "-fixable-critical-high",
                           ["cves", "--only-severity", "critical,high", "--only-fixed"],
                           image, status)
            security.scout(out, role + "-policy", ["policy"], image, status)
        previous = security.records(out / "parent.sarif.json")
        current = security.records(out / "candidate.sarif.json")
        previous_packages = scan.package_inventory(out / "parent.spdx.json")
        current_packages = scan.package_inventory(out / "candidate.spdx.json")
        comparison = {"parentId": parent, "candidateId": identity,
                      "parentRecords": sum(previous.values()),
                      "candidateRecords": sum(current.values()),
                      "addedOrChanged": security.difference(previous, current),
                      "removedOrChanged": security.difference(current, previous)}
        save(out / "vulnerability-delta.json", comparison)
        save(out / "package-delta.json", {
            "parentPackages": sum(previous_packages.values()),
            "candidatePackages": sum(current_packages.values()),
            "addedOrChanged": scan.package_difference(previous_packages, current_packages),
            "removedOrChanged": scan.package_difference(current_packages, previous_packages)})
        require(run("docker", "scout", "version") == version and len(status) == 8,
                "Scanner evidence incomplete")
        scan_complete = True
        print("Vulnerability delta:", json.dumps({
            "parentRecords": comparison["parentRecords"],
            "candidateRecords": comparison["candidateRecords"],
            "addedOrChanged": len(comparison["addedOrChanged"]),
            "removedOrChanged": len(comparison["removedOrChanged"])}), flush=True)
        # Do not execute a candidate with new/changed vulnerability findings
        # until they have been reviewed. The scan itself is not a clearance.
        require(not comparison["addedOrChanged"], "New or changed vulnerability records require review")
        print("Executing networkless focused tests inside the exact candidate.", flush=True)
        with (out / "candidate-tests.log").open("xb") as log:
            subprocess.run(["docker", "run", "--rm", "--name", name,
                            "--label", LABEL + "=1", "--network", "none",
                            "--init", "--memory", "6g", "--cap-drop", "ALL",
                            "--security-opt", "no-new-privileges", "--workdir", "/app",
                            "--env", "AI_GATEWAY_API_KEY=", "--env",
                            "FRAMEPILOT_ENABLE_HOSTED_GENERATION=0",
                            "--entrypoint", "pnpm", identity, "exec", "vitest", "run", *TESTS],
                           stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                           check=True, timeout=180)
        test_log = (out / "candidate-tests.log").read_text()
        print(test_log[-5000:], flush=True)
        # Match the accepted source regression totals in the isolated runtime.
        verify_test_totals(test_log)
        runtime_tests_passed = True
    except BaseException as error:
        failure_message = type(error).__name__
        if isinstance(error, RuntimeError) and str(error) in (
                "New or changed vulnerability records require review", "Candidate test totals differ"):
            failure_message = str(error)
        print("Candidate qualification incomplete:", failure_message, flush=True)
    finally:
        try:
            fixtures = run("docker", "ps", "-aq", "--filter", "label=" + LABEL + "=1").splitlines()
            for cid in fixtures:
                obj = old.info(cid)
                require(obj["Name"] == "/" + name and obj["Image"] == identity,
                        "Unexpected candidate fixture")
                run("docker", "rm", "-f", cid)
            require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL),
                    "Candidate fixture remains")
            after = fingerprint()
            save(out / "production-after.json", after)
            require(after == before, "Production fingerprint changed")
            require(r.historical(live.deployment.ORIGIN, ids, ROOT / "data") == history,
                    "Historical API changed")
            require(len(b.verify_manifest(hosted.OUT, FAILED)) == 13
                    and r.digest(ROOT / "data/hosted-generation" / (FAILED_JOB + ".jsonl")) == JOURNAL,
                    "Failed evidence changed")
            require(run("git", "rev-parse", "HEAD") == head and not run("git", "status", "--porcelain"),
                    "Source changed")
            if identity:
                require(live.post.binding.build.inspect(tag)["Id"] == identity, "Candidate alias changed")
        except BaseException as error:
            cleanup.append(type(error).__name__)
        passed = failure_message is None and not cleanup and scan_complete and runtime_tests_passed
        save(out / "outcome.json", {"task": "FP-059", "slice": "outline-worker-candidate",
             "commit": head, "qualifiedSourceCommit": SOURCE, "passed": passed,
             "failure": failure_message, "cleanupErrors": cleanup,
             "candidateImage": identity, "candidateTag": tag, "parentWorkerImage": parent,
             "securityEvidenceCollected": scan_complete, "scannerCommandsRecorded": len(status),
             "networklessFocusedTestsPassed": runtime_tests_passed,
             "productionUnchanged": (out / "production-after.json").is_file()
                and r.read(out / "production-after.json") == before and not cleanup,
             "securityQualificationPassed": False, "securityExceptionInherited": False,
             "productionDeploymentPerformed": False, "productionMigrationPerformed": False,
             "realHostedRequests": 0, "realLocalModelRequests": 0})
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.iterdir()):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(r.digest(path) + "  " + path.name + "\n")
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", r.digest(out / "SHA256SUMS"), flush=True)
    require(passed, "Candidate qualification incomplete; inspect evidence before proceeding")


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
