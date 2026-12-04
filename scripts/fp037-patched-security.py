#!/usr/bin/env python3
"""Collect fresh exact-image Scout evidence for the FP-037 security patch."""
import hashlib
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
spec = importlib.util.spec_from_file_location(
    "security_patch", ROOT / "scripts/fp037-security-patch.py")
patch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(patch)
security, build = patch.security, patch.build
run, require, save, inspect = build.run, build.require, build.save, build.inspect
read = build.read
SOURCE = ROOT / "tmp/fp037/security-patch-5nxqeqk0"
PREVIOUS = ROOT / "tmp/fp037/docker-security-tyxyzywq"
EXPECTED = {
    "studio": "sha256:c5f6ed3fa80f0e1f6ca6ae22a44a7086de8f98468e2e38763f1aac8142164c88",
    "worker": "sha256:cfc1a67ff2db33a147c8527496ee29809c7773265a4de97036ad039facb142da",
}
TARGET_CVES = {
    "CVE-2026-121229", "CVE-2026-121173", "CVE-2026-121048",
    "CVE-2026-130979", "CVE-2026-131042", "CVE-2026-107496",
    "CVE-2026-84786", "CVE-2026-107493",
}
ANSI = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]")


def verify_source(baseline):
    original = security.verify_source()
    patch.binding(baseline)
    build.verified_manifest(SOURCE, 20)
    outcome = read(SOURCE / "outcome.json")
    require(outcome["passed"] is True and outcome["failure"] is None
            and outcome["sourceCommit"] == build.SOURCE
            and outcome["qualificationCheckout"] == "88fa70b7426aec62707fb8b6bfcec1f230114549"
            and all(outcome[k] is False for k in (
                "productionCutoverPerformed", "productionDeploymentAuthorized",
                "additionalInference", "attestationsVerified",
                "liveCompiledRuntimeQualified", "riskDispositionApproved",
                "canonicalFullBuildQualified")), "Unaccepted security patch")
    require(baseline == read(SOURCE / "production-before.json")
            == read(SOURCE / "production-after.json"), "Production changed")
    candidates = outcome["candidates"]
    require(set(candidates) == set(EXPECTED), "Unexpected patched candidate set")
    for service, report in candidates.items():
        require(report == read(SOURCE / (service + "-candidate.json"))
                and report["imageId"] == EXPECTED[service]
                and report["parentId"] == original[service]["imageId"]
                and report["tag"] == f"framepilot-{service}:fp037-security-{build.SOURCE[:12]}"
                and report["sourceCommit"] == build.SOURCE
                and report["packageChanges"] == patch.PLANS[service]
                and all(report[k] is True for k in (
                    "sourceHashesVerified", "parentLayersPreserved", "exactPackageDeltaVerified")),
                "Patched record mismatch: " + service)
        image = inspect(report["tag"])
        require(image["Id"] == report["imageId"] and image["Config"]["User"] == "node",
                "Patched image identity/configuration mismatch")
        before = read(SOURCE / (service + "-before-inventory.json"))
        after = read(SOURCE / (service + "-after-inventory.json"))
        patch.inventory_delta(before, after, service)
        require(before == read(security.SOURCE / (service + "-candidate-inventory.json")),
                "Original candidate inventory mismatch")
    return candidates


def scout_idle():
    processes = run("ps", "-axo", "pid=,comm=").splitlines()
    require(not any("docker-scout" in line.lower() for line in processes),
            "An existing Docker Scout process is active")


def scratch_root():
    root = Path(os.environ["TMPDIR"]).resolve()
    require(root.is_dir() and root.name == "T"
            and str(root).startswith("/private/var/folders/")
            and root.stat().st_uid == os.getuid(), "Unexpected macOS temporary directory")
    return root


def collect(out, scratch, name, args, identity, statuses, structured=None):
    build.resources(18)
    scout_idle()
    env = dict(os.environ, TMPDIR=str(scratch), TMP=str(scratch), TEMP=str(scratch))
    print("Scout:", name, flush=True)
    with (out / (name + ".txt")).open("x") as log:
        process = subprocess.run(
            ["docker", "scout", *args, "local://" + identity],
            cwd=ROOT, stdin=subprocess.DEVNULL, stdout=log,
            stderr=subprocess.STDOUT, env=env, timeout=600)
    statuses[name] = process.returncode
    save(out / "command-status.json", statuses)
    require((out / (name + ".txt")).stat().st_size > 0 or structured is not None,
            "Missing scanner output")
    if args[0] != "policy":
        require(process.returncode == 0, "Scanner command failed: " + name)
    if structured is not None:
        require(structured.is_file() and structured.stat().st_size > 0
                and process.returncode == 0, "Missing structured output")
    # If Scout ignores the private TMPDIR, do not delete the shared location.
    require(not (scratch.parent / "docker-scout").exists(),
            "Scout used shared temporary directory; stop for targeted cleanup")


