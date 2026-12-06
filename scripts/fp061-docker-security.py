#!/usr/bin/env python3
"""Collect exact-image security evidence; no rebuild, migration or deployment."""
import argparse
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


binding = load("fp061_binding", "fp038-brand-binding.py")
security = load("fp061_security", "fp036-docker-security.py")
run, require, save = binding.run, binding.require, binding.save


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--candidate-dir", required=True, type=Path)
    parser.add_argument("--manifest-sha256", required=True)
    args = parser.parse_args()
    PRIOR = args.candidate_dir.resolve()
    MANIFEST = args.manifest_sha256
    require(PRIOR.parent == ROOT / "tmp" and PRIOR.name.startswith("fp061-candidates-"),
            "Unexpected candidate directory")
    require(binding.r.digest(PRIOR / "SHA256SUMS") == MANIFEST, "Prior manifest changed")
    subprocess.run(["shasum", "-a", "256", "-c", "SHA256SUMS"],
                   cwd=PRIOR, check=True, stdin=subprocess.DEVNULL, timeout=120)
    record = json.loads((PRIOR / "outcome.json").read_text())
    BASE = record["commit"]
    EXPECTED = {k: v["id"] for k, v in record["candidateImages"].items()}
    require(set(EXPECTED) == {"studio", "worker"}, "Unexpected candidate services")
    require(BASE == run("git", "rev-parse", "HEAD"), "Candidate commit mismatch")
    require(binding.r.digest(ROOT / "pnpm-lock.yaml") == "e3d7b67eabadd215d05e9efe09af53bd40eb5994afe07134b1fe3d6c025c6e2b", "Unreviewed lockfile")
    require(run("uname", "-m") == "arm64"
            and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected Docker environment")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected clean main")
    require(not run("git", "diff", "--name-only", BASE, head, "--",
                    "apps", "packages", "Dockerfile", ".dockerignore", "compose.yaml",
                    "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc"),
            "Candidate runtime source changed")
    require(binding.r.digest(PRIOR / "SHA256SUMS") == MANIFEST, "Prior manifest changed")
    subprocess.run(["shasum", "-a", "256", "-c", "SHA256SUMS"],
                   cwd=PRIOR, check=True, stdin=subprocess.DEVNULL, timeout=120)
    prior = json.loads((PRIOR / "outcome.json").read_text())
    candidates = json.loads((PRIOR / "candidate-images.json").read_text())
    require(prior["commit"] == BASE and prior["passed"] is True
            and prior["productionUnchanged"] is True
            and prior["candidateImages"] == candidates
            and {k: v["id"] for k, v in candidates.items()} == EXPECTED,
            "Unaccepted candidate evidence")

    def verify_images():
        for service, candidate in candidates.items():
            obj = json.loads(run("docker", "image", "inspect", candidate["tag"]))[0]
            require(obj["Id"] == EXPECTED[service]
                    and obj["Architecture"] == "arm64"
                    and obj["Config"]["User"] == "node"
                    and obj["Config"]["Labels"]["org.opencontainers.image.revision"] == BASE,
                    "Candidate identity mismatch: " + service)

    verify_images()
    binding.build.fixture_clear()
    binding.build.resources(18)
    before = binding.fingerprint()
    require(before == json.loads((PRIOR / "production-before.json").read_text())
            == json.loads((PRIOR / "production-after.json").read_text()),
            "Production baseline changed")
    out = Path(tempfile.mkdtemp(prefix="fp061-security-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    statuses, reports = {}, {}
    failure = None
    try:
        version = run("docker", "scout", "version")
        (out / "scout-version.txt").write_text(version + "\n")
        for service in EXPECTED:
            verify_images()
            for role, identity in (("parent", before["production"][service][1]),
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
            report = {"parentId": before["production"][service][1],
                      "candidateId": EXPECTED[service],
                      "parentRecords": sum(parent.values()),
                      "candidateRecords": sum(candidate.values()),
                      "addedOrChanged": security.difference(parent, candidate),
                      "removedOrChanged": security.difference(candidate, parent)}
            reports[service] = report
            save(out / (service + "-vulnerability-delta.json"), report)
            require(binding.fingerprint() == before, "Production changed")
        require(run("docker", "scout", "version") == version, "Scanner version changed")
    except BaseException as error:
        failure = str(error)
        print("Security evidence failed:", failure, flush=True)
    finally:
        try:
            after = binding.fingerprint()
            save(out / "production-after.json", after)
            require(after == before, "Production changed")
            verify_images()
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == head, "Source changed")
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        passed = failure is None and len(reports) == 2
        save(out / "outcome.json", {
            "task": "FP-061", "commit": head, "candidateBuildCommit": BASE,
            "passed": passed, "failure": failure, "candidateImages": EXPECTED,
            "comparisons": {k: {n: v for n, v in r.items()
                              if n not in ("addedOrChanged", "removedOrChanged")}
                            for k, r in reports.items()},
            "productionUnchanged": (out / "production-after.json").is_file()
                and json.loads((out / "production-after.json").read_text()) == before,
            "riskDispositionApproved": False, "attestationsVerified": False,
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
    main()
