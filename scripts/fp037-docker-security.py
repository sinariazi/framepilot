#!/usr/bin/env python3
"""Collect FP-037 exact-image security evidence without deploying or rebuilding."""
import hashlib
import importlib.util
import json
import os
import sys
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


build = load("fp037_candidates", "fp037-docker-candidates.py")
security = load("fp036_security", "fp036-docker-security.py")
run, require, save, inspect = build.run, build.require, build.save, build.inspect
read = build.read
api, platform_manifest = security.api, security.platform_manifest
verify_attestations, scout = security.verify_attestations, security.scout
records, difference = security.records, security.difference
SOURCE = ROOT / "tmp/fp037/docker-candidates-c0qxu90f"
EXPECTED = {
    "studio": "sha256:13aa11aea2cfc2ed2805fda7864d85eb8929dcca0d52943a590e1fe386f4a864",
    "worker": "sha256:ec68cc20c6ed415ebdd9c790172a276b6312dc29403be0dc8d42e9b3ddca2e69",
}


def verify_source():
    require(SOURCE.resolve().parent == (ROOT / "tmp/fp037").resolve(),
            "Invalid candidate evidence path")
    build.verified_manifest(SOURCE, 106)
    outcome = read(SOURCE / "outcome.json")
    require(outcome["passed"] is True and outcome["failure"] is None
            and outcome["sourceCommit"] == build.SOURCE
            and outcome["qualificationCheckout"] == "dd9a40749092c8337d86a4c391fe00f999261564"
            and all(outcome[k] is False for k in (
                "additionalInference", "productionDeploymentAuthorized",
                "productionCutoverPerformed", "canonicalFullBuildQualified",
                "attestationsVerified", "liveCompiledRuntimeQualified", "riskDispositionApproved")),
            "Candidate build acceptance mismatch")
    candidates = outcome["candidates"]
    require(set(candidates) == set(EXPECTED), "Unexpected candidate set")
    for service, candidate in candidates.items():
        parent = build.PARENTS[service]
        require(candidate == read(SOURCE / (service + "-candidate.json"))
                and candidate["imageId"] == EXPECTED[service]
                and candidate["tag"] == f"framepilot-{service}:fp037-candidate-{build.SOURCE[:12]}"
                and candidate["parentId"] == parent["id"]
                and candidate["sourceCommit"] == build.SOURCE
                and candidate["overlayFiles"] == 43
                and all(candidate[k] is True for k in (
                    "parentLayersPreserved", "sourceHashesVerified",
                    "selectedRuntimeInventoryUnchanged")),
                "Invalid candidate record: " + service)
        require(inspect(candidate["tag"])["Id"] == EXPECTED[service]
                and inspect(parent["tag"])["Id"] == parent["id"],
                "Image identity mismatch: " + service)
        before = read(SOURCE / (service + "-parent-inventory.json"))
        after = read(SOURCE / (service + "-candidate-inventory.json"))
        require(before["inventory"] == after["inventory"]
                and after["hashes"] == read(SOURCE / (service + "-overlay.json")),
                "Runtime inventory evidence mismatch")
    return candidates


