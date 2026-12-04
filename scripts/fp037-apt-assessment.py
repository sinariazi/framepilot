#!/usr/bin/env python3
"""Assess exact Debian upgrade plans in disposable FP-037 candidate containers."""
import hashlib
import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
import uuid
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
SCAN = ROOT / "tmp/fp037/docker-security-tyxyzywq"
LABEL = "framepilot.fp037.apt-assessment"
MARKER = "FP037_APT_ASSESSMENT_JSON="

PROBE = r'''
import json
import os
import re
import subprocess
import sys

service = sys.argv[1]
floors = {"openssl": "3.5.10-1~deb13u1",
          "chromium": "156.0.8078.129-1~deb13u1"}

def require(ok, message):
    if not ok:
        raise RuntimeError(message)

def run(*args):
    print("$ " + " ".join(args), flush=True)
    p = subprocess.run(args, text=True, capture_output=True,
                       stdin=subprocess.DEVNULL, timeout=150)
    if p.stderr:
        print(p.stderr, file=sys.stderr, flush=True)
    print(p.stdout, flush=True)
    require(p.returncode == 0, "Command failed: " + args[0])
    return p.stdout

def inventory():
    raw = subprocess.check_output(
        ["dpkg-query", "-W", "-f=${db:Status-Abbrev}\t${binary:Package}\t${source:Package}\t${Version}\n"],
        text=True, stdin=subprocess.DEVNULL)
    result = {}
    for line in raw.splitlines():
        status, package, source, version = line.split("\t")
        if status.strip() == "ii":
            require(package not in result, "Duplicate installed binary")
            result[package] = {"source": source, "version": version}
    return result

def ge(a, b):
    return subprocess.run(["dpkg", "--compare-versions", a, "ge", b],
                          stdin=subprocess.DEVNULL).returncode == 0

require(os.getuid() == 0, "Expected disposable root process")
require(run("dpkg", "--print-architecture").strip() == "arm64", "Wrong architecture")
before = inventory()
targets = {p: v for p, v in before.items() if v["source"] in floors}
require("openssl" in targets, "OpenSSL package not found")
require(("chromium" in targets) == (service == "worker"), "Unexpected Chromium inventory")
require(all(v["version"] == ("3.5.9-1~deb13u1" if v["source"] == "openssl"
                            else "156.0.8078.114-1~deb13u1") for v in targets.values()),
        "Installed source package version differs from assessed baseline")
options = ["-o", "Acquire::AllowInsecureRepositories=false",
           "-o", "Acquire::AllowDowngradeToInsecureRepositories=false",
           "-o", "APT::Get::AllowUnauthenticated=false",
           "-o", "Acquire::Check-Valid-Until=true",
           "-o", "Acquire::Retries=1",
           "-o", "Acquire::http::Timeout=30",
           "-o", "Acquire::https::Timeout=30"]
run("apt-get", *options, "-o", "APT::Update::Error-Mode=any", "update")
requested = {}
for package, value in sorted(targets.items()):
    policy = run("apt-cache", "policy", package)
    match = re.search(r"^\s*Candidate:\s*(\S+)\s*$", policy, re.M)
    require(match and match[1] != "(none)", "No candidate: " + package)
    candidate = match[1]
    require(ge(candidate, floors[value["source"]]),
            "Reported security floor unavailable: " + package)
    require(ge(candidate, value["version"]), "Downgrade: " + package)
    requested[package] = {**value, "candidate": candidate}
specs = [p + "=" + v["candidate"] for p, v in requested.items()]
simulation = run("apt-get", *options, "-s", "--no-install-recommends",
                 "--no-remove", "install", *specs)
changes = {}
for line in simulation.splitlines():
    require(not line.startswith(("Remv ", "Purg ")), "Unexpected package removal")
    if not line.startswith("Inst "):
        continue
    match = re.match(r"^Inst (\S+)(?: \[([^\]]+)\])? \((\S+)", line)
    require(match, "Unknown install plan syntax")
    package, old, new = match.groups()
    require(package not in changes, "Duplicate package change")
    if old:
        require(ge(new, old), "Planned downgrade: " + package)
    changes[package] = {"installed": old, "planned": new}
# APT may omit the native architecture suffix in its simulation output.
def plan_for(package):
    return changes.get(package) or changes.get(package.removesuffix(":arm64"))
for package, value in requested.items():
    plan = plan_for(package)
    require(plan and plan["planned"] == value["candidate"],
            "Requested exact upgrade missing: " + package)
require(inventory() == before, "Installed package inventory changed")
print("FP037_APT_ASSESSMENT_JSON=" + json.dumps({
    "service": service,
    "architecture": "arm64",
    "requested": requested,
    "changes": changes,
    "installSimulationOnly": True,
    "packageInventoryUnchanged": True,
}, sort_keys=True), flush=True)
'''