def remove_owned_scratch(scratch, identity):
    root = scratch_root()
    require(scratch.parent == root and scratch.resolve() == scratch
            and scratch.name.startswith("fp037-scout-") and not scratch.is_symlink(),
            "Unsafe temporary cleanup target")
    require(scratch.stat().st_uid == os.getuid()
            and (scratch.stat().st_dev, scratch.stat().st_ino) == identity
            and not os.path.ismount(scratch), "Temporary ownership changed")
    scout_idle()
    usage = subprocess.run(["lsof", "-nP", "+D", str(scratch)],
                           stdin=subprocess.DEVNULL, capture_output=True, timeout=120)
    require(usage.returncode == 1 and not usage.stdout.strip() and not usage.stderr.strip(),
            "Cannot verify unused private scratch directory")
    shutil.rmtree(scratch)
    require(not scratch.exists(), "Temporary cleanup incomplete")


def summarize(records):
    counts = {}
    cves = set()
    for key, count in records.items():
        row = json.loads(key)
        level = row.get("level") or "unspecified"
        counts[level] = counts.get(level, 0) + count
        cves.update(re.findall(r"CVE-\d{4}-\d+", row["ruleId"]))
    return {"records": sum(records.values()), "sarifLevels": counts,
            "cves": sorted(cves)}


def assess(out, service, candidate, statuses, socket, images):
    identity = candidate["imageId"]
    parent = candidate["parentId"]
    platform = security.platform_manifest(images, identity)
    parent_platform = security.platform_manifest(images, parent)
    report = security.verify_attestations(
        socket, out, service, identity, platform, parent, parent_platform)
    root = scratch_root()
    require(not (root / "docker-scout").exists(),
            "Shared Scout scratch exists; inspect before running")
    scratch = Path(tempfile.mkdtemp(prefix="fp037-scout-" + service + "-", dir=root))
    scratch_identity = (scratch.stat().st_dev, scratch.stat().st_ino)
    print("Private Scout scratch:", scratch, flush=True)
    label = service + "-patched"
    sarif = out / (label + ".sarif.json")
    fixed = out / (label + "-fixable-critical-high.sarif.json")
    sbom = out / (label + ".spdx.json")
    operations = [
        ("quickview", ["quickview"], None),
        ("cves", ["cves"], None),
        ("fixable-critical-high", ["cves", "--only-severity", "critical,high",
                                 "--only-fixed", "--format", "sarif",
                                 "--output", str(fixed)], fixed),
        ("sarif", ["cves", "--format", "sarif", "--output", str(sarif)], sarif),
        ("sbom", ["sbom", "--format", "spdx", "--output", str(sbom)], sbom),
        ("policy", ["policy"], None),
    ]
    try:
        for operation, args, structured in operations:
            collect(out, scratch, label + "-" + operation, args, identity, statuses, structured)
        require(read(sbom).get("spdxVersion") and read(sbom).get("packages"),
                "Invalid Scout SPDX inventory")
        before = security.records(PREVIOUS / (service + "-candidate.sarif.json"))
        after = security.records(sarif)
        fixable = security.records(fixed)
        # Compare with retained, earlier unpatched scans, not a simultaneous rescan.
        delta = {"addedOrChanged": security.difference(before, after),
                 "removedOrChanged": security.difference(after, before)}
        save(out / (service + "-vulnerability-delta.json"), delta)
        summary = summarize(after)
        target_remaining = sorted(TARGET_CVES.intersection(summary["cves"]))
        fixable_summary = summarize(fixable)
        policy = ANSI.sub("", (out / (label + "-policy.txt")).read_text(errors="replace"))
        lines = policy.splitlines()
        policy_findings = [line.strip() for line in lines if "CVE-" in line
                           and re.search(r"\b(?:CRITICAL|HIGH)\b", line)]
        quickview = ANSI.sub("", (out / (label + "-quickview.txt")).read_text(errors="replace"))
        quickview_no_fixable = any("No fixable critical or high vulnerabilities" in line
                                   and "0C" in line and "0H" in line
                                   for line in quickview.splitlines())
        report.update({
            "parentId": parent, "candidateId": identity,
            "historicalParentRecords": sum(before.values()),
            "candidateRecords": sum(after.values()),
            "addedOrChanged": sum((after - before).values()),
            "removedOrChanged": sum((before - after).values()),
            "comparisonIsContemporaneous": False,
            "sarifLevels": summary["sarifLevels"],
            "targetedCvesRemaining": target_remaining,
            "fixableCriticalHighRecords": fixable_summary["records"],
            "fixableCriticalHighCves": fixable_summary["cves"],
            "policyCriticalHighLines": policy_findings,
            "quickviewNoFixableCriticalHigh": quickview_no_fixable,
            "targetedFixesScannerVerified": (
                not target_remaining and not fixable and not policy_findings
                and quickview_no_fixable),
        })
        remove_owned_scratch(scratch, scratch_identity)
        report["privateScratchRemoved"] = True
        save(out / (service + "-comparison.json"), report)
        print(json.dumps(report, indent=2), flush=True)
        return report
    except BaseException:
        print("If present, retained private scratch:", scratch, flush=True)
        raise


