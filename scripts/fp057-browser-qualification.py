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
BASELINE = ROOT / "tmp/fp057-slice4b-7ikx1nnq"
BASELINE_HASH = "5f2a750353176305c2329ef0f36687cd61f488a4d28072ff38b168068d06bdd0"
BASELINE_HEAD = "8c19dba40da498e6bbec50abde4ea400ba4587b8"


def shared_length(edges):
    tracks = {}
    total = 0.0
    for edge in edges:
        segments = []
        for a, b in zip(edge["points"], edge["points"][1:]):
            vertical = abs(a["x"] - b["x"]) < 1e-7
            require(vertical or abs(a["y"] - b["y"]) < 1e-7,
                    "Nonorthogonal route")
            key = ("x", round(a["x"], 7)) if vertical else ("y", round(a["y"], 7))
            axis = "y" if vertical else "x"
            low, high = sorted((a[axis], b[axis]))
            for start, end in tracks.get(key, []):
                total += max(0, min(high, end) - max(low, start))
            segments.append((key, low, high))
        for key, low, high in segments:
            tracks.setdefault(key, []).append((low, high))
    return total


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
    out = Path(tempfile.mkdtemp(prefix="fp057-slice4c-", dir=ROOT / "tmp"))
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
        for record in report["results"]:
            previous = old.pop((record["name"], record["frame"]))
            for key in ("nodes", "groups", "edges", "labels", "packets",
                        "mutedEdges", "svgWidth", "svgHeight", "minimumFontPx"):
                require(record[key] == previous[key], "Unexpected change: " + key)
            for actual, expected in zip(record["packetPositions"],
                                        previous["packetPositions"], strict=True):
                for key in ("id", "edge"):
                    require(actual[key] == expected[key], "Packet identity changed")
                require(abs(actual["diameterPx"] - expected["diameterPx"]) < 0.02,
                        "Packet size changed")
        require(not old, "Incomplete browser comparison")
        comparisons = []
        for name in ("agent-landscape", "agent-portrait",
                     "distributed-landscape", "distributed-portrait"):
            previous = json.loads((BASELINE / (name + ".json")).read_text())
            current = json.loads((out / (name + ".json")).read_text())
            require(current["format"] == previous["format"]
                    and current["groups"] == previous["groups"], "Fixture changed")
            for actual, expected in zip(current["records"], previous["records"],
                                        strict=True):
                require(actual["frame"] == expected["frame"]
                        and actual["nodes"] == expected["nodes"], "Node state changed")
                for edge, prior_edge in zip(actual["edges"], expected["edges"],
                                             strict=True):
                    for key in ("id", "progress", "opacity"):
                        require(edge[key] == prior_edge[key], "Edge state changed")
                    require(edge["points"][0] == prior_edge["points"][0]
                            and edge["points"][-1] == prior_edge["points"][-1],
                            "Moving port changed")
                    packet, prior_packet = edge["packet"], prior_edge["packet"]
                    require((packet is None) == (prior_packet is None),
                            "Packet state changed")
                    if packet:
                        require(packet["eventId"] == prior_packet["eventId"]
                                and packet["progress"] == prior_packet["progress"],
                                "Packet timing changed")
                if actual["frame"] == 105:
                    before_length = shared_length(expected["edges"])
                    after_length = shared_length(actual["edges"])
                    require(after_length <= before_length + 1e-5,
                            "Shared route length regressed: " + name)
                    comparisons.append({"name": name, "frame": 105,
                                        "beforeSharedUnits": before_length,
                                        "afterSharedUnits": after_length})
        require(len(comparisons) == 4 and any(
                row["afterSharedUnits"] < row["beforeSharedUnits"] - 1e-5
                for row in comparisons), "No measurable route improvement")
        save(out / "route-comparison.json", comparisons)
        print(json.dumps(comparisons, indent=2), flush=True)
        checks["routeRefinement"] = True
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
        outcome = {"task": "FP-057", "slice": "4c", "commit": head,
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
        print("FP-057 SLICE 4c BROWSER QUALIFICATION PASSED; VISUAL REVIEW PENDING")
        subprocess.run(["open", str(out)], check=True)


if __name__ == "__main__":
    main()
