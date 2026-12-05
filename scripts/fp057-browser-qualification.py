#!/usr/bin/env python3
"""Offline Chromium inspection of detached FP-057 animation frames."""
import importlib.util
import json
import os
import signal
import subprocess
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "binding", ROOT / "scripts/fp038-brand-binding.py")
binding = importlib.util.module_from_spec(spec)
spec.loader.exec_module(binding)
run, require, save = binding.run, binding.require, binding.save
BASELINE = ROOT / "tmp/fp057-slice4a-5a3n8ek5"
BASELINE_HASH = "1206d337a2d08258ead8c16ba611ca23f2428a1f19c347e5d48c2a2fc12768c5"
BASELINE_HEAD = "911c72f7b4c1576ac5d1e61449b3446f37fffb42"


def main():
    require(run("uname", "-m") == "arm64"
            and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected environment")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected clean main")
    binding.build.fixture_clear()
    binding.build.resources(20)
    before = binding.fingerprint()
    require(binding.r.digest(BASELINE / "SHA256SUMS") == BASELINE_HASH,
            "Browser baseline manifest changed")
    subprocess.run(["shasum", "-a", "256", "-c", "SHA256SUMS"],
                   cwd=BASELINE, check=True, stdin=subprocess.DEVNULL)
    baseline = json.loads((BASELINE / "outcome.json").read_text())
    require(baseline["commit"] == BASELINE_HEAD and baseline["passed"] is True
            and len(baseline["checks"]) == 5 and all(baseline["checks"].values()),
            "Invalid browser baseline")
    require(before == json.loads((BASELINE / "production-after.json").read_text()),
            "Production baseline changed")
    prior = json.loads((BASELINE / "browser-report.json").read_text())
    out = Path(tempfile.mkdtemp(prefix="fp057-slice4b-", dir=ROOT / "tmp"))
    save(out / "production-before.json", before)
    print("Evidence directory:", out, flush=True)
    env = dict(os.environ, FP057_CAPTURE_DIR=str(out))
    checks = {}
    failure = None

    def execute(label, args, timeout):
        print("===", label, "===", flush=True)
        with (out / (label + ".log")).open("wb") as stream:
            child = subprocess.Popen(args, cwd=ROOT, env=env,
                                     stdin=subprocess.DEVNULL, stdout=stream,
                                     stderr=subprocess.STDOUT, start_new_session=True)
            try:
                code = child.wait(timeout=timeout)
            except BaseException:
                try:
                    os.killpg(child.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                child.wait(timeout=30)
                raise
            finally:
                stream.flush()
                print((out / (label + ".log")).read_text(errors="replace")[-8000:],
                      flush=True)
        require(code == 0, label + " failed")
        checks[label] = True

    try:
        execute("fixture-generation", ["pnpm", "exec", "vitest", "run",
                "packages/video/src/object-animation-capture.test.ts"], 120)
        execute("chromium", ["node", "scripts/fp057-animation-browser.mjs"], 600)
        report = json.loads((out / "browser-report.json").read_text())
        require(report["passed"] is True and report["frames"] == 32
                and report["repeatCaptures"] == 4 and report["cases"] == 4
                and report["blockedRequests"] == 0 and not report["errors"]
                and len(list(out.glob("*.png"))) == 32,
                "Incomplete browser evidence")
        checks["captureInventory"] = True
        old = {(r["name"], r["frame"]): r for r in prior["results"]}
        comparisons = []
        for record in report["results"]:
            previous = old.pop((record["name"], record["frame"]))
            for key in ("nodes", "groups", "edges", "labels", "packets",
                        "mutedEdges", "svgWidth", "svgHeight"):
                require(record[key] == previous[key], "Unexpected change: " + key)
            ratio = record["minimumFontPx"] / previous["minimumFontPx"]
            portrait = record["name"].endswith("-portrait")
            if not portrait:
                require(record == previous, "Landscape geometry changed")
            else:
                require(ratio >= 0.999, "Portrait minimum font regressed")
            if record["name"] == "distributed-portrait":
                require(ratio >= 1.1, "Distributed portrait font improvement below 10%")
            for actual, expected in zip(record["packetPositions"],
                                        previous["packetPositions"], strict=True):
                for key in ("id", "edge"):
                    require(actual[key] == expected[key], "Packet identity changed")
                require(actual["diameterPx"] >= expected["diameterPx"] - 0.02,
                        "Packet diameter regressed")
            comparisons.append({"name": record["name"], "frame": record["frame"],
                                "beforeFontPx": previous["minimumFontPx"],
                                "afterFontPx": record["minimumFontPx"],
                                "fontRatio": ratio})
        require(not old and len(comparisons) == 32, "Incomplete comparison")
        save(out / "layout-comparison.json", comparisons)
        print(json.dumps(comparisons, indent=2), flush=True)
        checks["layoutRefinement"] = True
    except BaseException as error:
        failure = type(error).__name__ + ": " + str(error)
        print("Qualification interrupted:", failure, flush=True)
    finally:
        try:
            after = binding.fingerprint()
            save(out / "production-after.json", after)
            require(after == before, "Production fingerprint changed")
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == head, "Source changed")
            checks["productionAndSourceUnchanged"] = True
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        passed = failure is None and len(checks) == 5 and all(checks.values())
        outcome = {"task": "FP-057", "slice": "4b", "commit": head,
                   "passed": passed, "failure": failure, "checks": checks,
                   "browserStaticFrames": True, "baselineManifestSha256": BASELINE_HASH,
                   "livePlayerSeekCertified": False,
                   "nativeVideoCertified": False, "visualReviewCompleted": False,
                   "additionalInference": False, "productionDeploymentPerformed": False}
        save(out / "outcome.json", outcome)
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.rglob("*")):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(binding.r.digest(path) + "  " + str(path.relative_to(out)) + "\n")
        print(json.dumps(outcome, indent=2), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", binding.r.digest(out / "SHA256SUMS"), flush=True)
        if not passed:
            raise SystemExit(1)
        print("FP-057 SLICE 4b BROWSER QUALIFICATION PASSED; VISUAL REVIEW PENDING")
        subprocess.run(["open", str(out)], check=True)


if __name__ == "__main__":
    main()