def main():
    require(not sys.argv[1:], "No arguments expected")
    require(run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain")
            and run("git", "rev-parse", "HEAD") == run("git", "rev-parse", "origin/main"),
            "Expected synchronized clean main")
    checkout = run("git", "rev-parse", "HEAD")
    run("git", "merge-base", "--is-ancestor", build.SOURCE, checkout)
    require(not run("git", "diff", "--name-only", build.SOURCE, checkout, "--",
                    "apps", "packages", "examples", "Dockerfile", ".dockerignore",
                    "compose.yaml", "package.json", "pnpm-lock.yaml",
                    "pnpm-workspace.yaml", ".npmrc"),
            "Runtime source differs from qualified candidate")
    candidates = verify_source()
    require(run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Expected local Docker Desktop context")
    endpoint = run("docker", "context", "inspect", "desktop-linux",
                   "--format", "{{.Endpoints.docker.Host}}")
    require(endpoint.startswith("unix://"), "Expected local Docker Unix socket")
    socket = endpoint.removeprefix("unix://")
    baseline = build.recovery.production_snapshot()
    require(baseline == read(SOURCE / "production-after.json")
            == read(SOURCE / "production-before.json"), "Production baseline mismatch")
    build.accepted_evidence(baseline)
    build.fixture_clear()
    build.resources(18)
    out = Path(tempfile.mkdtemp(prefix="docker-security-", dir=ROOT / "tmp/fp037"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", baseline)
    save(out / "candidate-binding.json", {
        "sourceCommit": build.SOURCE,
        "qualificationCheckout": checkout,
        "candidateEvidence": build.verified_manifest(SOURCE, 106),
        "candidateImages": EXPECTED,
        "parentImages": {service: value["id"] for service, value in build.PARENTS.items()},
    })
    statuses = {}
    reports = {}
    failure = None
    try:
        version = run("docker", "scout", "version")
        (out / "scout-version.txt").write_text(version + "\n")
        images = api(socket, "/images/json", "manifests=true", "all=true")
        # Save only the local entries for the four exact indexes.
        ids = set(EXPECTED.values()) | {p["id"] for p in build.PARENTS.values()}
        save(out / "image-manifests.json", [i for i in images if i.get("Id") in ids])
        for service, candidate in candidates.items():
            build.resources(18)
            parent = build.PARENTS[service]
            identity = EXPECTED[service]
            require(candidate["imageId"] == identity and candidate["parentId"] == parent["id"]
                    and inspect(candidate["tag"])["Id"] == identity
                    and inspect(parent["tag"])["Id"] == parent["id"] == baseline[service][1],
                    "Candidate or parent identity changed")
            platform = platform_manifest(images, identity)
            parent_platform = platform_manifest(images, parent["id"])
            report = verify_attestations(socket, out, service, identity, platform,
                                         parent["id"], parent_platform)
            for role, image in (("parent", parent["id"]), ("candidate", identity)):
                label = service + "-" + role
                sarif = out / (label + ".sarif.json")
                sbom = out / (label + ".spdx.json")
                scout(out, label + "-quickview", ["quickview"], image, statuses)
                scout(out, label + "-cves", ["cves"], image, statuses)
                scout(out, label + "-fixable-critical-high",
                      ["cves", "--only-severity", "critical,high", "--only-fixed"],
                      image, statuses)
                scout(out, label + "-sarif", ["cves", "--format", "sarif",
                                               "--output", str(sarif)], image, statuses, sarif)
                scout(out, label + "-sbom", ["sbom", "--format", "spdx",
                                              "--output", str(sbom)], image, statuses, sbom)
                require(read(sbom).get("spdxVersion") and read(sbom).get("packages"),
                        "Invalid Scout SPDX inventory")
                scout(out, label + "-policy", ["policy"], image, statuses)
            before = records(out / (service + "-parent.sarif.json"))
            after = records(out / (service + "-candidate.sarif.json"))
            added, removed = difference(before, after), difference(after, before)
            save(out / (service + "-vulnerability-delta.json"),
                 {"addedOrChanged": added, "removedOrChanged": removed})
            report.update({"parentId": parent["id"], "candidateId": identity,
                           "parentRecords": sum(before.values()),
                           "candidateRecords": sum(after.values()),
                           "addedOrChanged": sum((after - before).values()),
                           "removedOrChanged": sum((before - after).values()),
                           "selectedVulnerabilityRecordsUnchanged": before == after})
            reports[service] = report
            save(out / (service + "-comparison.json"), report)
            print(json.dumps(report, indent=2), flush=True)
            require(build.recovery.production_snapshot() == baseline, "Production changed")
            build.fixture_clear()
        require(run("docker", "scout", "version") == version, "Scout version changed")
    except BaseException as error:
        failure = str(error)
        print("SECURITY EVIDENCE FAILED:", failure, flush=True)
    finally:
        try:
            after = build.recovery.production_snapshot()
            save(out / "production-after.json", after)
            require(after == baseline, "Production changed")
            for service, candidate in candidates.items():
                require(inspect(candidate["tag"])["Id"] == EXPECTED[service],
                        "Candidate alias changed")
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == checkout, "Working tree changed")
            build.fixture_clear()
            save(out / "resources-after.json", build.resources(18))
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        save(out / "outcome.json", {
            "passed": failure is None and len(reports) == 2,
            "failure": failure, "comparisons": reports,
            "allSelectedVulnerabilityRecordsUnchanged": len(reports) == 2 and
                all(r["selectedVulnerabilityRecordsUnchanged"] for r in reports.values()),
            "additionalInference": False, "productionDeploymentAuthorized": False,
            "riskDispositionApproved": False, "liveCompiledRuntimeQualified": False,
            "productionCutoverPerformed": False,
            "sourceCommit": build.SOURCE, "candidateImages": EXPECTED,
        })
        with (out / "SHA256SUMS").open("w") as manifest:
            for path in sorted(out.iterdir()):
                if path.name != "SHA256SUMS" and path.is_file() and not path.is_symlink():
                    manifest.write(hashlib.sha256(path.read_bytes()).hexdigest()
                                   + "  " + path.name + "\n")
        print("Evidence directory:", out, flush=True)
    require(failure is None and len(reports) == 2, "Security evidence incomplete")
    print("FP-037 EXACT-IMAGE SECURITY EVIDENCE COLLECTED; REVIEW REQUIRED", flush=True)


if __name__ == "__main__":
    main()
