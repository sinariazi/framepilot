#!/usr/bin/env python3
"""Private source qualification for branded MP4 and subtitle sidecars."""
import array
import copy
import importlib.util
import json
import math
import os
import shutil
import signal
import subprocess
import sys
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "binding", ROOT / "scripts/fp038-brand-binding.py")
binding = importlib.util.module_from_spec(spec)
spec.loader.exec_module(binding)
run, require, save = binding.run, binding.require, binding.save
PRIOR = ROOT / "tmp/fp038-slice3b-source-RdZ0kD1y"
STILLS = ROOT / "tmp/fp038-slice3b-stills-yhIofloa"
FAILED = ROOT / "tmp/fp038-slice3b-stills-gVtdOXKd"
STATIC = ROOT / "tmp/fp037/static-parity-maqmfj3v"
ASSET = "35643cd4-976b-4126-8815-06d37109f69d"
IMAGE_HASH = "0c975c2de037da52354694f0f59cc24d5fdd71892c2160b3a34a218bfa9c7fcf"
FPS = 30
FRAMES = 300
SECONDS = 10
EXPECTED_SRT = ("1\n00:00:02,500 --> 00:00:04,000\nBrand caption fixture.\n\n"
                "2\n00:00:05,500 --> 00:00:07,000\nImage & motion fixture.\n")
EXPECTED_VTT = ("WEBVTT\n\n00:00:02.500 --> 00:00:04.000\nBrand caption fixture.\n\n"
                "00:00:05.500 --> 00:00:07.000\nImage &amp; motion fixture.\n")


def verify_prior():
    for directory, count in ((PRIOR, 13), (STILLS, 32), (FAILED, 10), (STATIC, 37)):
        binding.build.verified_manifest(directory, count)
    accepted = binding.r.read(PRIOR / "outcome.json")
    require(accepted["passed"] is True and accepted["slice"] == "3b"
            and accepted["commit"] == "1c23c346f777e60547bd9fc32affe8fca28a513e"
            and accepted["renderedStillsVerified"] == 12
            and accepted["legacyVisualComparisonsPassed"] == 18
            and accepted["fadeStartDifferentRgbPixels"] == {"landscape": 0, "portrait": 0}
            and accepted["productionUnchanged"] is True, "Prior renderer gate incomplete")
    for directory, key, path_key in (
            (STILLS, "stillManifestSha256", "stillEvidence"),
            (FAILED, "failedStillManifestSha256", "failedStillEvidence")):
        require(binding.r.digest(directory / "SHA256SUMS") == accepted[key]
                and Path(accepted[path_key]).resolve() == directory.resolve(),
                "Prior evidence binding changed")
    require(binding.r.read(STILLS / "outcome.json")["passed"] is True
            and binding.r.read(FAILED / "outcome.json")["passed"] is False
            and binding.r.read(STATIC / "outcome.json")["passed"] is True,
            "Unexpected retained outcome")
    print("PASS: Accepted and original failed visual evidence verified.", flush=True)


def process(args, log, timeout):
    with log.open("wb") as stream:
        child = subprocess.Popen([str(arg) for arg in args], cwd=ROOT,
                                 stdin=subprocess.DEVNULL, stdout=stream,
                                 stderr=subprocess.STDOUT, start_new_session=True)
        try:
            require(child.wait(timeout=timeout) == 0, "Fixture command failed: " + log.name)
        except BaseException:
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            child.wait(timeout=10)
            raise


def probe(video, width, height):
    report = json.loads(run("ffprobe", "-v", "error", "-count_frames",
        "-show_entries", "stream=codec_type,codec_name,width,height,avg_frame_rate,"
        "nb_read_frames,duration,start_time,sample_rate,channels:format=duration",
        "-of", "json", video, timeout=90))
    streams = report["streams"]
    require(len(streams) == 2, "Expected exactly two streams")
    v = next(s for s in streams if s["codec_type"] == "video")
    a = next(s for s in streams if s["codec_type"] == "audio")
    require(v["codec_name"] == "h264" and a["codec_name"] == "aac"
            and (v["width"], v["height"]) == (width, height)
            and v["avg_frame_rate"] == "30/1" and int(v["nb_read_frames"]) == FRAMES
            and a["channels"] in (1, 2), "Video/audio stream mismatch")
    require(all(abs(float(item["duration"]) - SECONDS) <= 0.12
                for item in (v, a, report["format"]))
            and all(abs(float(item["start_time"])) <= 0.05 for item in (v, a)),
            "Stream duration or start mismatch")
    run("ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", video,
        "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-", timeout=90)
    return report


