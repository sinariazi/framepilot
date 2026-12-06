#!/usr/bin/env python3
"""Isolated FP-058 speech, captions, Qwen and narrated native export qualification."""
import hashlib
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
BASE = "0d4118ebab17dde7e651f7dc2840634b52f0fd6f"
PRIOR = ROOT / "tmp/fp057-native-0intwzgv"
PRIOR_HASH = "3008a69d64ae7d498803d22ba1258ea05c4ab6fc4d6db71a39a5e08fe1278dbd"
spec = importlib.util.spec_from_file_location("binding", ROOT / "scripts/fp038-brand-binding.py")
binding = importlib.util.module_from_spec(spec)
spec.loader.exec_module(binding)


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def save(path, value):
    with path.open("x", encoding="utf-8") as stream:
        json.dump(value, stream, indent=2)
        stream.write("\n")


def run(*args):
    return subprocess.check_output(args, cwd=ROOT, stdin=subprocess.DEVNULL,
                                   text=True, timeout=60).strip()


def logged(args, path, timeout, env=None):
    print("Running:", " ".join(map(str, args)), flush=True)
    with path.open("xb") as stream:
        child = subprocess.Popen(args, cwd=ROOT, stdin=subprocess.DEVNULL,
                                 stdout=stream, stderr=subprocess.STDOUT,
                                 env=env, start_new_session=True)
        try:
            code = child.wait(timeout=timeout)
        except BaseException:
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            child.wait(timeout=30)
            raise
    if code:
        print(path.read_text(errors="replace")[-12000:], flush=True)
        raise RuntimeError(f"Command failed ({code}): {path}")


