#!/usr/bin/env python3
"""Measure and render the accepted section, isolated from production assets."""
import fcntl
import importlib.util
import json
import os
import re
import subprocess
import sys
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "local_resume", ROOT / "scripts/fp059-micro-local-resume.py")
local = importlib.util.module_from_spec(spec)
spec.loader.exec_module(local)
run, require, release = local.run, local.require, local.release
SOURCE = "c3431b9ca6530f21d356d81e246e6419fcaff0e2"
HOSTED = ROOT / "tmp/fp059-micro-hosted-section-20261207"
RUN_ID = "fp059-micro-av-20261207"
OUT = ROOT / "data/cli" / RUN_ID
FLAG = "--render-private-qualification"
JOURNALS = (
    ("", 11, 23_224_320, 602_820),
    ("resume-", 2, 4_423_680, 131_520),
    ("edit-resume-", 3, 6_635_520, 166_980),
    ("visual-resume-", 16, 35_389_440, 792_240),
    ("final-resume-", 2, 4_423_680, 73_920),
)


def read(path):
    require(path.is_file() and not path.is_symlink()
            and path.stat().st_size <= 2 * 1024 * 1024,
            "Missing or invalid JSON evidence: " + path.name)
    return json.loads(path.read_text())


def save(path, value):
    with path.open("x") as handle:
        json.dump(value, handle, indent=2, ensure_ascii=False)
        handle.write("\n")
        handle.flush()
        os.fsync(handle.fileno())


def checked_source():
    require(run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain")
            and run("git", "rev-parse", "HEAD") == run("git", "rev-parse", "origin/main"),
            "Expected clean synchronized main")
    run("git", "merge-base", "--is-ancestor", SOURCE, "HEAD")
    require(not run("git", "diff", "--name-only", SOURCE, "HEAD", "--",
                    "apps", "packages", "examples", "package.json", "pnpm-lock.yaml",
                    "pnpm-workspace.yaml", ".npmrc", "Dockerfile", ".dockerignore",
                    "compose.yaml", "tsconfig.json", "tsconfig.e2e.json",
                    "vitest.config.ts", "eslint.config.mjs"),
            "Qualified runtime source changed")


