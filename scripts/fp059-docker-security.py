#!/usr/bin/env python3
"""Collect exact-image security evidence; no rebuild, migration or deployment."""
import fcntl
import collections
from datetime import date
import sys
import importlib.util
import json
import os
import subprocess
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


post = load("fp059_postcutover", "fp059-postcutover.py")
build = load("fp059_candidates", "fp059-docker-candidates.py")
binding = post.binding
security = load("fp059_security", "fp036-docker-security.py")
run, require, save = post.run, post.require, post.save
BASE = "d94d95ec719949af6b23c10da296753f35f04966"
PRIOR = ROOT / "tmp/fp059-candidates-sfn6jbmq"
MANIFEST = "210a9c11433a3567e3b4c5f9fad8b066531bcea2ec2761d51f0cd448b1f94808"
EXPECTED = {
    "studio": "sha256:91bdf5c7dd648d10cc6c0bb1932ebefe956447e0c3822c846860a6c8b40f89be",
    "worker": "sha256:ac3814fcd65325e5e2a9b1dfca662b1096a05916e558c94c6b36f6f7881d31ce",
}
CANDIDATE_FILES = {"build-boundary.json", "candidate-images.json", "outcome.json",
                   "production-before.json", "production-after.json", "source.tar",
                   "studio-build.log", "worker-build.log"}


def package_inventory(path):
    report = json.loads(path.read_text())
    require(report.get("spdxVersion") and report.get("packages"), "Invalid SPDX inventory")
    # Compare package identity and version with multiplicity; not a license
    # clearance or a claim that different inventories imply changed code.
    return collections.Counter(
        json.dumps({key: package.get(key) for key in ("name", "versionInfo")},
                   sort_keys=True)
        for package in report["packages"]
    )


def package_difference(before, after):
    return [{"count": count, "package": json.loads(key)}
            for key, count in sorted((after - before).items())]



