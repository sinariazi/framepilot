#!/usr/bin/env python3
"""Qualify actual branded stills using local source and synthetic audio only."""
import copy
import importlib.util
import json
import math
import os
import struct
import subprocess
import sys
import wave
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "binding", ROOT / "scripts/fp038-brand-binding.py")
binding = importlib.util.module_from_spec(spec)
spec.loader.exec_module(binding)
run, require, save = binding.run, binding.require, binding.save
PRIOR = ROOT / "tmp/fp038-slice3a-GD5qkVaw"
CAPTION_BG = "#7233B0"
CAPTION_FG = "#F7D65A"


def pixels(path, width, height):
    raw = run("ffmpeg", "-v", "error", "-i", path, "-frames:v", "1",
              "-threads", "1", "-f", "rawvideo", "-pix_fmt", "rgb24",
              "pipe:1", binary=True)
    require(len(raw) == width * height * 3, "Unexpected still dimensions")
    return raw


def color_count(raw, color):
    rgb = bytes.fromhex(color[1:])
    # Require exact RGB matches at pixel boundaries, never unaligned byte matches.
    return sum(raw[i:i + 3] == rgb for i in range(0, len(raw), 3))


def main():
    require(len(sys.argv) == 2, "Usage: fp038-brand-stills.py <private output directory>")
    out = Path(sys.argv[1]).resolve()
    require(out.parent == (ROOT / "tmp").resolve()
            and out.name.startswith("fp038-slice3b-stills-")
            and out.is_dir() and not any(out.iterdir()),
            "Expected fresh private output directory")
    require(run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain")
            and run("git", "rev-parse", "HEAD") == run("git", "rev-parse", "origin/main"),
            "Expected synchronized clean main")
    require(binding.old.compiled.verified_manifest(PRIOR) == 10
            and binding.r.read(PRIOR / "outcome.json")["passed"] is True
            and binding.r.read(PRIOR / "outcome.json")["commit"] ==
            "b584a4f9e13747b89b2327a969d992a1587373a4",
            "Prior branded plan acceptance missing")
    before = binding.fingerprint()
    save(out / "production-before.json", before)
    result = {}
    failure = None
    try:
        public = out / "public"
        (public / "narration").mkdir(parents=True)
        wav = public / "narration" / "brand-fixture.wav"
        with wave.open(str(wav), "wb") as stream:
            stream.setnchannels(1)
            stream.setsampwidth(2)
            stream.setframerate(24000)
            stream.writeframes(b"".join(struct.pack("<h", round(
                3000 * math.sin(2 * math.pi * 440 * i / 24000)))
                for i in range(48000)))
        preset = binding.r.read(ROOT / "examples/brand-preset.json")
        preset["captions"] = {"background": CAPTION_BG, "foreground": CAPTION_FG,
                              "font": "serif", "size": "large"}
        preset["intro"] = {"headline": "Brand introduction", "subheadline": "Opening card"}
        preset["outro"] = {"headline": "Brand conclusion", "subheadline": "Closing card"}
        original = binding.r.read(ROOT / "examples/video-fixture-props.json")["manifest"]
        for orientation, width, height in (("landscape", 1920, 1080), ("portrait", 1080, 1920)):
            content = copy.deepcopy(original)
            content["format"] = {"width": width, "height": height, "fps": 30}
            content["theme"] = preset["theme"]
            require(content["durationInFrames"] == 90 and len(content["scenes"]) == 1,
                    "Unexpected fixture duration")
            content["assets"] = [{
                "schemaVersion": 1, "id": "brand-fixture", "kind": "audio",
                "mimeType": "audio/wav", "durationMs": 2000, "sha256": binding.r.digest(wav),
                "sizeBytes": wav.stat().st_size, "createdAt": "2026-12-04T10:00:00Z",
                "provenance": {"source": "built-in"}
            }]
            entry = content["scenes"][0]
            entry["scene"]["narration"] = "Synthetic narration fixture."
            entry["audioAssetId"] = "brand-fixture"
            entry["audioDurationMs"] = 2000
            entry["captions"] = [{"id": "cue", "startMs": 500, "endMs": 2000,
                                  "text": "Brand caption fixture."}]
            plan = {"schemaVersion": 1, "kind": "brand-render-plan",
                    "content": content, "preset": preset, "introFrames": 60,
                    "outroFrames": 60, "durationInFrames": 210, "scenes": [{
                        "sceneId": entry["scene"]["id"], "startFrame": 60,
                        "durationInFrames": 90, "transition": {"type": "fade", "durationFrames": 12}
                    }]}
            cases = [("intro", 0, "burned-in"), ("fade-start", 60, "burned-in"),
                     ("caption", 90, "burned-in"), ("sidecar", 90, "sidecar"),
                     ("pause", 130, "burned-in"), ("outro", 150, "burned-in")]
            for mode in ("burned-in", "sidecar"):
                save(out / (orientation + "-" + mode + ".json"),
                     {"plan": plan, "captionMode": mode})
            report = {}
            for name, frame, mode in cases:
                binding.build.resources(18)
                path = out / (orientation + "-" + name + ".png")
                cmd = ["pnpm", "--filter", "@framepilot/video", "exec", "remotion",
                       "still", "src/entry.ts", "FramePilotBrand", str(path),
                       "--props=" + str(out / (orientation + "-" + mode + ".json")),
                       "--public-dir=" + str(public), "--frame=" + str(frame)]
                if os.environ.get("REMOTION_BROWSER_EXECUTABLE"):
                    cmd.append("--browser-executable=" + os.environ["REMOTION_BROWSER_EXECUTABLE"])
                print("Rendering", orientation, name, "frame", frame, flush=True)
                proc = subprocess.run(cmd, cwd=ROOT, stdin=subprocess.DEVNULL,
                                      capture_output=True, timeout=180)
                (out / (orientation + "-" + name + ".log")).write_bytes(
                    proc.stdout + b"\n" + proc.stderr)
                require(proc.returncode == 0 and path.is_file(), "Still render failed: " + name)
                raw = pixels(path, width, height)
                counts = {key: color_count(raw, color) for key, color in (
                    ("background", preset["theme"]["background"]),
                    ("foreground", preset["theme"]["foreground"]),
                    ("accent", preset["theme"]["accent"]),
                    ("captionBackground", CAPTION_BG), ("captionForeground", CAPTION_FG))}
                if name == "fade-start":
                    require(counts["background"] == width * height,
                            "Fade must begin at theme background")
                elif name in ("intro", "outro"):
                    require(counts["foreground"] > 200 and counts["accent"] > 200,
                            "Expected visible title card text and accent")
                elif name in ("caption", "sidecar", "pause"):
                    require(counts["foreground"] > 200, "Expected visible content")
                if name == "caption":
                    require(counts["captionBackground"] > 1000 and counts["captionForeground"] > 100,
                            "Expected branded caption palette in active cue")
                else:
                    require(counts["captionBackground"] == 0 and counts["captionForeground"] == 0,
                            "Unexpected caption outside active burned-in cue")
                if name == "caption":
                    band_top = height - round(height * (0.1 if height > width else 0.035)) - round(height * 0.15)
                    require(color_count(raw[:band_top * width * 3], CAPTION_BG) == 0,
                            "Caption escaped reserved subtitle band")
                report[name] = {"frame": frame, "mode": mode, "rgbCounts": counts,
                                "sha256": binding.r.digest(path)}
                print("PASS:", orientation, name, counts, flush=True)
            require(report["intro"]["sha256"] != report["outro"]["sha256"],
                    "Intro and outro must differ")
            require(report["caption"]["sha256"] != report["sidecar"]["sha256"],
                    "Caption modes must differ")
            result[orientation] = report
    except BaseException as error:
        failure = str(error)
        print("QUALIFICATION FAILED:", failure, flush=True)
    finally:
        try:
            after = binding.fingerprint()
            save(out / "production-after.json", after)
            require(before == after, "Production fingerprint changed")
            require(not run("git", "status", "--porcelain"), "Source changed")
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        passed = failure is None and set(result) == {"landscape", "portrait"}
        save(out / "outcome.json", {"passed": passed, "failure": failure, "result": result,
             "qualificationCheckout": run("git", "rev-parse", "HEAD"),
             "syntheticAudio": True, "actualVideoExportVerified": False,
             "productionMigrationPerformed": False, "productionDeploymentPerformed": False,
             "additionalInference": False})
        with (out / "SHA256SUMS").open("w") as manifest:
            for path in sorted(out.rglob("*")):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(binding.r.digest(path) + "  " + str(path.relative_to(out)) + "\n")
        print("Still evidence:", out, flush=True)
    require(passed, "Branded still qualification incomplete")
    print("FP-038 BRAND STILL QUALIFICATION VERIFIED")


if __name__ == "__main__":
    main()