def verify_hosted():
    require(HOSTED.is_dir() and HOSTED.resolve() == HOSTED
            and not HOSTED.stat().st_mode & 0o077, "Unsafe hosted evidence directory")
    files = {path.name: local.digest(path) for path in HOSTED.iterdir()}
    require(set(files) == {
        prefix + name for prefix, *_ in JOURNALS
        for name in ("binding.json", "report.json", "usage.jsonl")
    } | {"final-resume-result.json"} |
        {f"checkpoint-{index:03d}.json" for index in range(1, 25)},
        "Unexpected hosted evidence inventory")
    reserved_total = estimated_total = requests_total = 0
    for prefix, count, reserved, estimated in JOURNALS:
        report = read(HOSTED / (prefix + "report.json"))
        journal = HOSTED / (prefix + "usage.jsonl")
        events = [json.loads(line) for line in journal.read_text().splitlines()]
        require(len(events) == count * 2, "Journal count differs")
        r_total = e_total = 0
        for index in range(count):
            r, s = events[2 * index:2 * index + 2]
            require(r["event"] == "reserved" and s["event"] == "settled"
                    and r["request"] == s["request"] == index + 1
                    and r["inputTokenAllowance"] >= 32768
                    and 0 < r["outputTokenAllowance"] <= 16384
                    and 0 <= s["promptTokens"] <= r["inputTokenAllowance"]
                    and 0 <= s["outputTokens"] <= r["outputTokenAllowance"]
                    and 0 <= s.get("reasoningTokens", 0) <= s["outputTokens"]
                    and r["reservedNanoUsd"] ==
                        60 * r["inputTokenAllowance"] + 480 * r["outputTokenAllowance"]
                    and s["estimatedNanoUsd"] ==
                        60 * s["promptTokens"] + 480 * s["outputTokens"],
                    "Unreconciled journal")
            r_total += r["reservedNanoUsd"]
            e_total += s["estimatedNanoUsd"]
        require(r_total == reserved and e_total == estimated
                and report["reservedRequests"] == report["settledRequests"] == count
                and report["unknownRequests"] == report["unresolvedRequests"] == 0
                and report["usage"]["reservedNanoUsd"] == reserved
                and report["usage"]["estimatedReportedUsageNanoUsd"] == estimated
                and report["usage"]["budgetNanoUsd"] == 120_000_000 - reserved_total,
                "Journal/report mismatch")
        reserved_total += reserved
        estimated_total += estimated
        requests_total += count
    require((reserved_total, estimated_total, requests_total) ==
            (74_096_640, 1_767_480, 34), "Cumulative accounting differs")
    result = read(HOSTED / "final-resume-result.json")
    latest = read(HOSTED / "checkpoint-024.json")
    report = read(HOSTED / "final-resume-report.json")
    require(report["passed"] is True and not report["editorialApproval"]
            and not report["persistedToProduction"]
            and report["cumulativeReservedNanoUsd"] == reserved_total
            and report["cumulativeEstimatedNanoUsd"] == estimated_total
            and result["checkpoint"] == latest
            and result["section"] == 3 and not result["editorialApproval"]
            and not result["persisted"]
            and result["policy"] == latest["policy"] == "documentary-micro-v2",
            "Completed result differs")
    require(len(latest["plan"]) == len(latest["scenes"]) ==
            len(result["script"]["segments"]) == len(result["storyboard"]["scenes"]) == 8,
            "Incomplete section")
    brief = latest["input"]["brief"]
    storyboard = result["storyboard"]
    require(brief["targetDurationSec"] == 112
            and storyboard["format"] == brief["format"]
            and storyboard["themeId"] == brief["themeId"],
            "Section brief or storyboard differs")
    for index, (saved, segment, scene) in enumerate(zip(
            latest["scenes"], result["script"]["segments"], storyboard["scenes"]), 1):
        require(saved.get("visual") and
                saved["narration"]["data"]["narration"] == segment["narration"] == scene["narration"]
                and segment["id"] == scene["id"] == f"scene-{index}",
                "Frozen scene differs")
    require(abs(sum(s["estimatedDurationSec"] for s in storyboard["scenes"]) - 112) < 0.001,
            "Planned duration differs")
    return files, result