def audio_windows(video):
    raw = run("ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", video,
              "-map", "0:a:0", "-ac", "1", "-ar", "24000",
              "-f", "f32le", "pipe:1", binary=True, timeout=90)
    samples = array.array("f")
    samples.frombytes(raw)
    if sys.byteorder != "little":
        samples.byteswap()
    require(abs(len(samples) / 24000 - SECONDS) <= 0.12,
            "Decoded audio length mismatch")
    report = {}
    for name, start, end, audible in (
            ("intro", 0.25, 1.75, False),
            ("firstNarration", 2.25, 3.75, True),
            ("firstPause", 4.25, 4.75, False),
            ("secondNarration", 5.25, 6.75, True),
            ("secondPauseAndOutro", 7.25, 9.75, False)):
        segment = samples[round(start * 24000):round(end * 24000)]
        require(len(segment) > 0 and all(math.isfinite(x) for x in segment),
                "Missing or invalid decoded samples")
        rms = math.sqrt(sum(x * x for x in segment) / len(segment))
        peak = max(abs(x) for x in segment)
        require((0.025 <= rms <= 0.20 and peak < 0.5) if audible else peak <= 0.001,
                "Unexpected audio level in " + name)
        report[name] = {"startSec": start, "endSec": end, "rms": rms, "peak": peak}
    return report


def frame_rgb(video, frame, width, height):
    raw = run("ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", video,
              "-vf", "select=eq(n\\," + str(frame) + ")",
              "-frames:v", "1", "-threads", "1", "-f", "rawvideo",
              "-pix_fmt", "rgb24", "pipe:1", binary=True, timeout=90)
    require(len(raw) == width * height * 3, "Missing decoded video frame")
    return raw


def near_color(raw, color):
    rgb = bytes.fromhex(color[1:])
    # H.264 YUV420 compression is lossy; this is a palette-presence
    # check, not a relaxation of the exact PNG fade-start acceptance.
    return sum(all(abs(raw[i + j] - rgb[j]) <= 20 for j in range(3))
               for i in range(0, len(raw), 3))


