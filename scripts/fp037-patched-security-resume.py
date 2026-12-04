#!/usr/bin/env python3
"""Resume FP-037 patched-image verification after the final resource gate failed."""
import hashlib
import importlib.util
import json
import os
import re
import sys
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
spec = importlib.util.spec_from_file_location(
    "patched_security", ROOT / "scripts/fp037-patched-security.py")
scan = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scan)
build, security = scan.build, scan.security
run, require, save, read = scan.run, scan.require, scan.save, scan.read
SOURCE = ROOT / "tmp/fp037/patched-security-__f6slhn"
OPS = {"quickview", "cves", "fixable-critical-high", "sarif", "sbom", "policy"}


def residual_errors(records):
    rows = []
    for key, count in sorted(records.items()):
        row = json.loads(key)
        if row.get("level") != "error":
            continue
        serialized = json.dumps(row)
        rows.append({"count": count, "ruleId": row["ruleId"],
                     "packages": sorted(set(re.findall(r'pkg:[^\s"<>\\]+', serialized))),
                     "message": row.get("message")})
    return rows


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
    candidates = scan.verify_source(baseline)
    build.accepted_evidence(baseline)
    build.fixture_clear()
    scan.scout_idle()
    root = scan.scratch_root()
    require(not (root / "docker-scout").exists()
            and not list(root.glob("fp037-scout-*")), "Retained Scout scratch present")
    binding = build.verified_manifest(SOURCE, 32)
    previous = build.verified_manifest(
        scan.PREVIOUS, len((scan.PREVIOUS / "SHA256SUMS").read_text().splitlines()))
    original = read(SOURCE / "outcome.json")
    require(original["passed"] is False
            and original["failure"] == "Build resource gate failed"
            and original["targetedFixesScannerVerified"] is False
            and original["candidateImages"] == scan.EXPECTED
            and original["sourceCommit"] == build.SOURCE
            and all(original[k] is False for k in (
                "comparisonIsContemporaneous", "additionalInference",
                "productionDeploymentAuthorized", "riskDispositionApproved",
                "liveCompiledRuntimeQualified", "productionCutoverPerformed")),
            "Unexpected retained outcome")
    require(baseline == read(SOURCE / "production-before.json")
            == read(SOURCE / "production-after.json"), "Production changed")
    old_binding = read(SOURCE / "candidate-binding.json")
    require(old_binding["candidateImages"] == scan.EXPECTED
            and old_binding["sourceCommit"] == build.SOURCE
            and old_binding["patchedEvidence"] == build.verified_manifest(scan.SOURCE, 20)
            and old_binding["historicalSecurityEvidence"] == previous,
            "Retained candidate binding mismatch")
    statuses = read(SOURCE / "command-status.json")
    require(set(statuses) == {f"{s}-patched-{op}" for s in candidates for op in OPS}
            and all(status == 0 for name, status in statuses.items()
                    if not name.endswith("-policy")), "Incomplete scanner commands")
    require(set(original["comparisons"]) == set(candidates), "Missing comparisons")
    endpoint = run("docker", "context", "inspect", "desktop-linux",
                   "--format", "{{.Endpoints.docker.Host}}")
    require(endpoint.startswith("unix://"), "Expected local Unix socket")
    socket = endpoint.removeprefix("unix://")
    images = security.api(socket, "/images/json", "manifests=true", "all=true")
    out = Path(tempfile.mkdtemp(prefix="patched-security-resume-", dir=ROOT / "tmp/fp037"))
    print("Evidence directory:", out, flush=True)
    save(out / "retained-binding.json", binding)
    save(out / "production-before.json", baseline)
    reports = {}
    resource_passed = False
    failure = None
    try:
        for service, candidate in candidates.items():
            label = service + "-patched"
            retained = original["comparisons"][service]
            require(retained == read(SOURCE / (service + "-comparison.json")),
                    "Retained comparison mismatch")
            identity, parent = candidate["imageId"], candidate["parentId"]
            platform = security.platform_manifest(images, identity)
            parent_platform = security.platform_manifest(images, parent)
            live = security.verify_attestations(
                socket, out, service, identity, platform, parent, parent_platform)
            require(all(retained[k] == v for k, v in live.items())
                    and retained["candidateId"] == identity and retained["parentId"] == parent,
                    "Attestation binding changed")
            def normalized(path):
                return sorted(json.dumps(item, sort_keys=True) for item in read(path))
            require(normalized(out / (service + "-attestations.json"))
                    == normalized(SOURCE / (service + "-attestations.json")),
                    "Retained attestation content differs")
            before = security.records(scan.PREVIOUS / (service + "-candidate.sarif.json"))
            after = security.records(SOURCE / (label + ".sarif.json"))
            fixed = security.records(SOURCE / (label + "-fixable-critical-high.sarif.json"))
            summary = scan.summarize(after)
            delta = {"addedOrChanged": security.difference(before, after),
                     "removedOrChanged": security.difference(after, before)}
            require(delta == read(SOURCE / (service + "-vulnerability-delta.json")),
                    "Retained SARIF delta mismatch")
            require(retained["historicalParentRecords"] == sum(before.values())
                    and retained["candidateRecords"] == sum(after.values())
                    and retained["addedOrChanged"] == sum((after - before).values())
                    and retained["removedOrChanged"] == sum((before - after).values())
                    and retained["sarifLevels"] == summary["sarifLevels"],
                    "Retained SARIF summary mismatch")
            sbom = read(SOURCE / (label + ".spdx.json"))
            require(sbom.get("spdxVersion") and sbom.get("packages"), "Invalid Scout SPDX")
            policy = scan.ANSI.sub("", (SOURCE / (label + "-policy.txt")).read_text(errors="replace"))
            quickview = scan.ANSI.sub("", (SOURCE / (label + "-quickview.txt")).read_text(errors="replace"))
            findings = [line.strip() for line in policy.splitlines()
                        if "CVE-" in line and re.search(r"\b(?:CRITICAL|HIGH)\b", line)]
            no_fixable = any("No fixable critical or high vulnerabilities" in line
                             and "0C" in line and "0H" in line
                             for line in quickview.splitlines())
            remaining = sorted(scan.TARGET_CVES.intersection(summary["cves"]))
            require(not remaining and not fixed and not findings and no_fixable
                    and retained["targetedCvesRemaining"] == []
                    and retained["fixableCriticalHighRecords"] == 0
                    and retained["fixableCriticalHighCves"] == []
                    and retained["policyCriticalHighLines"] == []
                    and retained["quickviewNoFixableCriticalHigh"] is True
                    and retained["targetedFixesScannerVerified"] is True
                    and retained["privateScratchRemoved"] is True,
                    "Targeted remediation not verified")
            report = dict(retained)
            report["residualSarifErrors"] = residual_errors(after)
            report["policyExitCode"] = statuses[label + "-policy"]
            report["policySummary"] = [
                line.strip() for line in policy.splitlines()
                if any(word in line.lower() for word in (
                    "copyleft", "license", "base image", "attestation",
                    "fixable critical", "high-profile"))
                and "pkg:" not in line][:25]
            reports[service] = report
            save(out / (service + "-review.json"), report)
            print("\n" + service.upper() + " retained security review:", flush=True)
            print(json.dumps(report, indent=2), flush=True)
        require(build.recovery.production_snapshot() == baseline, "Production changed")
        save(out / "resources-after.json", build.resources(25))
        resource_passed = True
    except Exception as exc:
        failure = str(exc)
    finally:
        after = build.recovery.production_snapshot()
        save(out / "production-after.json", after)
        unchanged = after == baseline
        require(not run("git", "status", "--porcelain")
                and run("git", "rev-parse", "HEAD") == checkout, "Source changed")
        scan.verify_source(baseline)
        build.fixture_clear()
        scan.scout_idle()
        require(not (root / "docker-scout").exists()
                and not list(root.glob("fp037-scout-*")), "Retained Scout scratch")
        verified = set(reports) == set(candidates)
        passed = verified and resource_passed and unchanged and failure is None
        save(out / "outcome.json", {
            "passed": passed, "failure": failure, "comparisons": reports,
            "retainedSecurityEvidenceVerified": verified,
            "targetedFixesScannerVerified": verified,
            "resourceGatePassed": resource_passed,
            "candidateImages": scan.EXPECTED, "sourceCommit": build.SOURCE,
            "productionUnchanged": unchanged, "rescanned": False,
            "comparisonIsContemporaneous": False,
            "riskDispositionApproved": False, "productionDeploymentAuthorized": False,
            "liveCompiledRuntimeQualified": False, "productionCutoverPerformed": False,
            "additionalInference": False,
        })
        (out / "SHA256SUMS").write_text("".join(
            hashlib.sha256(p.read_bytes()).hexdigest() + "  " + p.name + "\n"
            for p in sorted(out.iterdir()) if p.is_file() and p.name != "SHA256SUMS"))
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        require(passed, "Retained evidence review incomplete; check host resource gate")

if __name__ == "__main__":
    main()