def main():
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected clean synchronized main")
    run("git", "merge-base", "--is-ancestor", BASE, head)
    require(run("uname", "-m") == "arm64"
            and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected local environment")
    require(digest(PRIOR / "SHA256SUMS") == PRIOR_HASH, "Prior evidence changed")
    subprocess.run(["shasum", "-a", "256", "-c", "SHA256SUMS"], cwd=PRIOR,
                   stdin=subprocess.DEVNULL, check=True)
    require(read(PRIOR / "outcome.json")["technicalNativeExportPassed"] is True,
            "FP-057 native qualification not accepted")
    binding.build.fixture_clear()
    binding.build.resources(20)
    before = binding.fingerprint()
    require(before == read(PRIOR / "production-after.json"), "Production baseline changed")
    out = Path(tempfile.mkdtemp(prefix="fp058-live-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    checks = {"priorEvidence": True}
    results = {}
    failure = None
    try:
        log = out / "actual-local-media-ai.log"
        logged(["pnpm", "--filter", "@framepilot/cli", "exec", "tsx",
                "src/narration-choreography-smoke.ts"], log, 1200,
               dict(os.environ, FP058_OUTPUT=str(out)))
        print(log.read_text(errors="replace")[-12000:], flush=True)
        report = read(out / "ai-report.json")
        require(report["actualProvider"] is True and report["syntheticFallback"] is False
                and report["installed"]["name"] == "qwen3:4b"
                and {r["name"] for r in report["outcomes"]} == {"agent", "distributed"}
                and all(r["passed"] is True for r in report["outcomes"]),
                "Actual AI or speech qualification failed")
        checks["actualSpeechCaptionChoreography"] = True
        for name in ("agent", "distributed"):
            directory = out / name
            manifest = read(directory / "render-props.json")["manifest"]
            proposal = read(directory / "proposal.json")
            source = read(directory / "source-manifest.json")
            entry = manifest["scenes"][0]
            original = source["scenes"][0]
            require(entry["scene"]["objectAnimation"] == proposal["objectAnimation"]
                    and {k: v for k, v in entry["scene"].items() if k != "objectAnimation"}
                    == original["scene"], "Unexpected scene mutation")
            require(proposal["source"]["captions"] == original["captions"]
                    and proposal["source"]["audioSha256"] == source["assets"][0]["sha256"]
                    and proposal["source"]["audioDurationMs"] == original["audioDurationMs"]
                    and proposal["timingPrecision"] == "caption-segment", "Source mismatch")
            fps = manifest["format"]["fps"]
            frames = manifest["durationInFrames"]
            events = proposal["objectAnimation"]["plan"]["events"]
            cue_index = {c["id"]: c for c in original["captions"]}
            require(len(events) == len(proposal["cues"]), "Cue count mismatch")
            for event, cue in zip(events, proposal["cues"]):
                start = (cue_index[cue["startCaptionId"]]["startMs"] * fps + 999) // 1000
                end = (cue_index[cue["endCaptionId"]]["endMs"] * fps + 999) // 1000
                require(start <= event["startFrame"] < event["endFrame"] <= end,
                        "Event escaped caption window")
            props = directory / "render-props.json"
            props_sha = digest(props)
            video = directory / "video.mp4"
            logged(["pnpm", "--filter", "@framepilot/video", "exec", "remotion", "render",
                    "src/entry.ts", "FramePilot", str(video), "--props=" + str(props),
                    "--public-dir=" + str(directory / "public"), "--codec=h264",
                    "--audio-codec=aac", "--pixel-format=yuv420p", "--concurrency=1",
                    "--disallow-parallel-encoding"], directory / "render.log", 900)
            require(digest(props) == props_sha, "Render props changed")
            logged(["ffprobe", "-v", "error", "-show_entries",
                    "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames,duration,start_time,sample_rate,channels:format=duration",
                    "-of", "json", str(video)], directory / "ffprobe.json", 30)
            probe = read(directory / "ffprobe.json")
            streams = probe["streams"]
            visual = next(s for s in streams if s["codec_type"] == "video")
            audio = next(s for s in streams if s["codec_type"] == "audio")
            require(len(streams) == 2 and visual["codec_name"] == "h264"
                    and audio["codec_name"] == "aac"
                    and visual["width"] == manifest["format"]["width"]
                    and visual["height"] == manifest["format"]["height"]
                    and visual["avg_frame_rate"] == f"{fps}/1"
                    and int(visual["nb_frames"]) == frames
                    and all(abs(float(s["start_time"])) <= 0.05 for s in streams)
                    and all(abs(float(v) - frames / fps) <= 0.12 for v in
                            [visual["duration"], audio["duration"], probe["format"]["duration"]]),
                    "Narrated export metadata mismatch")
            logged(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", str(video),
                    "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-"],
                   directory / "decode.log", 180)
            logged(["ffmpeg", "-nostdin", "-v", "info", "-xerror", "-i", str(video),
                    "-map", "0:a:0", "-af", "volumedetect", "-f", "null", "-"],
                   directory / "audio-check.log", 180)
            import re
            peak = re.search(r"max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB",
                             (directory / "audio-check.log").read_text())
            require(peak is not None and float(peak[1]) > -60, "Silent export audio")
            samples = []
            for index, event in enumerate(events, 1):
                frame = (event["startFrame"] + event["endFrame"] - 1) // 2
                png = directory / f"event-{index:02d}-frame-{frame:04d}.png"
                logged(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", str(video),
                        "-vf", f"select=eq(n\\,{frame})", "-frames:v", "1",
                        "-update", "1", "-n", str(png)],
                       directory / f"event-{index:02d}.log", 90)
                require(png.is_file() and png.stat().st_size > 0, "Missing event sample")
                samples.append({"event": event, "frame": frame, "file": png.name})
            results[name] = {"audioDurationMs": entry["audioDurationMs"], "frames": frames,
                             "fps": fps, "captionCount": len(entry["captions"]),
                             "eventSamples": samples, "videoSha256": digest(video),
                             "decodedPeakDbfs": float(peak[1]), "decodePassed": True}
            checks[name + "NarratedExport"] = True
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
            checks["productionUnchanged"] = True
            run("git", "fetch", "origin", "main")
            require(run("git", "rev-parse", "HEAD") == head
                    and run("git", "rev-parse", "origin/main") == head
                    and not run("git", "status", "--porcelain"), "Source changed")
            checks["sourceUnchanged"] = True
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        passed = failure is None and len(checks) == 7 and all(checks.values())
        summary = {"task": "FP-058", "commit": head, "passed": passed,
                   "failure": failure, "checks": checks, "results": results,
                   "timingPrecision": "caption-segment", "manualAvReview": False,
                   "productionWorkflowCertified": False, "productionDeploymentPerformed": False}
        save(out / "outcome.json", summary)
        with (out / "SHA256SUMS").open("x") as stream:
            for path in sorted(out.rglob("*")):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    stream.write(digest(path) + "  " + path.relative_to(out).as_posix() + "\n")
        print(json.dumps(summary, indent=2), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", digest(out / "SHA256SUMS"), flush=True)
        if not passed:
            raise SystemExit(1)
        print("FP-058 LIVE NARRATED EXPORT TECHNICAL QUALIFICATION PASSED", flush=True)


if __name__ == "__main__":
    main()