def cli(env, logname, *args):
    print("=== " + logname + " ===", flush=True)
    with (OUT / (logname + ".log")).open("x") as log:
        proc = subprocess.Popen(
            ["pnpm", *args], cwd=ROOT, env=env, stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
        try:
            for line in proc.stdout:
                log.write(line)
                log.flush()
                print(line, end="", flush=True)
            require(proc.wait() == 0, "CLI failed: " + logname)
        finally:
            if proc.poll() is None:
                proc.terminate()
                proc.wait()


def main():
    require(sys.argv[1:] == [FLAG],
            "Explicit private qualification render flag required")
    checked_source()
    require(not OUT.exists() and not OUT.is_symlink(),
            "Qualification directory already exists; inspect retained progress")
    local.manifest()
    prefix, result = verify_hosted()
    before = local.identities()
    db = before["db"][0]
    release.r.idle(db, "framepilot")
    release.old.pre.check_reservations(db, "framepilot")
    release.live.post.binding.build.recovery.listener_clear()
    require(run("ollama", "ps").splitlines()[1:] == [], "Ollama model already loaded")
    sample = local.resource_sample()
    print("Resource sample:", sample, flush=True)
    require(local.sufficient(sample), "Local inference resource limits exceeded")
    # Use installed native models only. Missing native setup is a preflight
    # blocker, not permission to download or mutate the deployed worker.
    run("shasum", "-a", "256", "-c", "docs/model-checksums.sha256")
    require((ROOT / "models/kokoro/.venv/bin/python").is_file(),
            "Native Kokoro environment missing")
    run(str(ROOT / "models/kokoro/.venv/bin/python"), "-c", "import kokoro_onnx")
    theme = read(ROOT / "examples/theme.json")
    brief = result["checkpoint"]["input"]["brief"]
    require(theme["id"] == brief["themeId"], "Fixture theme differs")
    OUT.mkdir(parents=True, mode=0o700)
    save(OUT / "brief.json", brief)
    save(OUT / "theme.json", theme)
    save(OUT / "storyboard.json", result["storyboard"])
    save(OUT / "script.json", result["script"])
    save(OUT / "qualification-binding.json", {
        "sourceCommit": run("git", "rev-parse", "HEAD"),
        "hostedEvidenceSha256": prefix,
        "purpose": "private audiovisual qualification; not editorial approval",
        "voice": "af_sarah", "speed": 1, "pauseMs": 250,
        "plannedDurationSec": 112, "newHostedRequests": 0,
    })
    env = dict(os.environ)
    env.update(FRAMEPILOT_DATA_DIR=str(OUT / "isolated-assets"),
               FRAMEPILOT_RENDER_CONCURRENCY="1",
               NO_COLOR="1", FORCE_COLOR="0")
    manifest = None
    measured = None
    rendered = False
    try:
        for scene in result["storyboard"]["scenes"]:
            scene_id = scene["id"]
            cli(env, "speech-" + scene_id, "--filter", "@framepilot/media",
                "speech:scene", RUN_ID, scene_id, "af_sarah", "1")
            cli(env, "captions-" + scene_id, "--filter", "@framepilot/media",
                "captions:scene", "generate", RUN_ID, scene_id)
        cli(env, "compile-timeline", "--filter", "@framepilot/cli",
            "timeline:audio", RUN_ID, "250")
        manifests = list((OUT / "audio-manifests").glob("*.json"))
        require(len(manifests) == 1, "Expected one measured manifest")
        manifest = manifests[0]
        require(re.fullmatch(r"[a-f0-9]{64}", manifest.stem)
                and local.digest(manifest) == manifest.stem, "Manifest hash differs")
        value = read(manifest)
        measured = value["durationInFrames"] / value["format"]["fps"]
        require(len(value["scenes"]) == 8, "Measured manifest scene count differs")
        print("Measured section duration:", measured, "seconds", flush=True)
        print("Relative duration error:", (measured / 112 - 1) * 100, "%", flush=True)
        require(local.sufficient(local.resource_sample()),
                "Resource gate failed before rendering; measured timeline retained")
        # CLI approval is for rendering this exact private test snapshot,
        # not publishing or approving its editorial content.
        cli(env, "render", "--filter", "@framepilot/cli", "render:audio",
            RUN_ID, manifest.stem, "--burned-in", "--approve")
        export = OUT / "narrated-exports" / (manifest.stem + "-burned-in")
        require((export / "video.mp4").is_file()
                and (export / "verification.json").is_file(), "Missing verified export")
        rendered = True
        print("Private video:", export / "video.mp4", flush=True)
        print("Actual playback review still required.", flush=True)
    finally:
        require({path.name: local.digest(path) for path in HOSTED.iterdir()} == prefix,
                "Hosted evidence changed")
        require(local.identities() == before, "Production service identities changed")
        release.r.idle(db, "framepilot")
        release.old.pre.check_reservations(db, "framepilot")
        local.manifest()
        checked_source()
        save(OUT / "qualification-report.json", {
            "rendered": rendered,
            "plannedDurationSec": 112,
            "measuredDurationSec": measured,
            "durationErrorPercent": None if measured is None else (measured / 112 - 1) * 100,
            "withinTenPercent": measured is not None and abs(measured / 112 - 1) <= 0.1,
            "manifest": None if manifest is None else str(manifest),
            "productionChanged": False,
            "hostedEvidenceChanged": False,
            "newHostedRequests": 0,
            "editorialApproval": False,
            "manualPlaybackVerified": False,
        })
        print("Evidence directory:", OUT, flush=True)


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
