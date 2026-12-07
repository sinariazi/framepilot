#!/usr/bin/env python3
"""Build, qualify and deploy a source-only Worker release; no paid generation."""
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
    "hosted", ROOT / "scripts/fp059-corrected-hosted-documentary.py")
hosted = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hosted)
live, old, r, b = hosted.live, hosted.old, hosted.r, hosted.b
run, require, save = hosted.run, hosted.require, hosted.save
scan = live.candidate.scan
security = scan.security
SOURCE = "c0c39a3e5b19579b53e32d131fc6042afdb9aa19"
PARENT = hosted.IMAGE
ALIAS = "framepilot-worker:latest"
ROLLBACK = "framepilot-worker:fp059-section-rollback-" + PARENT[7:19]
OUT = ROOT / "tmp/fp059-section-worker-release-c0c39a3"
FAILED = hosted.OUT
FAILED_HASH = "1f38d9d83a0293900f4bb02b5cb777c25d9fc5751f9fbea7282f9a5b94a1ca8b"
FAILED_JOB = "7f6f34ee-7ae1-4839-8f24-93dd57d4d2c7"
FAILED_JOURNAL = "9f95126c012e67c5d27cd07726c76a2ff99575e68ae923cb719629a1c1913cd3"
FILES = {
    "packages/ai/src/documentary.ts", "packages/ai/src/documentary.test.ts",
    "packages/ai/src/generation.ts", "packages/ai/src/generation.test.ts",
}
TESTS = [
    "packages/ai/src/documentary.test.ts", "packages/ai/src/generation.test.ts",
    "packages/ai/src/gateway.test.ts", "packages/ai/src/ollama.test.ts",
]
FLAG = "--build-and-deploy-private-worker-accept-retained-security-risk"
LABEL = "framepilot.fp059.section-worker"


def failed_evidence():
    require(len(b.verify_manifest(FAILED, FAILED_HASH)) == 14, "Second hosted evidence differs")
    failure = r.read(FAILED / "outcome.json")
    require(failure["jobId"] == FAILED_JOB and failure["passed"] is False
            and failure["historicalDataVerified"] is True
            and failure["usage"]["reservedRequests"] == failure["usage"]["settledRequests"] == 17,
            "Second hosted outcome differs")
    require(r.digest(ROOT / "data/hosted-generation" / (FAILED_JOB + ".jsonl")) == FAILED_JOURNAL,
            "Second hosted journal differs")
    require(hosted.real.http_json(3000, "/api/v1/jobs/" + FAILED_JOB) ==
            r.read(FAILED / "terminal-job.json")
            and hosted.real.http_json(3000, "/api/v1/revisions/" + failure["revisionId"]) ==
            r.read(FAILED / "terminal-state.json"), "Second hosted draft changed")
    checkpoint = r.read(FAILED / "terminal-generation.json")
    require(checkpoint["kind"] == "documentary-checkpoint"
            and len(checkpoint["data"]["sections"]) == 1, "Saved section differs")


def verify_test_totals(raw):
    """Match complete Vitest summary lines, ignoring terminal formatting only."""
    import re
    plain = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", raw)
    require(re.findall(r"(?m)^[ \t]*Test Files[ \t]+(.+?)[ \t]*$", plain)
            == ["4 passed (4)"]
            and re.findall(r"(?m)^[ \t]*Tests[ \t]+(.+?)[ \t]*$", plain)
            == ["134 passed (134)"], "Candidate test totals differ")
    return plain


