#!/usr/bin/env python3
"""Verify approved legacy visual references after semantic scene integration."""
import hashlib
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
MEDIA = ROOT / "tmp/fp056-slice5b-8pgp1qi9"
MEDIA_HASH = "b9a3c5f52ca3d1dddcd85b6778cbe0dcae8f3849d9ed665d790d9a04c1d7a3a9"
MEDIA_HEAD = "0a986e745f7d3c5de0539b88591fa26b0496d9d3"
REFERENCE = ROOT / "examples/visual-regression/darwin-arm64"
WORK = ROOT / "tmp/fp037/legacy-visual"


def main():
    require(run("uname", "-m") == "arm64"
            and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected environment")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected clean main")
    require(set(run("git", "diff", "--name-only", MEDIA_HEAD, head).splitlines())
            == {"docs/diagram-objects.md", "todo.md",
                "scripts/fp056-legacy-qualification.py"},
            "Unexpected change since media qualification")
    require(not run("git", "diff", "--name-only", "8f2165152f9e36f0beb543bd4f26048bc48acba1",
                    head, "--", "examples/visual-regression",
                    "packages/video/scripts/visual-regression.mjs",
                    "packages/video/scripts/visual-metrics.mjs"),
            "Approved visual reference or comparator changed")
    require(binding.r.digest(MEDIA / "SHA256SUMS") == MEDIA_HASH,
            "Media evidence manifest changed")
    subprocess.run(["shasum", "-a", "256", "-c", "SHA256SUMS"],
                   cwd=MEDIA, check=True, stdin=subprocess.DEVNULL)
    media = json.loads((MEDIA / "outcome.json").read_text())
    require(media["commit"] == MEDIA_HEAD and media["passed"] is True
            and len(media["checks"]) == 7 and all(media["checks"].values())
            and len(media["videos"]) == 2 and len(media["captures"]) == 10,
            "Incomplete media qualification")
    binding.build.fixture_clear()
    binding.build.resources(20)
    before = binding.fingerprint()
    require(before == json.loads((MEDIA / "production-after.json").read_text()),
            "Production baseline changed")
    out = Path(tempfile.mkdtemp(prefix="fp056-legacy-", dir=ROOT / "tmp"))
    save(out / "production-before.json", before)
    print("Evidence directory:", out, flush=True)
    reference = json.loads((REFERENCE / "reference.json").read_text())
    checks, diagram_results = {}, []
    failure = None
    prior_runs = set(WORK.glob("run-*"))
    try:
        # The existing comparator validates fixture and reference hashes, uses
        # approved global/local thresholds, and cannot record in isolated mode.
        with (out / "legacy-visual.log").open("wb") as stream:
            child = subprocess.Popen(
                ["pnpm", "--filter", "@framepilot/video", "visual:verify"],
                cwd=ROOT, stdin=subprocess.DEVNULL, stdout=stream,
                stderr=subprocess.STDOUT, start_new_session=True,
                env=dict(os.environ, FP037_ISOLATED_VISUAL="1",
                         NEXT_TELEMETRY_DISABLED="1"))
            try:
                code = child.wait(timeout=2400)
            except BaseException:
                try:
                    os.killpg(child.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                child.wait(timeout=30)
                raise
            finally:
                stream.flush()
                print((out / "legacy-visual.log").read_text(errors="replace")[-14000:],
                      flush=True)
        created = set(WORK.glob("run-*")) - prior_runs
        require(len(created) == 1, "Expected exactly one new visual run")
        directory = created.pop()
        require(directory.is_dir() and not directory.is_symlink(),
                "Unsafe visual run directory")
        comparison = json.loads((directory / "comparison.json").read_text())
        save(out / "comparison.json", comparison)
        require(code == 0 and comparison["status"] == "verified"
                and comparison["passed"] == comparison["total"] == 18
                and all(item["pass"] is True for item in comparison["results"]),
                "Legacy visual comparator failed")
        checks["approvedVisualRegression"] = True

        # Exact decoded RGB comparison is separate from tolerance-based parity.
        for orientation in ("landscape", "portrait"):
            name = orientation + "-diagram-end.png"
            case = next(item for item in reference["cases"] if item["name"] == name)
            expected_size = case["width"] * case["height"] * 3

            def rgb_hash(path):
                require(path.is_file() and not path.is_symlink(), "Unsafe PNG")
                result = subprocess.run(
                    ["ffmpeg", "-v", "error", "-i", str(path),
                     "-frames:v", "1", "-threads", "1", "-f", "rawvideo",
                     "-pix_fmt", "rgb24", "pipe:1"],
                    cwd=ROOT, stdin=subprocess.DEVNULL, capture_output=True,
                    check=True, timeout=60)
                require(len(result.stdout) == expected_size, "Unexpected RGB size")
                return hashlib.sha256(result.stdout).hexdigest()

            expected = rgb_hash(REFERENCE / name)
            actual = rgb_hash(directory / name)
            diagram_results.append({"name": name, "referenceRgbSha256": expected,
                                    "actualRgbSha256": actual,
                                    "exactDecodedRgbParity": expected == actual})
        save(out / "diagram-rgb-parity.json", diagram_results)
        print(json.dumps(diagram_results, indent=2), flush=True)
        checks["diagramExactRgbParity"] = all(
            item["exactDecodedRgbParity"] for item in diagram_results)
        require(checks["diagramExactRgbParity"],
                "Legacy diagram RGB differs; tolerance comparison retained")
    except BaseException as error:
        failure = type(error).__name__ + ": " + str(error)
        print("Qualification interrupted:", failure, flush=True)
    finally:
        try:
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
        passed = failure is None and len(checks) == 3 and all(checks.values())
        outcome = {"task": "FP-056", "slice": "5c", "commit": head,
                   "passed": passed, "failure": failure, "checks": checks,
                   "mediaEvidence": str(MEDIA), "mediaManifestSha256": MEDIA_HASH,
                   "diagramResults": diagram_results,
                   "exactParityScope": "two final legacy diagram stills",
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
        print("FP-056 SLICE 5c LEGACY QUALIFICATION PASSED", flush=True)


if __name__ == "__main__":
    main()