def main():
    require(sys.argv[1:] == ["--scan-private-candidates"], "Explicit private scan required")
    require(date.today() < date(2027, 1, 5), "Existing production exception requires review")
    require(not any(os.environ.get(k) for k in ("COMPOSE_FILE", "COMPOSE_ENV_FILES",
                                               "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES")),
            "Unexpected Compose environment")
    require(post.b.verify_manifest(PRIOR, MANIFEST) == CANDIDATE_FILES,
            "Candidate evidence changed")
    require(binding.r.digest(ROOT / "pnpm-lock.yaml") == "e3d7b67eabadd215d05e9efe09af53bd40eb5994afe07134b1fe3d6c025c6e2b", "Unreviewed lockfile")
    require(run("uname", "-m") == "arm64"
            and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected Docker environment")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected clean main")
    require(not run("git", "diff", "--name-only", BASE, head, "--",
                    "apps", "packages", "examples", "Dockerfile", ".dockerignore", "compose.yaml",
                    "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc"),
            "Candidate runtime source changed")
    require(binding.r.digest(PRIOR / "SHA256SUMS") == MANIFEST, "Prior manifest changed")
    subprocess.run(["shasum", "-a", "256", "-c", "SHA256SUMS"],
                   cwd=PRIOR, check=True, stdin=subprocess.DEVNULL, timeout=120)
    prior = json.loads((PRIOR / "outcome.json").read_text())
    candidates = json.loads((PRIOR / "candidate-images.json").read_text())
    require(prior["task"] == "FP-059" and prior["slice"] == "current-source-docker-candidates"
            and prior["commit"] == BASE and prior["passed"] is True
            and prior["failure"] is None and prior["realHostedRequests"] == 0
            and not prior["securityExceptionInherited"] and not prior["productionDeploymentPerformed"]
            and prior["productionUnchanged"] is True
            and prior["candidateImages"] == candidates
            and {k: v["id"] for k, v in candidates.items()} == EXPECTED,
            "Unaccepted candidate evidence")

    def verify_images():
        for service, candidate in candidates.items():
            obj = json.loads(run("docker", "image", "inspect", candidate["tag"]))[0]
            require(obj["Id"] == EXPECTED[service]
                    and obj["Architecture"] == "arm64" and obj["Os"] == "linux"
                    and candidate["tag"] == "framepilot-" + service + ":fp059-d94d95ec7199-sfn6jbmq"
                    and obj["Config"]["User"] == "node"
                    and obj["Config"]["Labels"]["org.opencontainers.image.revision"] == BASE,
                    "Candidate identity mismatch: " + service)

    verify_images()
    binding.build.fixture_clear()
    binding.build.resources(18)
    observed, deployed = post.accepted_evidence()
    def fingerprint():
        return post.production_fingerprint(observed, deployed)
    before = fingerprint()
    protected = json.loads((PRIOR / "build-boundary.json").read_text())["protectedImages"]
    require(build.protected_images() == protected, "Protected images changed")
    for label in ("framepilot.fp059.pacing-integration", "framepilot.fp059.speech-holdout",
                  "framepilot.fp061.live", "framepilot.fp061.integration"):
        require(not run("docker", "ps", "-aq", "--filter", "label=" + label)
                and not run("docker", "network", "ls", "-q", "--filter", "label=" + label),
                "Existing qualification fixture: " + label)
    require(before == json.loads((PRIOR / "production-before.json").read_text())
            == json.loads((PRIOR / "production-after.json").read_text()),
            "Production baseline changed")
    out = Path(tempfile.mkdtemp(prefix="fp059-security-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    statuses, reports = {}, {}
    failure = None
    try:
        version = run("docker", "scout", "version")
        save(out / "scan-boundary.json", {"candidateManifest": MANIFEST,
             "candidateBuildCommit": BASE, "protectedImages": protected,
             "parentImages": {k: before[k]["image"] for k in EXPECTED},
             "candidateImages": EXPECTED, "securityExceptionInherited": False})
        (out / "scout-version.txt").write_text(version + "\n")
        for service in EXPECTED:
            verify_images()
            for role, identity in (("parent", before[service]["image"]),
                                   ("candidate", EXPECTED[service])):
                label = service + "-" + role
                sarif = out / (label + ".sarif.json")
                sbom = out / (label + ".spdx.json")
                security.scout(out, label + "-sarif",
                               ["cves", "--format", "sarif", "--output", str(sarif)],
                               identity, statuses, sarif)
                security.scout(out, label + "-sbom",
                               ["sbom", "--format", "spdx", "--output", str(sbom)],
                               identity, statuses, sbom)
                inventory = json.loads(sbom.read_text())
                require(inventory.get("spdxVersion") and inventory.get("packages"),
                        "Invalid SPDX inventory")
                security.scout(out, label + "-fixable-critical-high",
                               ["cves", "--only-severity", "critical,high", "--only-fixed"],
                               identity, statuses)
                security.scout(out, label + "-policy", ["policy"], identity, statuses)
            parent = security.records(out / (service + "-parent.sarif.json"))
            candidate = security.records(out / (service + "-candidate.sarif.json"))
            report = {"parentId": before[service]["image"],
                      "candidateId": EXPECTED[service],
                      "parentRecords": sum(parent.values()),
                      "candidateRecords": sum(candidate.values()),
                      "addedOrChanged": security.difference(parent, candidate),
                      "removedOrChanged": security.difference(candidate, parent)}
            parent_packages = package_inventory(out / (service + "-parent.spdx.json"))
            candidate_packages = package_inventory(out / (service + "-candidate.spdx.json"))
            save(out / (service + "-package-delta.json"), {
                "parentPackages": sum(parent_packages.values()),
                "candidatePackages": sum(candidate_packages.values()),
                "addedOrChanged": package_difference(parent_packages, candidate_packages),
                "removedOrChanged": package_difference(candidate_packages, parent_packages),
            })
            reports[service] = report
            save(out / (service + "-vulnerability-delta.json"), report)
            require(fingerprint() == before, "Production changed")
        require(run("docker", "scout", "version") == version, "Scanner version changed")
    except BaseException as error:
        failure = str(error)
        print("Security evidence failed:", failure, flush=True)
    finally:
        try:
            after = fingerprint()
            save(out / "production-after.json", after)
            require(after == before, "Production changed")
            verify_images()
            require(build.protected_images() == protected, "Protected images changed")
            require(post.b.verify_manifest(PRIOR, MANIFEST) == CANDIDATE_FILES, "Candidate evidence changed")
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == head, "Source changed")
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        passed = failure is None and len(reports) == 2 and len(statuses) == 16
        save(out / "outcome.json", {
            "task": "FP-059", "slice": "exact-candidate-security-evidence",
            "commit": head, "candidateBuildCommit": BASE,
            "passed": passed, "failure": failure, "candidateImages": EXPECTED,
            "comparisons": {k: {n: v for n, v in r.items()
                              if n not in ("addedOrChanged", "removedOrChanged")}
                            for k, r in reports.items()},
            "productionUnchanged": (out / "production-after.json").is_file()
                and json.loads((out / "production-after.json").read_text()) == before,
            "riskDispositionApproved": False, "attestationsVerified": False,
            "securityQualificationPassed": False, "securityExceptionInherited": False,
            "runtimeQualificationPassed": False, "productionPacingPolicyActivated": False,
            "editorialApproval": False, "scannerCommandsRecorded": len(statuses),
            "productionDeploymentPerformed": False,
            "productionMigrationPerformed": False, "realHostedRequests": 0,
        })
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.iterdir()):
                if path.is_file() and path.name != "SHA256SUMS":
                    manifest.write(binding.r.digest(path) + "  " + path.name + "\n")
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", binding.r.digest(out / "SHA256SUMS"), flush=True)
    require(passed, "Security evidence incomplete")


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
