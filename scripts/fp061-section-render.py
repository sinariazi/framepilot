#!/usr/bin/env python3
"""Detached technical export of the verified FP-061 hosted section."""
import importlib.util
import json
import os
import subprocess
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
PRIOR = ROOT / "tmp/fp061-benchmark-sSSg9M"
PRIOR_HASH = "ee00f14b05e225d432f96ea5aba4f9f5513e8b7484930ed37ca550fe50dfcbf8"
spec = importlib.util.spec_from_file_location("live", ROOT / "scripts/fp058-live-qualification.py")
live = importlib.util.module_from_spec(spec)
spec.loader.exec_module(live)


def main():
    run, require, digest, read, save, logged = (
        live.run, live.require, live.digest, live.read, live.save, live.logged
    )
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected clean synchronized main")
    require(run("uname", "-m") == "arm64"
            and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected local environment")
    require(digest(PRIOR / "SHA256SUMS") == PRIOR_HASH, "Hosted evidence changed")
    subprocess.run(["shasum", "-a", "256", "-c", "SHA256SUMS"], cwd=PRIOR,
                   stdin=subprocess.DEVNULL, check=True)
    require(read(PRIOR / "report.json")["passed"] is True, "Source not accepted")
    live.binding.build.fixture_clear()
    live.binding.build.resources(20)
    before = live.binding.fingerprint()
    out = Path(tempfile.mkdtemp(prefix="fp061-render-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    checks = {"priorEvidence": True}
    failure = None
    metrics = {}
    try:
        env = dict(os.environ, FP061_RENDER_OUTPUT=str(out))
        env.pop("AI_GATEWAY_API_KEY", None)
        env.pop("FP061_AUTHORIZE_HOSTED", None)
        logged(["pnpm", "--filter", "@framepilot/cli", "exec", "tsx",
                "src/hosted-section-render-smoke.ts"], out / "media.log", 1800, env)
        metrics = read(out / "media-report.json")
        require(metrics["scenes"] == 8 and metrics["captions"] >= 8
                and metrics["newLanguageModelRequests"] == 0,
                "Unexpected media report")
        props = out / "render-props.json"
        manifest = read(props)["manifest"]
        original = read(PRIOR / "result.json")["storyboard"]
        require([entry["scene"] for entry in manifest["scenes"]] == original["scenes"],
                "Storyboard content changed")
        checks["localMediaPreparation"] = True
        props_hash = digest(props)
        video = out / "video.mp4"
        logged(["pnpm", "--filter", "@framepilot/video", "exec", "remotion", "render",
                "src/entry.ts", "FramePilot", str(video), "--props=" + str(props),
                "--public-dir=" + str(out / "public"), "--codec=h264", "--audio-codec=aac",
                "--pixel-format=yuv420p", "--concurrency=1", "--disallow-parallel-encoding"],
               out / "render.log", 1800, env)
        require(digest(props) == props_hash, "Render props changed")
        logged(["ffprobe", "-v", "error", "-show_entries",
                "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames,duration,start_time,sample_rate,channels:format=duration",
                "-of", "json", str(video)], out / "ffprobe.json", 30, env)
        probe = read(out / "ffprobe.json")
        streams = probe["streams"]
        visual = next(s for s in streams if s["codec_type"] == "video")
        audio = next(s for s in streams if s["codec_type"] == "audio")
        fps, frames = manifest["format"]["fps"], manifest["durationInFrames"]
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
        checks["nativeRender"] = True
        logged(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", str(video),
                "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-"],
               out / "decode.log", 180, env)
        checks["fullDecode"] = True
        logged(["ffmpeg", "-nostdin", "-v", "info", "-xerror", "-i", str(video),
                "-map", "0:a:0", "-af", "volumedetect", "-f", "null", "-"],
               out / "audio-check.log", 180, env)
        import re
        peak = re.search(r"max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB",
                         (out / "audio-check.log").read_text())
        require(peak is not None and float(peak[1]) > -60, "Silent export audio")
        metrics["decodedPeakDbfs"] = float(peak[1])
        metrics["videoSha256"] = digest(video)
        checks["nonSilentAudio"] = True
    except BaseException as error:
        failure = type(error).__name__ + ": " + str(error)
        print("Qualification interrupted:", failure, flush=True)
    finally:
        try:
            after = live.binding.fingerprint()
            save(out / "production-after.json", after)
            require(after == before, "Production fingerprint changed")
            checks["productionUnchanged"] = True
            require(digest(PRIOR / "SHA256SUMS") == PRIOR_HASH, "Prior manifest changed")
            subprocess.run(["shasum", "-a", "256", "-c", "SHA256SUMS"], cwd=PRIOR,
                           stdin=subprocess.DEVNULL, check=True)
            run("git", "fetch", "origin", "main")
            require(run("git", "rev-parse", "HEAD") == head
                    and run("git", "rev-parse", "origin/main") == head
                    and not run("git", "status", "--porcelain"), "Source changed")
            checks["sourceUnchanged"] = True
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        passed = failure is None and len(checks) == 7 and all(checks.values())
        summary = {"task": "FP-061", "commit": head, "passed": passed,
                   "failure": failure, "checks": checks, "metrics": metrics,
                   "newLanguageModelRequests": 0, "editorialApproval": False,
                   "manualAvReview": False, "productionDeploymentPerformed": False}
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
        print("FP-061 LOCAL NARRATED SECTION EXPORT PASSED", flush=True)


if __name__ == "__main__":
    main()
