#!/usr/bin/env python3
"""Build exact FP-037 Debian security patch candidates, without deploying."""
import hashlib
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
spec = importlib.util.spec_from_file_location(
    "candidate_security", ROOT / "scripts/fp037-docker-security.py")
security = importlib.util.module_from_spec(spec)
spec.loader.exec_module(security)
build = security.build
run, require, save, inspect = build.run, build.require, build.save, build.inspect
APT = ROOT / "tmp/fp037/apt-assessment-i92kd569"
OPENSSL_OLD = "3.5.9-1~deb13u1"
OPENSSL_NEW = "3.5.10-1~deb13u1"
CHROMIUM_OLD = "156.0.8078.114-1~deb13u1"
CHROMIUM_NEW = "156.0.8078.129-1~deb13u1"
PLANS = {
    "studio": {p: {"installed": OPENSSL_OLD, "planned": OPENSSL_NEW}
               for p in ("openssl", "libssl3t64", "openssl-provider-legacy")},
    "worker": {**{p: {"installed": OPENSSL_OLD, "planned": OPENSSL_NEW}
                  for p in ("openssl", "libssl3t64", "openssl-provider-legacy")},
               **{p: {"installed": CHROMIUM_OLD, "planned": CHROMIUM_NEW}
                  for p in ("chromium", "chromium-common")}},
}

# This script is copied into the build context, not installed into the final image.
# Verify the full dpkg inventory inside the same RUN before and after the install.
PATCH = r'''
import json
import os
import re
import subprocess
import sys

plan = json.loads(sys.argv[1])

def require(ok, message):
    if not ok:
        raise RuntimeError(message)

def inventory():
    raw = subprocess.check_output(
        ["dpkg-query", "-W", "-f=${db:Status-Abbrev}\t${Package}\t${Version}\n"],
        text=True)
    result = {}
    for line in raw.splitlines():
        status, package, version = line.split("\t")
        if status.strip() == "ii":
            require(package not in result, "Duplicate installed binary")
            result[package] = version
    return result

def run(*args):
    print("$ " + " ".join(args), flush=True)
    result = subprocess.run(args, text=True, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                            timeout=300)
    print(result.stdout, flush=True)
    require(result.returncode == 0, "APT command failed")
    return result.stdout

before = inventory()
require(all(before.get(p) == v["installed"] for p, v in plan.items()),
        "Installed baseline differs")
options = ["-o", "Acquire::AllowInsecureRepositories=false",
           "-o", "Acquire::AllowDowngradeToInsecureRepositories=false",
           "-o", "APT::Get::AllowUnauthenticated=false",
           "-o", "Acquire::Check-Valid-Until=true",
           "-o", "Acquire::Retries=1",
           "-o", "Acquire::http::Timeout=30",
           "-o", "Acquire::https::Timeout=30"]
os.environ["DEBIAN_FRONTEND"] = "noninteractive"
os.environ["LC_ALL"] = "C"
run("apt-get", *options, "-o", "APT::Update::Error-Mode=any", "update")
specs = [p + "=" + v["planned"] for p, v in sorted(plan.items())]
simulation = run("apt-get", *options, "-s", "--no-install-recommends",
                 "--no-remove", "install", *specs)
changes = {}
for line in simulation.splitlines():
    require(not line.startswith(("Remv ", "Purg ")), "Unexpected removal")
    if line.startswith("Inst "):
        match = re.match(r"^Inst (\S+)(?: \[([^\]]+)\])? \((\S+)", line)
        require(match, "Unknown APT plan syntax")
        p, old, new = match.groups()
        p = p.removesuffix(":arm64")
        require(p not in changes, "Duplicate change")
        changes[p] = {"installed": old, "planned": new}
require(changes == plan, "Live APT simulation differs from accepted exact plan")
# Download through authenticated APT and record package archive hashes in build log.
from pathlib import Path
clean_hook = Path("/etc/apt/apt.conf.d/docker-clean")
backup_hook = Path("/tmp/fp037-docker-clean")
require(not backup_hook.exists(), "Unexpected temporary hook backup")
if clean_hook.exists():
    clean_hook.rename(backup_hook)
run("apt-get", *options, "-y", "--download-only", "--no-install-recommends",
    "--no-remove", "install", *specs)
from pathlib import Path
import hashlib
archives = sorted(Path("/var/cache/apt/archives").glob("*.deb"))
require(len(archives) == len(plan), "Unexpected downloaded archive inventory")
seen = set()
for path in archives:
    package = subprocess.check_output(
        ["dpkg-deb", "-f", str(path), "Package"], text=True).strip()
    version = subprocess.check_output(
        ["dpkg-deb", "-f", str(path), "Version"], text=True).strip()
    require(package in plan and package not in seen
            and version == plan[package]["planned"], "Unexpected downloaded archive")
    seen.add(package)
    print("FP037_DEB_SHA256", hashlib.sha256(path.read_bytes()).hexdigest(),
          package, version, flush=True)
require(seen == set(plan), "Incomplete archive inventory")
run("apt-get", *options, "-y", "--no-download", "--no-install-recommends",
    "--no-remove", "install", *specs)
after = inventory()
expected = dict(before)
expected.update({p: v["planned"] for p, v in plan.items()})
require(after == expected, "Unexpected installed package delta")
require(not run("dpkg", "--audit").strip(), "dpkg audit not clean")
run("apt-get", "check")
if backup_hook.exists():
    backup_hook.rename(clean_hook)
run("apt-get", "clean")
import shutil
for path in Path("/var/lib/apt/lists").iterdir():
    if path.is_dir() and not path.is_symlink():
        shutil.rmtree(path)
    else:
        path.unlink()
print("FP037_EXACT_DPKG_DELTA_VERIFIED", flush=True)
'''

