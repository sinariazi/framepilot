#!/usr/bin/env python3
"""Actual local Qwen animation planning; no production writes or renders."""
import importlib.util
import json
import os
import signal
import subprocess
import tempfile
import time
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "binding", ROOT / "scripts/fp038-brand-binding.py")
binding = importlib.util.module_from_spec(spec)
spec.loader.exec_module(binding)
run, require, save = binding.run, binding.require, binding.save
PRIOR = ROOT / "tmp/fp057-slice5c-4ke3vui1"
PRIOR_HASH = "fc91dc8dfc32720ab719213b6e2e28a3fee1576c22f3995b916bbab235a30c4d"
PRIOR_HEAD = "a11de53aab9eb08c41056d4dc7e3c1bff3217b3e"


def main():
    require(run("uname", "-m") == "arm64"
            and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected environment")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected clean main")
    require(binding.r.digest(PRIOR / "SHA256SUMS") == PRIOR_HASH,
            "Previous evidence changed")
    subprocess.run(["shasum", "-a", "256", "-c", "SHA256SUMS"],
                   cwd=PRIOR, check=True, stdin=subprocess.DEVNULL)
    prior = json.loads((PRIOR / "outcome.json").read_text())
    require(prior["commit"] == PRIOR_HEAD and prior["passed"] is True
            and len(prior["checks"]) == 5 and all(prior["checks"].values()),
            "Previous qualification failed")
    binding.build.fixture_clear()
    binding.build.resources(20)
    before = binding.fingerprint()
    require(before == json.loads((PRIOR / "production-after.json").read_text()),
            "Production baseline changed")
    out = Path(tempfile.mkdtemp(prefix="fp057-slice6b-", dir=ROOT / "tmp"))
    save(out / "production-before.json", before)
    print("Evidence directory:", out, flush=True)
    checks = {"priorEvidence": True}
    failure = None
    try:
        log = out / "actual-local-ai.log"
        with log.open("wb") as stream:
            child = subprocess.Popen(
                ["pnpm", "--filter", "@framepilot/ai", "exec", "tsx",
                 "src/object-animation-smoke.ts"], cwd=ROOT,
                env=dict(os.environ, FP057_OUTPUT=str(out)),
                stdin=subprocess.DEVNULL, stdout=stream, stderr=subprocess.STDOUT,
                start_new_session=True)
            try:
                code = child.wait(timeout=900)
            except BaseException:
                try:
                    os.killpg(child.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                child.wait(timeout=30)
                raise
            finally:
                stream.flush()
                print(log.read_text(errors="replace")[-8000:], flush=True)
        require(code == 0, "Actual local AI qualification failed")
        report = json.loads((out / "ai-report.json").read_text())
        require(report["actualProvider"] is True
                and report["syntheticFallback"] is False
                and report["installed"]["name"] == "qwen3:4b"
                and report["installed"]["digest"]
                and len(report["outcomes"]) == 2
                and {item["name"] for item in report["outcomes"]}
                    == {"agent", "distributed"}
                and all(item["passed"] is True and item["attempts"] in (1, 2)
                        and item["orderedCoverage"] and item["relevantPackets"]
                        and 1 <= item["eventCount"] <= 12
                        for item in report["outcomes"]),
                "Incomplete inference evidence")
        checks["actualProvider"] = True
        checks["orderedPacketFlows"] = True
    except BaseException as error:
        failure = type(error).__name__ + ": " + str(error)
        print("Qualification interrupted:", failure, flush=True)
    finally:
        try:
            deadline = time.monotonic() + 60
            while len(run("ollama", "ps").splitlines()) > 1:
                require(time.monotonic() < deadline, "Model still loaded")
                time.sleep(2)
            checks["modelReleased"] = True
            after = binding.fingerprint()
            save(out / "production-after.json", after)
            require(after == before, "Production fingerprint changed")
            snap = after["production"]
            binding.old.wait_ready(snap["studio"][0], snap["worker"][0])
            binding.old.health()
            binding.build.fixture_clear()
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == head, "Source changed")
            checks["productionUnchanged"] = True
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        passed = failure is None and len(checks) == 5
        outcome = {"task": "FP-057", "slice": "6b", "commit": head,
                   "passed": passed, "failure": failure, "checks": checks,
                   "actualInferenceRequested": True,
                   "syntheticFallback": False, "nativeVideoCertified": False,
                   "productionDeploymentPerformed": False}
        save(out / "outcome.json", outcome)
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.iterdir()):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(binding.r.digest(path) + "  " + path.name + "\n")
        print(json.dumps(outcome, indent=2), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", binding.r.digest(out / "SHA256SUMS"), flush=True)
        if passed:
            print("FP-057 SLICE 6b QUALIFICATION PASSED", flush=True)
        else:
            raise SystemExit(1)


if __name__ == "__main__":
    main()
