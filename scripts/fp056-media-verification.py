#!/usr/bin/env python3
"""FP-056 real local semantic planning and native video qualification."""
import importlib.util
import json
import os
import shutil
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
PRIOR = ROOT / "tmp/fp056-slice4b-axk9c_6_"
PRIOR_HASH = "3d5889761362861f7dc2ce9cb8c19c0534257412e735210c59213326e75885cb"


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
    require(prior["passed"] is True and all(prior["checks"].values()),
            "Previous qualification failed")
    binding.build.fixture_clear()
    binding.build.resources(20)
    before = binding.fingerprint()
    require(before == json.loads((PRIOR / "production-after.json").read_text()),
            "Production baseline changed")
    out = Path(tempfile.mkdtemp(prefix="fp056-slice5b-", dir=ROOT / "tmp"))
    save(out / "production-before.json", before)
    print("Evidence directory:", out, flush=True)
    env = dict(os.environ, FP056_OUTPUT=str(out), NEXT_TELEMETRY_DISABLED="1")
    checks, videos, captures = {}, [], []
    failure = None

    def execute(label, args, timeout):
        print("\n===", label, "===", flush=True)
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
                print((out / (label + ".log")).read_text(errors="replace")[-6000:],
                      flush=True)
        require(code == 0, label + " failed")
        checks[label] = True

    try:
        # No model pull, remote provider, database write or production render.
        execute("actual-local-ai", ["pnpm", "--filter", "@framepilot/ai", "exec",
                                  "tsx", "src/semantic-diagram-smoke.ts"], 900)
        report = json.loads((out / "ai-report.json").read_text())
        require(report["actualProvider"] is True and len(report["outcomes"]) == 2
                and all(item["passed"] is True for item in report["outcomes"]),
                "Incomplete local generation evidence")
        # Each generation uses keep_alive=0. Wait for normal unload, never kill
        # Ollama or unload an unrelated model.
        deadline = time.monotonic() + 60
        while len(run("ollama", "ps").splitlines()) > 1:
            require(time.monotonic() < deadline, "Model still loaded")
            time.sleep(2)
        binding.build.resources(20)
        execute("prepare-render-inputs",
                ["pnpm", "--filter", "@framepilot/ai", "exec", "tsx",
                 "../video/src/semantic-diagram-render-fixture.ts"], 120)
        cases = json.loads((out / "render-cases.json").read_text())
        require(len(cases) == 2
                and {item["orientation"] for item in cases} == {"landscape", "portrait"},
                "Invalid render case inventory")
        for item in cases:
            name = item["orientation"]
            binding.build.resources(18)
            video = out / (name + ".mp4")
            require(Path(item["input"]).parent == out
                    and item["composition"] in ("FramePilot", "FramePilotBrand")
                    and 360 <= item["frames"] <= 600, "Unexpected render input")
            execute("render-" + name,
                    ["pnpm", "--filter", "@framepilot/video", "exec", "remotion",
                     "render", "src/entry.ts", item["composition"], str(video),
                     "--props=" + item["input"], "--public-dir=" + str(out / "public"),
                     "--codec=h264", "--pixel-format=yuv420p", "--concurrency=1",
                     "--disallow-parallel-encoding", "--muted"], 1800)
            probe = json.loads(run("ffprobe", "-v", "error", "-count_frames",
                                   "-select_streams", "v:0", "-show_entries",
                                   "stream=codec_name,width,height,avg_frame_rate,nb_read_frames,pix_fmt",
                                   "-of", "json", str(video), timeout=180))
            stream = probe["streams"][0]
            require(stream["codec_name"] == "h264" and stream["pix_fmt"] == "yuv420p"
                    and stream["width"] == item["format"]["width"]
                    and stream["height"] == item["format"]["height"]
                    and stream["avg_frame_rate"] == "30/1"
                    and int(stream["nb_read_frames"]) == item["frames"],
                    "Unexpected native video stream")
            videos.append({"name": video.name, "sha256": binding.r.digest(video),
                           "stream": stream})
            for capture in item["captures"] + [
                    {"id": "generated-intermediate", "frame": item["intermediate"]}]:
                path = out / (name + "-" + capture["id"] + ".png")
                subprocess.run(
                    ["ffmpeg", "-v", "error", "-y", "-i", str(video),
                     "-vf", "select=eq(n\\," + str(capture["frame"]) + ")",
                     "-frames:v", "1", "-threads", "1", str(path)],
                    cwd=ROOT, stdin=subprocess.DEVNULL, check=True, timeout=120)
                data = path.read_bytes()
                require(data[:8] == bytes.fromhex("89504e470d0a1a0a")
                        and int.from_bytes(data[16:20], "big") == stream["width"]
                        and int.from_bytes(data[20:24], "big") == stream["height"],
                        "Unexpected review frame")
                captures.append({"name": path.name, "frame": capture["frame"],
                                 "sha256": binding.r.digest(path)})
        require(len(videos) == 2 and len(captures) == 10, "Incomplete media")
        checks["decodedNativeVideos"] = True
        checks["nativeReviewFrames"] = True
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
        passed = failure is None and len(checks) == 7
        outcome = {"task": "FP-056", "slice": "5b", "commit": head,
                   "passed": passed, "failure": failure, "checks": checks,
                   "videos": videos, "captures": captures,
                   "syntheticSilentAudio": True, "actualNarrationCertified": False,
                   "legacyPixelEquivalenceCertified": False,
                   "humanVisualReviewCompleted": False,
                   "productionDeploymentPerformed": False}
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
        review = Path(tempfile.mkdtemp(prefix="FP056-5b-REVIEW-", dir=ROOT / "tmp"))
        for path in [out / "outcome.json", out / "ai-report.json",
                     out / "ai-agent.json", out / "ai-distributed.json",
                     *(out / item["name"] for item in captures)]:
            shutil.copyfile(path, review / path.name)
        print("Review folder:", review, flush=True)
        print("Native videos remain in the evidence directory.", flush=True)
        subprocess.run(["open", str(review)], check=True)
        print("FP-056 SLICE 5b TECHNICAL QUALIFICATION PASSED; VISUAL REVIEW PENDING")


if __name__ == "__main__":
    main()