def main():
    require(len(sys.argv) == 2, "Expected private output directory")
    out = Path(sys.argv[1]).resolve()
    require(out.parent == (ROOT / "tmp").resolve()
            and out.name.startswith("fp038-slice3c1-export-")
            and out.is_dir() and not any(out.iterdir()), "Invalid output directory")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected synchronized clean main")
    verify_prior()
    before = binding.fingerprint()
    save(out / "production-before.json", before)
    result = {}
    failure = None
    try:
        binding.build.fixture_clear()
        public = out / "public"
        (public / "narration").mkdir(parents=True)
        (public / "illustrations").mkdir()
        wav = public / "narration/brand-fixture.wav"
        shutil.copyfile(STILLS / "public/narration/brand-fixture.wav", wav)
        png = public / "illustrations" / (ASSET + ".png")
        shutil.copyfile(STATIC / "inputs/public/illustrations" / (ASSET + ".png"), png)
        require(png.stat().st_size == 443624 and binding.r.digest(png) == IMAGE_HASH,
                "Retained illustration changed")
        for orientation, width, height in (("landscape", 1920, 1080), ("portrait", 1080, 1920)):
            props = binding.r.read(STILLS / (orientation + "-burned-in.json"))
            plan = props["plan"]
            content = plan["content"]
            require(plan["introFrames"] == plan["outroFrames"] == 60
                    and content["durationInFrames"] == 90
                    and len(content["scenes"]) == len(content["assets"]) == 1
                    and binding.r.digest(wav) == content["assets"][0]["sha256"],
                    "Unexpected accepted narration fixture")
            static = binding.r.read(STATIC / "inputs" / (orientation + ".json"))["manifest"]
            image = static["assets"][0]
            require(image["id"] == ASSET and image["sha256"] == IMAGE_HASH
                    and image["sizeBytes"] == png.stat().st_size, "Illustration identity mismatch")
            entry = content["scenes"][0]
            second = copy.deepcopy(entry)
            second["scene"]["id"] = "illustrated-second"
            second["scene"]["narration"] = "Image and motion fixture."
            second["startFrame"] = 90
            second["assetIds"] = [ASSET]
            second["illustration"] = {"assetId": ASSET, "fit": "contain", "motion": "push-in"}
            second["captions"][0]["text"] = "Image & motion fixture."
            content["assets"].append(image)
            content["scenes"].append(second)
            content["durationInFrames"] = 180
            plan["durationInFrames"] = FRAMES
            second_range = copy.deepcopy(plan["scenes"][0])
            second_range["sceneId"] = second["scene"]["id"]
            second_range["startFrame"] = 150
            plan["scenes"].append(second_range)
            report = {}
            for mode in ("burned-in", "sidecar"):
                binding.build.resources(18)
                folder = out / (orientation + "-" + mode)
                folder.mkdir()
                props_path = folder / "props.json"
                save(props_path, {"plan": plan, "captionMode": mode})
                process(["pnpm", "--filter", "@framepilot/media", "exec", "tsx",
                         ROOT / "packages/video/src/brand-export-fixture.ts", props_path, folder],
                        folder / "sidecars.log", 60)
                require((folder / "captions.srt").read_text() == EXPECTED_SRT
                        and (folder / "captions.vtt").read_text() == EXPECTED_VTT,
                        "Global sidecar timing or text differs")
                video = folder / "video.mp4"
                cmd = ["pnpm", "--filter", "@framepilot/video", "exec", "remotion",
                       "render", "src/entry.ts", "FramePilotBrand", video,
                       "--props=" + str(props_path), "--public-dir=" + str(public),
                       "--codec=h264", "--audio-codec=aac", "--pixel-format=yuv420p",
                       "--concurrency=1", "--disallow-parallel-encoding"]
                if os.environ.get("REMOTION_BROWSER_EXECUTABLE"):
                    cmd.append("--browser-executable=" + os.environ["REMOTION_BROWSER_EXECUTABLE"])
                print("Rendering", orientation, mode, flush=True)
                process(cmd, folder / "render.log", 600)
                require(video.is_file() and video.stat().st_size > 0, "Missing video export")
                metadata = probe(video, width, height)
                save(folder / "ffprobe.json", metadata)
                audio = audio_windows(video)
                cue = frame_rgb(video, 90, width, height)
                pause = frame_rgb(video, 130, width, height)
                bg, fg = plan["preset"]["captions"]["background"], plan["preset"]["captions"]["foreground"]
                colors = {"activeBackground": near_color(cue, bg),
                          "activeForeground": near_color(cue, fg),
                          "pauseBackground": near_color(pause, bg),
                          "pauseForeground": near_color(pause, fg)}
                require(colors["pauseBackground"] == colors["pauseForeground"] == 0,
                        "Caption palette visible during pause")
                if mode == "burned-in":
                    require(colors["activeBackground"] > 1000 and colors["activeForeground"] > 100,
                            "Missing burned-in caption palette")
                else:
                    require(colors["activeBackground"] == colors["activeForeground"] == 0,
                            "Caption palette visible in sidecar mode")
                    require(frame_rgb(video, 180, width, height) != frame_rgb(video, 195, width, height),
                            "Illustrated scene motion absent")
                report[mode] = {"frames": FRAMES, "seconds": SECONDS,
                                "dimensions": [width, height], "videoSha256": binding.r.digest(video),
                                "fullDecodePassed": True, "audioWindows": audio,
                                "captionPalette": colors, "sidecarsVerified": True,
                                "illustrationMotionFramesDiffer": mode == "sidecar"}
                save(folder / "verification.json", report[mode])
                print("PASS:", orientation, mode, json.dumps(report[mode]), flush=True)
            result[orientation] = report
        require(binding.r.digest(png) == IMAGE_HASH
                and binding.r.digest(wav) == content["assets"][0]["sha256"], "Staged media changed")
    except BaseException as error:
        failure = str(error)
        print("EXPORT QUALIFICATION FAILED:", failure, flush=True)
    finally:
        try:
            after = binding.fingerprint()
            save(out / "production-after.json", after)
            require(before == after, "Production fingerprint changed")
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == head, "Source changed")
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        passed = failure is None and set(result) == {"landscape", "portrait"}
        save(out / "outcome.json", {"passed": passed, "failure": failure, "result": result,
             "qualificationCheckout": head, "syntheticAudio": True, "retainedIllustration": ASSET,
             "actualVideoExportVerified": passed, "productionMigrationPerformed": False,
             "productionDeploymentPerformed": False, "additionalInference": False,
             "productionPublicationImplemented": False})
        with (out / "SHA256SUMS").open("w") as manifest:
            for path in sorted(out.rglob("*")):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(binding.r.digest(path) + "  " + str(path.relative_to(out)) + "\n")
        print("Export evidence:", out, flush=True)
    require(passed, "Branded export qualification incomplete")
    print("FP-038 BRAND EXPORT QUALIFICATION VERIFIED")


if __name__ == "__main__":
    main()
