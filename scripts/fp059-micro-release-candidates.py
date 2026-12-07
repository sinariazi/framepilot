#!/usr/bin/env python3
"""Build and qualify both private application images without replacing services."""
import fcntl
import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "micro_local", ROOT / "scripts/fp059-micro-local-resume.py")
local = importlib.util.module_from_spec(spec)
spec.loader.exec_module(local)
release = local.release
run, require, save = release.run, release.require, release.save
r, old, scan, security = release.r, release.old, release.scan, release.security
SOURCE = "362d52c28aa2d9c7beecbd5edb41147cf4f86989"
PARENTS = {
    "studio": "sha256:91bdf5c7dd648d10cc6c0bb1932ebefe956447e0c3822c846860a6c8b40f89be",
    "worker": "sha256:c3b2d99f570dada41d3f6feeda815e83f36c3707c17abbb51f917e64979485b5",
}
EVIDENCE = (
    ("fp059-micro-integration-lq1rhxhh",
     "fdc57412ce369fc039f8396f6f9e42cf30f92b092cdd837f14e9f2deba83ae54", 18),
    ("fp059-hosted-micro-integration-w_m8zlpk",
     "6491ffa705e42b4491ff913011a6584cc305d2b26cf9fe0063aed74e257f8b3d", None),
)
TESTS = {
    "studio": [
        "apps/studio/lib/local-api.test.ts",
        "apps/studio/lib/generation-state.test.ts",
        "packages/schemas/src/generation-selection.test.ts",
    ],
    "worker": [
        "apps/worker/src/hosted-micro-resumable.test.ts",
        "apps/worker/src/hosted-generation.test.ts",
        "apps/worker/src/micro-documentary-generation.test.ts",
        "apps/worker/src/documentary-pacing.test.ts",
        "packages/ai/src/gateway.test.ts",
        "packages/ai/src/documentary-micro-usage.test.ts",
        "packages/ai/src/documentary-micro-orchestration.test.ts",
        "packages/schemas/src/generation-selection.test.ts",
    ],
}
COUNTS = {"studio": 46, "worker": 92}
LABEL = "framepilot.fp059.micro-release-candidate"


def inspect(ref):
    return json.loads(run("docker", "image", "inspect", ref))[0]


def verify_evidence():
    local.manifest()
    for name, digest, count in EVIDENCE:
        directory = ROOT / "tmp" / name
        manifest = directory / "SHA256SUMS"
        require(local.digest(manifest) == digest, "Accepted integration manifest changed")
        lines = manifest.read_text().splitlines()
        require(bool(lines) and (count is None or len(lines) == count),
                "Integration inventory differs")
        members = set()
        for line in lines:
            value, rel = line.split("  ", 1)
            path = directory / rel
            require(path.resolve() == path and directory in path.parents
                    and path.is_file() and rel not in members
                    and local.digest(path) == value, "Integration evidence changed")
            members.add(rel)
        outcome = json.loads((directory / "outcome.json").read_text())
        require(outcome["passed"] is True and all(outcome["checks"].values())
                and outcome["realHostedRequests"] == outcome["realLocalModelRequests"] == 0
                and not outcome["productionDeploymentPerformed"],
                "Integration outcome not accepted")
    outcome = json.loads((ROOT / "tmp" / EVIDENCE[1][0] / "report.json").read_text())
    require(outcome["acceptedStages"] == 193 and outcome["simulatedChatRequests"] == 195
            and outcome["cumulativeUsage"]["reservedNanoUsd"] == 424181760
            and outcome["cumulativeUsage"]["unknownRequests"] == 0
            and outcome["firstAttemptJournalPreserved"] and outcome["sameJobRecovery"],
            "Hosted integration report differs")


def check_source():
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected synchronized clean main")
    run("git", "merge-base", "--is-ancestor", SOURCE, head)
    require(not run("git", "diff", "--name-only", SOURCE, head, "--",
                    "apps", "packages", "examples", "Dockerfile", ".dockerignore",
                    "compose.yaml", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml",
                    ".npmrc", "tsconfig.json", "tsconfig.e2e.json", "vitest.config.ts",
                    "eslint.config.mjs"), "Qualified application source changed")
    # This release changes application source and opt-in flags, not dependencies
    # or the database schema.
    for path in run("git", "diff", "--name-only", release.SOURCE, SOURCE, "--",
                    "Dockerfile", ".dockerignore", "package.json", "pnpm-lock.yaml",
                    "pnpm-workspace.yaml", ".npmrc", "packages", "apps").splitlines():
        require(path not in ("Dockerfile", ".dockerignore", "package.json",
                            "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc")
                and not path.endswith(("package.json", "requirements.txt", "requirements.lock",
                                       "pnpm-lock.yaml", ".npmrc"))
                and "migrations" not in Path(path).parts
                and not path.startswith("packages/media/python/"),
                "Unexpected dependency, schema or media adapter change: " + path)
    return head