def assess(service, candidate, out):
    nonce = uuid.uuid4().hex
    name = "fp037-apt-" + service + "-" + nonce[:12]
    require(not inspect(candidate["tag"])["Config"].get("Volumes"),
            "Unexpected declared image volumes")
    cid = run("docker", "create", "--pull=never", "--platform=linux/arm64",
              "--name", name, "--label", LABEL + "=" + nonce,
              "--network", "bridge", "--user", "0:0", "--memory", "1g",
              "--cpus", "1", "--pids-limit", "128",
              "--security-opt", "no-new-privileges:true",
              "--env", "LC_ALL=C", "--env", "DEBIAN_FRONTEND=noninteractive",
              "--entrypoint", "/usr/bin/python3", candidate["imageId"],
              "-c", PROBE, service)
    try:
        info = json.loads(run("docker", "container", "inspect", cid))[0]
        require(info["Id"] == cid and info["Image"] == candidate["imageId"]
                and info["Config"]["Labels"][LABEL] == nonce
                and not info["Mounts"] and not info["HostConfig"]["Privileged"]
                and info["HostConfig"]["NetworkMode"] == "bridge"
                and not info["HostConfig"]["PortBindings"],
                "Unexpected disposable container configuration")
        with (out / (service + ".log")).open("wb") as log:
            result = subprocess.run(["docker", "start", "-a", cid],
                                    stdin=subprocess.DEVNULL, stdout=log,
                                    stderr=subprocess.STDOUT, timeout=480)
        require(result.returncode == 0, "APT assessment failed; inspect " + service + ".log")
        lines = (out / (service + ".log")).read_text(errors="replace").splitlines()
        reports = [json.loads(line[len(MARKER):]) for line in lines if line.startswith(MARKER)]
        require(len(reports) == 1, "Missing assessment report")
        report = reports[0]
        require(report["service"] == service and report["architecture"] == "arm64"
                and report["installSimulationOnly"] is True
                and report["packageInventoryUnchanged"] is True,
                "Invalid assessment result")
        report["imageId"] = candidate["imageId"]
        save(out / (service + "-plan.json"), report)
        print(json.dumps(report, indent=2), flush=True)
        return report
    finally:
        info = json.loads(run("docker", "container", "inspect", cid))[0]
        require(info["Id"] == cid and info["Config"]["Labels"][LABEL] == nonce,
                "Cannot prove ownership of disposable assessment container")
        run("docker", "rm", "-f", cid)

def main():
    require(not sys.argv[1:], "No arguments expected")
    require(run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain")
            and run("git", "rev-parse", "HEAD") == run("git", "rev-parse", "origin/main"),
            "Expected synchronized clean main")
    require(run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected Docker context")
    candidates = security.verify_source()
    count = len((SCAN / "SHA256SUMS").read_text().splitlines())
    binding = build.verified_manifest(SCAN, count)
    retained = build.read(SCAN / "outcome.json")
    require(retained["passed"] is False
            and retained["riskDispositionApproved"] is False
            and retained["productionCutoverPerformed"] is False,
            "Unexpected retained security outcome")
    baseline = build.recovery.production_snapshot()
    require(baseline == build.read(SCAN / "production-before.json")
            == build.read(SCAN / "production-after.json"), "Production changed")
    build.accepted_evidence(baseline)
    build.fixture_clear()
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL),
            "Retained assessment container")
    out = Path(tempfile.mkdtemp(prefix="apt-assessment-", dir=ROOT / "tmp/fp037"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", baseline)
    save(out / "security-evidence-binding.json", binding)
    reports = {}
    failure = None
    try:
        save(out / "resources-before.json", build.resources(35))
        for service, candidate in candidates.items():
            build.resources(35)
            reports[service] = assess(service, candidate, out)
        save(out / "resources-after.json", build.resources(35))
    except Exception as exc:
        failure = str(exc)
    finally:
        after = build.recovery.production_snapshot()
        save(out / "production-after.json", after)
        unchanged = after == baseline
        security.verify_source()
        build.fixture_clear()
        clean = not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
        passed = failure is None and unchanged and clean and set(reports) == set(candidates)
        outcome = {"passed": passed, "failure": failure, "reports": reports,
                   "productionUnchanged": unchanged, "assessmentContainersRemoved": clean,
                   "packagesInstalled": False, "imagesBuilt": False,
                   "additionalInference": False, "productionCutoverPerformed": False,
                   "riskDispositionApproved": False}
        save(out / "outcome.json", outcome)
        (out / "SHA256SUMS").write_text("".join(
            hashlib.sha256(path.read_bytes()).hexdigest() + "  " + path.name + "\n"
            for path in sorted(out.iterdir()) if path.is_file() and path.name != "SHA256SUMS"))
        print(json.dumps(outcome, indent=2), flush=True)
        print("Evidence directory:", out, flush=True)
        require(passed, "APT assessment incomplete; retain evidence")

if __name__ == "__main__":
    main()