def main():
    require(sys.argv[1:] == [FLAG], "Explicit private release and retained-risk authorization required")
    require(not OUT.exists() and not OUT.is_symlink(), "Release already attempted; inspect evidence")
    require(not os.environ.get("BUILDX_BUILDER"), "Unexpected builder override")
    head, state, db = hosted.preflight(qualified_source=SOURCE)
    runtime_paths = ("apps", "packages", "examples", "Dockerfile", ".dockerignore",
                     "compose.yaml", "package.json", "pnpm-lock.yaml",
                     "pnpm-workspace.yaml", ".npmrc")
    require(set(run("git", "diff", "--name-only", hosted.SOURCE, SOURCE,
                    "--", *runtime_paths).splitlines()) == FILES, "Unreviewed source delta")
    failed_evidence()
    live.post.binding.build.fixture_clear()
    resources = live.post.binding.build.resources(25)
    require(not (ROOT / "data/.native-illustration.lock").exists()
            and not (ROOT / "data/.native-illustration.lock").is_symlink(), "Native writer lock present")
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL),
            "Existing candidate test container")
    r.idle(db, "framepilot")
    old.pre.check_reservations(db, "framepilot")
    protected = r.read(hosted.BUILD / "build-boundary.json")["protectedImages"]
    protected.update({ALIAS: PARENT, hosted.TAG: PARENT, hosted.ROLLBACK: hosted.PARENT, PARENT: PARENT})
    inspect = live.post.binding.build.inspect
    baseline = {"data": hosted.snapshot(db, state), "services": {}}
    for service in ("db", "studio", "worker"):
        cid = old.service_id(service)
        obj = old.info(cid)
        baseline["services"][service] = {"id": cid, "image": obj["Image"], "started": obj["State"]["StartedAt"]}
    ids = r.inventory_ids(db, "framepilot")
    baseline["historicalHash"] = b.digest_json(r.historical(live.deployment.ORIGIN, ids, ROOT / "data"))
    IMAGE = None
    tag = "framepilot-worker:fp059-section-" + SOURCE[:12]
    name = "fp059-section-tests-" + SOURCE[:12]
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
    require(b.digest_json(history) == baseline["historicalHash"], "Historical API changed")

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
        if IMAGE is not None:
            require(inspect(tag)["Id"] == IMAGE, "Candidate tag changed")

    verify_fixed_boundary(PARENT)
    require(original["State"]["Running"] and original["State"]["StartedAt"] ==
            baseline["services"]["worker"]["started"], "Original Worker changed")
    OUT.mkdir(mode=0o700)
    out = OUT
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", baseline)
    save(out / "authorization.json", {
        "qualifiedSourceCommit": SOURCE, "parentImage": PARENT, "parentCutoverManifest": hosted.CAP_HASH,
        "privateLocalUseOnly": True, "licensePolicyNonBlocking": True,
        "securityRiskAcceptedByExplicitFlag": True, "securityReviewBy": "2027-01-05",
        "publicDeploymentAuthorized": False, "distributionAuthorized": False,
        "paidJobAuthorized": False, "rollbackTag": ROLLBACK, "resources": resources,
        "sourceFocusedTests": 134, "sourceFullTests": 1315, "sourceTestFiles": 116})
    status = {}
    mutated = False
    passed = False
    rollback = False
    runtime_tests_passed = False
    scan_complete = False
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
        checkpoint("building-worker")
        require(tag not in run("docker", "image", "ls", "--format",
                               "{{.Repository}}:{{.Tag}}").splitlines(), "Candidate tag exists")
        archive = out / "source.tar"
        with tempfile.TemporaryDirectory(prefix="fp059-section-context-") as directory:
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
        IMAGE = identity
        require(identity not in {x["image"] for x in baseline["services"].values()}
                and obj["Architecture"] == "arm64" and obj["Os"] == "linux"
                and obj["Config"]["User"] == "node"
                and obj["Config"]["Labels"]["org.opencontainers.image.revision"] == SOURCE,
                "Unexpected candidate identity")
        require(not old.environment(obj).get("AI_GATEWAY_API_KEY"), "Unexpected image credential")
        save(out / "candidate-image.json", {"tag": tag, "id": identity, "source": SOURCE})
        print("Candidate image:", identity, flush=True)

        checkpoint("security-comparison")
        version = run("docker", "scout", "version")
        (out / "scout-version.txt").write_text(version + "\n")
        for role, image in (("parent", PARENT), ("candidate", identity)):
            sarif = out / (role + ".sarif.json")
            sbom = out / (role + ".spdx.json")
            security.scout(out, role + "-sarif",
                           ["cves", "--format", "sarif", "--output", str(sarif)],
                           image, status, sarif)
            security.scout(out, role + "-sbom",
                           ["sbom", "--format", "spdx", "--output", str(sbom)],
                           image, status, sbom)
        security.scout(out, "candidate-fixable-critical-high",
                       ["cves", "--only-severity", "critical,high", "--only-fixed", "--exit-code"],
                       identity, status)
        previous = security.records(out / "parent.sarif.json")
        current = security.records(out / "candidate.sarif.json")
        previous_packages = scan.package_inventory(out / "parent.spdx.json")
        current_packages = scan.package_inventory(out / "candidate.spdx.json")
        comparison = {"parentId": PARENT, "candidateId": identity,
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
        require(run("docker", "scout", "version") == version and len(status) == 5 and all(code == 0 for code in status.values()),
                "Scanner evidence incomplete")
        print("Vulnerability delta:", json.dumps({
            "parentRecords": comparison["parentRecords"],
            "candidateRecords": comparison["candidateRecords"],
            "addedOrChanged": len(comparison["addedOrChanged"]),
            "removedOrChanged": len(comparison["removedOrChanged"])}), flush=True)
        # Do not execute a candidate with new/changed vulnerability findings
        # until they have been reviewed. The scan itself is not a clearance.
        require(not comparison["addedOrChanged"], "New or changed vulnerability records require review")
        package_delta = r.read(out / "package-delta.json")
        require(all(item["package"]["name"] == "framepilot-worker"
                    for key in ("addedOrChanged", "removedOrChanged") for item in package_delta[key]),
                "Unexpected dependency change")
        scan_complete = True
        checkpoint("isolated-tests")
        with (out / "candidate-tests.log").open("xb") as log:
            subprocess.run(["docker", "run", "--rm", "--name", name,
                            "--label", LABEL + "=1", "--network", "none",
                            "--init", "--memory", "6g", "--cap-drop", "ALL",
                            "--security-opt", "no-new-privileges", "--workdir", "/app",
                            "--env", "AI_GATEWAY_API_KEY=", "--env",
                            "FRAMEPILOT_ENABLE_HOSTED_GENERATION=0",
                            "--env", "NO_COLOR=1", "--env", "FORCE_COLOR=0",
                            "--entrypoint", "pnpm", identity, "exec", "vitest", "run", *TESTS],
                           stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                           check=True, timeout=180)
        test_log = (out / "candidate-tests.log").read_text()
        print(test_log[-5000:], flush=True)
        # Match the accepted source regression totals in the isolated runtime.
        verify_test_totals(test_log)
        runtime_tests_passed = True
        require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL),
                "Candidate fixture remains")
        hosted.preflight(qualified_source=SOURCE)
        failed_evidence()
        verify_fixed_boundary(PARENT)
        require(old.service_id("worker") == worker and old.runtime(old.info(worker)) == runtime
                and old.info(worker)["State"]["StartedAt"] == baseline["services"]["worker"]["started"],
                "Parent Worker changed during build")
        require(r.historical(live.deployment.ORIGIN, ids, ROOT / "data") == history,
                "Historical API changed")
        existing = run("docker", "image", "ls", "--no-trunc", "--quiet", ROLLBACK)
        require(not existing or existing == PARENT, "Rollback tag points elsewhere")
        run("docker", "image", "tag", PARENT, ROLLBACK)
        require(inspect(ROLLBACK)["Id"] == PARENT, "Rollback tag unavailable")
        checkpoint("quiescing-worker")
        mutated = True
        stop()
        verify_fixed_boundary(PARENT)
        checkpoint("replacing-worker")
        current_worker = deploy(IMAGE)
        failed_evidence()
        require(run("git", "rev-parse", "HEAD") == head and not run("git", "status", "--porcelain"),
                "Source changed")
        after = json.loads(json.dumps(baseline))
        after["services"]["worker"] = current_worker
        save(out / "production-after.json", after)
        checkpoint("accepted")
        passed = True
    except BaseException as error:
        failure = type(error).__name__
        if isinstance(error, RuntimeError) and str(error) in (
                "New or changed vulnerability records require review", "Unexpected dependency change",
                "Candidate test totals differ", "Scanner evidence incomplete"):
            failure = str(error)
        print("Release failed in", phase + ":", failure, flush=True)
        if mutated:
            try:
                stop()
                alias = inspect(ALIAS)["Id"]
                require(alias in (PARENT, IMAGE), "Unexpected alias; refusing rollback")
                verify_fixed_boundary(alias)
                checkpoint("restoring-parent")
                save(out / "rollback-worker.json", deploy(PARENT))
                checkpoint("rollback-verified")
                rollback = True
            except BaseException as err:
                cleanup.append("Rollback incomplete: " + type(err).__name__)
                try:
                    stop()
                except BaseException as stop_error:
                    cleanup.append("Fail-closed stop incomplete: " + type(stop_error).__name__)
    finally:
        try:
            for cid in run("docker", "ps", "-aq", "--filter", "label=" + LABEL + "=1").splitlines():
                obj = old.info(cid)
                require(obj["Name"] == "/" + name and obj["Image"] == IMAGE, "Unexpected test fixture")
                run("docker", "rm", "-f", cid)
            require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL), "Test fixture remains")
            if not mutated:
                verify_fixed_boundary(PARENT)
                require(old.service_id("worker") == worker
                        and old.info(worker)["State"]["StartedAt"] == baseline["services"]["worker"]["started"],
                        "Parent Worker changed")
        except BaseException as err:
            cleanup.append(type(err).__name__)
        passed = passed and not cleanup
        save(out / "outcome.json", {"task": "FP-059", "slice": "section-worker-release",
             "commit": head, "qualifiedSourceCommit": SOURCE, "phase": phase,
             "passed": passed, "failure": failure, "cleanupErrors": cleanup,
             "candidateImage": IMAGE, "candidateTag": tag, "parentImage": PARENT,
             "rollbackTag": ROLLBACK, "rollbackVerified": rollback,
             "focusedTestsPassed": 134 if runtime_tests_passed else 0,
             "securityComparisonPassed": scan_complete, "scannerCommandsRecorded": len(status),
             "securityQualificationPassed": False, "riskDispositionApproved": scan_complete,
             "licensePolicyBlocking": False, "productionDeploymentAttempted": mutated,
             "productionDeploymentAccepted": passed, "productionMigrationPerformed": False,
             "paidJobSubmitted": False, "realHostedRequests": 0, "realLocalModelRequests": 0})
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.iterdir()):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(r.digest(path) + "  " + path.name + "\n")
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", r.digest(out / "SHA256SUMS"), flush=True)
    require(passed, "Release not accepted; review retained evidence")


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