def snapshot():
    services = local.identities()
    db = services["db"][0]
    r.idle(db, "framepilot")
    old.pre.check_reservations(db, "framepilot")
    cutover = release.hosted.cutover
    return {
        "services": services,
        "active": cutover.data(db, "framepilot"),
        "retained": cutover.data(db, "fp061_previous"),
        "media": r.media_inventory(ROOT / "data"),
        "configuration": r.digest(ROOT / ".env"),
        "aliases": {service: inspect("framepilot-" + service + ":latest")["Id"]
                    for service in PARENTS},
    }


def main():
    require(sys.argv[1:] == ["--build-and-qualify-private-candidates"],
            "Explicit private candidate build required")
    require(date.today() < date(2027, 1, 5), "Existing private security exception requires review")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not any(os.environ.get(key) for key in
                        ("DOCKER_HOST", "BUILDX_BUILDER", "COMPOSE_FILE", "COMPOSE_ENV_FILES",
                         "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES")), "Unexpected environment")
    head = check_source()
    verify_evidence()
    release.live.post.binding.build.fixture_clear()
    resources = release.live.post.binding.build.resources(25)
    require(run("ollama", "ps").splitlines()[1:] == [], "Ollama model already loaded")
    before = snapshot()
    require(before["aliases"] == PARENTS and
            {service: before["services"][service][1] for service in PARENTS} == PARENTS,
            "Unexpected deployed image baseline")
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL),
            "Existing candidate test fixture")
    out = Path(tempfile.mkdtemp(prefix="fp059-micro-release-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    save(out / "build-boundary.json", {"qualifiedSourceCommit": SOURCE,
         "sourceTests": 1370, "sourceTestFiles": 122, "resources": resources,
         "parentImages": PARENTS, "privateLocalUseOnly": True,
         "securityReviewBy": "2027-01-05", "paidJobAuthorized": False})
    images, statuses, tests, comparisons = {}, {}, {}, {}
    failure = None
    try:
        version = run("docker", "scout", "version")
        (out / "scout-version.txt").write_text(version + "\n")
        with tempfile.TemporaryDirectory(prefix="fp059-micro-release-context-") as directory:
            archive = out / "source.tar"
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
            for service in ("studio", "worker"):
                release.live.post.binding.build.resources(18)
                require(local.identities() == before["services"], "Production identities changed")
                tag = "framepilot-" + service + ":fp059-micro-" + SOURCE[:12] + "-" + out.name[-8:]
                require(tag not in run("docker", "image", "ls", "--format",
                                      "{{.Repository}}:{{.Tag}}").splitlines(), "Candidate tag exists")
                print("Building private candidate:", tag, flush=True)
                with (out / (service + "-build.log")).open("xb") as log:
                    subprocess.run(["docker", "buildx", "build", "--load",
                                    "--platform", "linux/arm64", "--target", service, "--tag", tag,
                                    "--label", "org.opencontainers.image.revision=" + SOURCE,
                                    directory], cwd=ROOT, stdin=subprocess.DEVNULL,
                                   stdout=log, stderr=subprocess.STDOUT, check=True, timeout=7200)
                image = inspect(tag)
                identity = image["Id"]
                require(image["Architecture"] == "arm64" and image["Os"] == "linux"
                        and image["Config"]["User"] == "node"
                        and image["Config"]["Labels"]["org.opencontainers.image.revision"] == SOURCE
                        and identity not in PARENTS.values()
                        and not old.environment(image).get("AI_GATEWAY_API_KEY"),
                        "Unexpected candidate identity or configuration")
                images[service] = {"tag": tag, "id": identity, "parent": PARENTS[service]}
                print(service + " image:", identity, flush=True)
                save(out / "candidate-images.json", images)
                # Compare fresh scans of exact parent and candidate, not an
                # inherited assertion that the source is security-cleared.
                for role, ref in (("parent", PARENTS[service]), ("candidate", identity)):
                    label = service + "-" + role
                    sarif = out / (label + ".sarif.json")
                    sbom = out / (label + ".spdx.json")
                    security.scout(out, label + "-sarif",
                                   ["cves", "--format", "sarif", "--output", str(sarif)],
                                   ref, statuses, sarif)
                    security.scout(out, label + "-sbom",
                                   ["sbom", "--format", "spdx", "--output", str(sbom)],
                                   ref, statuses, sbom)
                security.scout(out, service + "-candidate-fixable-critical-high",
                               ["cves", "--only-severity", "critical,high", "--only-fixed", "--exit-code"],
                               identity, statuses)
                previous = security.records(out / (service + "-parent.sarif.json"))
                current = security.records(out / (service + "-candidate.sarif.json"))
                prior_packages = scan.package_inventory(out / (service + "-parent.spdx.json"))
                current_packages = scan.package_inventory(out / (service + "-candidate.spdx.json"))
                comparison = {
                    "parentRecords": sum(previous.values()),
                    "candidateRecords": sum(current.values()),
                    "addedOrChanged": security.difference(previous, current),
                    "removedOrChanged": security.difference(current, previous),
                    "addedPackages": scan.package_difference(prior_packages, current_packages),
                    "removedPackages": scan.package_difference(current_packages, prior_packages),
                }
                save(out / (service + "-security-delta.json"), comparison)
                require(not comparison["addedOrChanged"], "New or changed vulnerability records: " + service)
                require(all(item["package"]["name"] == "framepilot-" + service
                            for field in ("addedPackages", "removedPackages")
                            for item in comparison[field]), "Unexpected package delta: " + service)
                comparisons[service] = True
                name = "fp059-micro-tests-" + service + "-" + out.name[-8:]
                print("Running isolated candidate tests:", service, flush=True)
                with (out / (service + "-tests.log")).open("xb") as log:
                    subprocess.run(["docker", "run", "--rm", "--name", name,
                                    "--label", LABEL + "=1", "--network", "none", "--init",
                                    "--memory", "6g", "--cap-drop", "ALL",
                                    "--security-opt", "no-new-privileges", "--workdir", "/app",
                                    "--env", "AI_GATEWAY_API_KEY=",
                                    "--env", "FRAMEPILOT_ENABLE_HOSTED_GENERATION=0",
                                    "--env", "FRAMEPILOT_ENABLE_MICRO_DOCUMENTARY=0",
                                    "--env", "FRAMEPILOT_ENABLE_HOSTED_RECOVERY=0",
                                    "--env", "NO_COLOR=1", "--env", "FORCE_COLOR=0",
                                    "--entrypoint", "pnpm", identity,
                                    "exec", "vitest", "run", *TESTS[service]],
                                   stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                                   check=True, timeout=240)
                plain = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", (out / (service + "-tests.log")).read_text())
                print(plain[-2500:], flush=True)
                count = COUNTS[service]
                require(re.findall(r"(?m)^[ \t]*Tests[ \t]+(.+?)[ \t]*$", plain)
                        == [f"{count} passed ({count})"]
                        and re.findall(r"(?m)^[ \t]*Test Files[ \t]+(.+?)[ \t]*$", plain)
                        == [f"{len(TESTS[service])} passed ({len(TESTS[service])})"],
                        "Candidate test totals differ: " + service)
                tests[service] = count
        require(run("docker", "scout", "version") == version
                and len(statuses) == 10 and all(code == 0 for code in statuses.values()),
                "Scanner evidence incomplete")
    except BaseException as error:
        failure = str(error) if isinstance(error, RuntimeError) else type(error).__name__
        print("Candidate qualification stopped:", failure, flush=True)
    finally:
        try:
            require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL),
                    "Candidate fixture remains; inspect explicitly")
            after = snapshot()
            save(out / "production-after.json", after)
            require(after == before, "Production fingerprint changed")
            require(check_source() == head, "Source changed")
            verify_evidence()
            require(all(inspect(item["tag"])["Id"] == item["id"] for item in images.values()),
                    "Candidate image tag changed")
        except BaseException as error:
            failure = (failure + "; " if failure else "") + type(error).__name__
        passed = failure is None and len(images) == len(tests) == len(comparisons) == 2
        save(out / "outcome.json", {"task": "FP-059", "slice": "micro-release-candidates",
             "commit": head, "qualifiedSourceCommit": SOURCE, "passed": passed,
             "failure": failure, "candidateImages": images, "candidateTests": tests,
             "securityComparisonPassed": comparisons, "scannerCommandsRecorded": len(statuses),
             "securityQualificationPassed": False, "productionUnchanged": passed,
             "productionDeploymentPerformed": False, "productionMigrationPerformed": False,
             "realHostedRequests": 0, "realLocalModelRequests": 0,
             "editorialApproval": False})
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.iterdir()):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(r.digest(path) + "  " + path.name + "\n")
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", r.digest(out / "SHA256SUMS"), flush=True)
        if not passed:
            raise SystemExit(1)


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
