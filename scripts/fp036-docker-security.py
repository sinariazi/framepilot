#!/usr/bin/env python3
"""Collect private exact-image attestation and vulnerability comparison evidence."""
import collections
import hashlib
import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
spec = importlib.util.spec_from_file_location(
    "candidate_build", ROOT / "scripts/fp036-docker-candidates.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)
run, require, save, inspect = build.run, build.require, build.save, build.inspect
SOURCE = ROOT / "tmp/fp036/docker-candidates-8b617kbu"
EXPECTED = {
    "studio": "sha256:e9b37974b978dd1392a94ca92d23c660468c78aca3bdc22eb28188d65850459b",
    "worker": "sha256:966bdf8f571c52fd344a7015ea3b0d21dcfe8d84a219f12839eba68258e26f8d",
}
SPDX = "https://spdx.dev/Document"
SLSA = "https://slsa.dev/provenance/v1"


def read(path):
    return json.loads(path.read_text())


def verify_source():
    require(SOURCE.resolve().parent == (ROOT / "tmp/fp036").resolve(),
            "Invalid candidate evidence path")
    manifest = SOURCE / "SHA256SUMS"
    seen = set()
    for line in manifest.read_text().splitlines():
        digest, name = line.split("  ", 1)
        path = SOURCE / name
        require(not Path(name).is_absolute() and ".." not in Path(name).parts
                and name not in seen and path.is_file() and not path.is_symlink()
                and path.resolve().is_relative_to(SOURCE.resolve()),
                "Unsafe candidate manifest")
        require(hashlib.sha256(path.read_bytes()).hexdigest() == digest,
                "Candidate manifest mismatch")
        seen.add(name)
    require(len(seen) == 179 and {"outcome.json", "production-before.json",
                                  "production-after.json"}.issubset(seen),
            "Incomplete candidate evidence")
    outcome = read(SOURCE / "outcome.json")
    require(outcome["passed"] and not outcome["productionDeploymentAuthorized"],
            "Candidate build not accepted")
    return outcome["candidates"]


def api(socket, path, *parameters):
    args = ["curl", "--silent", "--show-error", "--fail", "--max-time", "90",
            "--unix-socket", socket, "--get"]
    for parameter in parameters:
        args += ["--data-urlencode", parameter]
    return json.loads(run(*args, "http://localhost/v1.55" + path, timeout=100))


def platform_manifest(images, identity):
    matches = [image for image in images if image.get("Id") == identity]
    require(len(matches) == 1, "Exact local image index missing from Engine inventory")
    manifests = matches[0].get("Manifests") or []
    eligible = []
    for item in manifests:
        descriptor = item.get("Descriptor", {})
        platform = (item.get("ImageData") or {}).get("Platform") or descriptor.get("platform") or {}
        if platform.get("os") == "linux" and platform.get("architecture") == "arm64":
            eligible.append(descriptor.get("digest"))
    require(len(eligible) == 1 and isinstance(eligible[0], str)
            and re.fullmatch(r"sha256:[a-f0-9]{64}", eligible[0]),
            "Cannot independently identify exact ARM64 platform manifest")
    return eligible[0]


def verify_attestations(socket, out, service, candidate, platform, parent, parent_platform):
    records = api(socket, "/images/" + candidate + "/attestations",
                  'platform={"os":"linux","architecture":"arm64"}', "statement=true")
    save(out / (service + "-attestations.json"), records)
    require(isinstance(records, list) and len(records) == 2,
            "Expected two attached statements")
    statements = {}
    for record in records:
        statement = record["Statement"]
        kind = record["PredicateType"]
        require(kind in (SPDX, SLSA) and kind not in statements
                and statement["predicateType"] == kind, "Unexpected predicate type")
        require(any(subject.get("digest", {}).get("sha256") == platform.split(":")[1]
                    for subject in statement["subject"]), "Attestation subject mismatch")
        statements[kind] = statement["predicate"]
    require(set(statements) == {SPDX, SLSA}, "Incomplete attestations")
    sbom = statements[SPDX]
    require(sbom.get("spdxVersion") == "SPDX-2.3" and bool(sbom.get("packages")),
            "Missing SPDX 2.3 package inventory")
    dependencies = statements[SLSA]["buildDefinition"]["resolvedDependencies"]
    digests = {item.get("digest", {}).get("sha256") for item in dependencies}
    require(parent.split(":")[1] in digests or parent_platform.split(":")[1] in digests,
            "Expected exact parent digest absent from provenance")
    return {"platformManifest": platform, "parentPlatformManifest": parent_platform,
            "subjectsVerified": True, "parentMaterialVerified": True,
            "spdxPackages": len(sbom["packages"]), "unsigned": True}


def scout(out, label, args, identity, statuses, output=None):
    cmd = ["docker", "scout", *args, "local://" + identity]
    path = out / (label + ".txt")
    print("Scout:", label, flush=True)
    with path.open("x") as stream:
        result = subprocess.run(cmd, cwd=ROOT, stdin=subprocess.DEVNULL,
                                stdout=stream, stderr=subprocess.STDOUT, timeout=600)
    statuses[label] = result.returncode
    save(out / "command-status.json", statuses)
    # Policy failure is an observation, not a passed security policy.
    if output is not None:
        require(output.is_file() and output.stat().st_size > 0 and result.returncode == 0,
                "Missing or unsuccessful structured Scout output: " + label)
    elif args[0] != "policy":
        require(result.returncode == 0, "Scout command failed: " + label)
    else:
        require(path.stat().st_size > 0, "Missing policy output")


def records(path):
    report = read(path)
    require(report.get("version") == "2.1.0" and report.get("runs"), "Invalid SARIF")
    findings = []
    for invocation in report["runs"]:
        require(isinstance(invocation.get("results"), list), "Missing SARIF results")
        for item in invocation["results"]:
            require(item.get("ruleId") and item.get("message"), "Malformed SARIF result")
            findings.append({key: item.get(key) for key in
                             ("ruleId", "level", "message", "properties")})
    return collections.Counter(json.dumps(item, sort_keys=True) for item in findings)


def difference(before, after):
    return [{"count": count, "record": json.loads(key)} for key, count in
            sorted((after - before).items())]


def main():
    require(not sys.argv[1:], "No arguments expected")
    require(run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain")
            and run("git", "rev-parse", "HEAD") == run("git", "rev-parse", "origin/main"),
            "Expected synchronized clean main")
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
    build.resources(18)
    out = Path(tempfile.mkdtemp(prefix="docker-security-", dir=ROOT / "tmp/fp036"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", baseline)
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
            require(not run("git", "status", "--porcelain"), "Working tree changed")
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        save(out / "outcome.json", {
            "passed": failure is None and len(reports) == 2,
            "failure": failure, "comparisons": reports,
            "allSelectedVulnerabilityRecordsUnchanged": len(reports) == 2 and
                all(r["selectedVulnerabilityRecordsUnchanged"] for r in reports.values()),
            "additionalInference": False, "productionDeploymentAuthorized": False,
            "riskDispositionApproved": False, "liveCompiledRuntimeQualified": False,
        })
        with (out / "SHA256SUMS").open("w") as manifest:
            for path in sorted(out.iterdir()):
                if path.name != "SHA256SUMS" and path.is_file() and not path.is_symlink():
                    manifest.write(hashlib.sha256(path.read_bytes()).hexdigest()
                                   + "  " + path.name + "\n")
        print("Evidence directory:", out, flush=True)
    require(failure is None and len(reports) == 2, "Security evidence incomplete")
    print("FP-036 EXACT-IMAGE SECURITY EVIDENCE COLLECTED; REVIEW REQUIRED", flush=True)


if __name__ == "__main__":
    main()