def main():
    require(not sys.argv[1:], "No arguments expected")
    require(run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain")
            and run("git", "rev-parse", "HEAD") == run("git", "rev-parse", "origin/main"),
            "Expected synchronized clean main")
    checkout = run("git", "rev-parse", "HEAD")
    require(not run("git", "diff", "--name-only", build.SOURCE, checkout, "--",
                    "apps", "packages", "examples", "Dockerfile", ".dockerignore",
                    "compose.yaml", "package.json", "pnpm-lock.yaml",
                    "pnpm-workspace.yaml", ".npmrc"), "Runtime source changed")
    require(run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected Docker context")
    baseline = build.recovery.production_snapshot()
    candidates = verify_source(baseline)
    build.accepted_evidence(baseline)
    build.fixture_clear()
    scout_idle()
    root = scratch_root()
    require(not (root / "docker-scout").exists()
            and not list(root.glob("fp037-scout-*")), "Retained Scout scratch present")
    endpoint = run("docker", "context", "inspect", "desktop-linux",
                   "--format", "{{.Endpoints.docker.Host}}")
    require(endpoint.startswith("unix://"), "Expected local Unix socket")
    socket = endpoint.removeprefix("unix://")
    old_binding = build.verified_manifest(
        PREVIOUS, len((PREVIOUS / "SHA256SUMS").read_text().splitlines()))
    retained = read(PREVIOUS / "outcome.json")
    require(retained["candidateImages"] == security.EXPECTED
            and retained["passed"] is False
            and retained["failure"] == "Build resource gate failed",
            "Unexpected retained security outcome")
    initial = build.resources(35)
    out = Path(tempfile.mkdtemp(prefix="patched-security-", dir=ROOT / "tmp/fp037"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", baseline)
    save(out / "resources-before.json", initial)
    save(out / "candidate-binding.json", {
        "sourceCommit": build.SOURCE, "qualificationCheckout": checkout,
        "patchedEvidence": build.verified_manifest(SOURCE, 20),
        "historicalSecurityEvidence": old_binding, "candidateImages": EXPECTED,
    })
    statuses, reports = {}, {}
    failure = None
    try:
        version = run("docker", "scout", "version")
        (out / "scout-version.txt").write_text(version + "\n")
        images = security.api(socket, "/images/json", "manifests=true", "all=true")
        ids = set(EXPECTED.values()) | set(security.EXPECTED.values())
        save(out / "image-manifests.json", [i for i in images if i.get("Id") in ids])
        for service, candidate in candidates.items():
            build.resources(30)
            reports[service] = assess(out, service, candidate, statuses, socket, images)
            require(build.recovery.production_snapshot() == baseline, "Production changed")
        require(run("docker", "scout", "version") == version, "Scanner version changed")
    except BaseException as exc:
        failure = str(exc)
    finally:
        try:
            after = build.recovery.production_snapshot()
            save(out / "production-after.json", after)
            require(after == baseline, "Production changed")
            verify_source(baseline)
            build.fixture_clear()
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == checkout, "Source changed")
            require(not (root / "docker-scout").exists()
                    and not list(root.glob("fp037-scout-*")), "Retained Scout scratch")
            save(out / "resources-after.json", build.resources(25))
        except BaseException as exc:
            failure = (failure + "; " if failure else "") + str(exc)
        passed = failure is None and set(reports) == set(EXPECTED) and len(statuses) == 12
        fixes = passed and all(report["targetedFixesScannerVerified"] for report in reports.values())
        save(out / "outcome.json", {
            "passed": passed, "failure": failure, "comparisons": reports,
            "targetedFixesScannerVerified": fixes,
            "sourceCommit": build.SOURCE, "candidateImages": EXPECTED,
            "comparisonIsContemporaneous": False,
            "additionalInference": False, "productionDeploymentAuthorized": False,
            "riskDispositionApproved": False, "liveCompiledRuntimeQualified": False,
            "productionCutoverPerformed": False,
        })
        (out / "SHA256SUMS").write_text("".join(
            hashlib.sha256(p.read_bytes()).hexdigest() + "  " + p.name + "\n"
            for p in sorted(out.iterdir()) if p.is_file() and p.name != "SHA256SUMS"))
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        require(passed, "Patched security evidence incomplete; retain evidence")

if __name__ == "__main__":
    main()