def binding(baseline):
    accepted = build.verified_manifest(APT, 10)
    outcome = build.read(APT / "outcome.json")
    require(outcome["passed"] is True and outcome["failure"] is None
            and outcome["productionUnchanged"] is True
            and outcome["assessmentContainersRemoved"] is True
            and all(outcome[k] is False for k in (
                "packagesInstalled", "imagesBuilt", "additionalInference",
                "productionCutoverPerformed", "riskDispositionApproved")),
            "APT assessment not accepted")
    require(baseline == build.read(APT / "production-before.json")
            == build.read(APT / "production-after.json"), "Production changed")
    require(set(outcome["reports"]) == set(PLANS), "Invalid plan set")
    for service, plan in PLANS.items():
        report = build.read(APT / (service + "-plan.json"))
        require(report == outcome["reports"][service]
                and report["imageId"] == security.EXPECTED[service]
                and report["changes"] == plan
                and report["installSimulationOnly"] is True
                and report["packageInventoryUnchanged"] is True,
                "APT plan mismatch: " + service)
    return accepted

def inventory_delta(before, after, service):
    a, b = before["inventory"], after["inventory"]
    expected = dict(a)
    packages = dict(line.split("\t", 1) for line in a["dpkg"])
    require(len(packages) == len(a["dpkg"]), "Duplicate package names")
    for package, version in PLANS[service].items():
        require(packages.get(package) == version["installed"], "Old package mismatch")
        packages[package] = version["planned"]
    expected["dpkg"] = sorted(p + "\t" + v for p, v in packages.items())
    # The Chromium wrapper is part of the patched package. Its hash may change.
    if service == "worker":
        require(a["chromium"] and b["chromium"], "Missing Chromium wrapper")
        expected["chromium"] = b["chromium"]
    require(expected == b, "Unexpected selected runtime inventory change")
    require(before["studioBuildId"] == after["studioBuildId"], "Studio build ID changed")
    require(before["hashes"] == after["hashes"], "Application source changed")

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
            and not os.environ.get("DOCKER_HOST")
            and not os.environ.get("BUILDX_BUILDER"), "Unexpected Docker context")
    candidates = security.verify_source()
    baseline = build.recovery.production_snapshot()
    accepted = binding(baseline)
    build.accepted_evidence(baseline)
    build.fixture_clear()
    require(not run("docker", "ps", "-aq", "--filter",
                    "label=framepilot.fp037.apt-assessment"), "Retained assessment container")
    initial = build.resources(35)
    out = Path(tempfile.mkdtemp(prefix="security-patch-", dir=ROOT / "tmp/fp037"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", baseline)
    save(out / "resources-before.json", initial)
    save(out / "apt-binding.json", accepted)
    reports = {}
    failure = None
    try:
        # Never overwrite an earlier candidate, even following a failed build.
        tags = {s: f"framepilot-{s}:fp037-security-0187ac678d34" for s in candidates}
        for tag in tags.values():
            check = subprocess.run(["docker", "image", "inspect", tag],
                                   stdin=subprocess.DEVNULL, capture_output=True, text=True)
            require(check.returncode == 1 and "No such image" in check.stderr,
                    "Patched candidate tag exists or inspection failed: " + tag)
        for service, candidate in candidates.items():
            build.resources(30)
            require(build.recovery.production_snapshot() == baseline, "Production changed")
            parent = inspect(candidate["tag"])
            require(parent["Id"] == candidate["imageId"], "Parent tag moved")
            files = build.read(security.SOURCE / (service + "-overlay.json"))
            prior = build.probe(candidate["tag"], files)
            require(prior == build.read(security.SOURCE / (service + "-candidate-inventory.json")),
                    "Retained candidate inventory mismatch")
            context = out / (service + "-context")
            context.mkdir()
            (context / "patch.py").write_text(PATCH)
            # Inline the script via a Dockerfile heredoc so no helper file persists.
            plan = json.dumps(PLANS[service], sort_keys=True, separators=(",", ":"))
            (context / "Dockerfile").write_text(
                "FROM " + candidate["tag"] + "\n"
                "USER root\n"
                "RUN /usr/bin/python3 - " + "'" + plan + "'" + " <<'PY'\n"
                + PATCH + "\nPY\nUSER node\n")
            metadata = out / (service + "-build-metadata.json")
            tag = tags[service]
            print("Building patched candidate:", tag, flush=True)
            with (out / (service + "-build.log")).open("w") as log:
                result = subprocess.run(
                    ["docker", "buildx", "build", "--platform", "linux/arm64",
                     "--load", "--pull=false", "--no-cache", "--progress=plain",
                     "--provenance=mode=max", "--sbom=true",
                     "--metadata-file", str(metadata), "--tag", tag,
                     "--label", "org.opencontainers.image.revision=" + build.SOURCE,
                     "--label", "framepilot.security.patch=fp037-openssl-chromium",
                     "--file", str(context / "Dockerfile"), str(context)],
                    cwd=ROOT, stdin=subprocess.DEVNULL, stdout=log,
                    stderr=subprocess.STDOUT, timeout=900)
            require(result.returncode == 0, "Patch build failed; inspect " + service + "-build.log")
            image = inspect(tag)
            require(image["Id"] != parent["Id"]
                    and image["RootFS"]["Layers"][:len(parent["RootFS"]["Layers"])]
                    == parent["RootFS"]["Layers"], "Unexpected parent layer lineage")
            for key in ("User", "Cmd", "Entrypoint", "WorkingDir", "Env", "ExposedPorts", "Volumes"):
                require(image["Config"].get(key) == parent["Config"].get(key),
                        "Runtime config changed: " + key)
            require(image["Config"]["User"] == "node", "Non-root runtime lost")
            current = build.probe(tag, files)
            inventory_delta(prior, current, service)
            logs = (out / (service + "-build.log")).read_text(errors="replace")
            require("FP037_EXACT_DPKG_DELTA_VERIFIED" in logs, "Missing install verification")
            archive_lines = [line.split("FP037_DEB_SHA256 ", 1)[1]
                             for line in logs.splitlines() if "FP037_DEB_SHA256 " in line]
            import re
            archive_hashes = {}
            for line in archive_lines:
                match = re.fullmatch(r"([a-f0-9]{64}) (\S+) (\S+)", line.strip())
                if match:
                    digest, package, version = match.groups()
                    require(package in PLANS[service]
                            and version == PLANS[service][package]["planned"],
                            "Archive version mismatch")
                    archive_hashes[package] = digest
            require(set(archive_hashes) == set(PLANS[service]), "Missing archive hashes")
            save(out / (service + "-before-inventory.json"), prior)
            save(out / (service + "-after-inventory.json"), current)
            report = {"tag": tag, "imageId": image["Id"], "parentId": parent["Id"],
                      "sourceCommit": build.SOURCE, "packageChanges": PLANS[service],
                      "archiveSha256": archive_hashes, "sourceHashesVerified": True,
                      "parentLayersPreserved": True, "exactPackageDeltaVerified": True,
                      "studioBuildId": current["studioBuildId"]}
            reports[service] = report
            save(out / (service + "-candidate.json"), report)
            print(json.dumps(report, indent=2), flush=True)
    except BaseException as exc:
        failure = str(exc)
    finally:
        try:
            after = build.recovery.production_snapshot()
            save(out / "production-after.json", after)
            require(after == baseline, "Production changed")
            security.verify_source()
            build.fixture_clear()
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == checkout, "Source changed")
            for service, report in reports.items():
                require(inspect(report["tag"])["Id"] == report["imageId"], "Patched alias moved")
            save(out / "resources-after.json", build.resources(25))
        except BaseException as exc:
            failure = (failure + "; " if failure else "") + str(exc)
        passed = failure is None and set(reports) == set(PLANS)
        save(out / "outcome.json", {"passed": passed, "failure": failure,
             "candidates": reports, "sourceCommit": build.SOURCE,
             "qualificationCheckout": checkout, "productionCutoverPerformed": False,
             "productionDeploymentAuthorized": False, "additionalInference": False,
             "attestationsVerified": False, "liveCompiledRuntimeQualified": False,
             "riskDispositionApproved": False, "canonicalFullBuildQualified": False})
        (out / "SHA256SUMS").write_text("".join(
            hashlib.sha256(p.read_bytes()).hexdigest() + "  " + str(p.relative_to(out)) + "\n"
            for p in sorted(out.rglob("*")) if p.is_file() and p.name != "SHA256SUMS"))
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        require(passed, "Patched image qualification incomplete; retain evidence")

if __name__ == "__main__":
    main()
