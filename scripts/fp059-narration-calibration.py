#!/usr/bin/env python3
"""Measure native narration rates on immutable training and holdout storyboards.

No language-model inference, production DB writes, provider key use or rendering.
The calibration is evidence, not an automatically installed pacing policy.
"""
import array
import fcntl
import hashlib
import importlib.util
import json
import math
import os
import statistics
import subprocess
import sys
import tempfile
import time
import wave
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "postcutover", ROOT / "scripts/fp059-postcutover.py")
post = importlib.util.module_from_spec(spec)
spec.loader.exec_module(post)
run, require, save, r = post.run, post.require, post.save, post.r

TRAIN = ROOT / "tmp/fp061-benchmark-sSSg9M"
TRAIN_HASH = "ee00f14b05e225d432f96ea5aba4f9f5513e8b7484930ed37ca550fe50dfcbf8"
VOICE = "af_sarah"
SPEED = 1.0
BASELINE_WPM = 120.0
PAUSE_SEC = 0.25
SOURCE = "5829348540d6c9d5fc92334cff7b2ac53d64dc4e"


def sha_text(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def total_duration(rows, rate=None):
    """Planning duration only; actual frames remain authoritative."""
    speech = sum(row["audioSeconds"] if rate is None else row["words"] * 60 / rate
                 for row in rows)
    return speech + max(0, len(rows) - 1) * PAUSE_SEC


def metrics(rows, rate):
    actual = total_duration(rows)
    predicted = total_duration(rows, rate)
    errors = [abs(row["words"] * 60 / rate - row["audioSeconds"]) for row in rows]
    return {"predictedSeconds": predicted, "measuredSecondsWithPlannedPauses": actual,
            "signedAggregateErrorPercent": (predicted - actual) / actual * 100,
            "meanAbsoluteSceneErrorSeconds": statistics.mean(errors),
            "maxAbsoluteSceneErrorSeconds": max(errors)}


def calibration(train, holdout):
    for group in (train, holdout):
        require(group and all(type(row["words"]) is int and row["words"] > 0
                              and math.isfinite(row["audioSeconds"])
                              and row["audioSeconds"] > 0 for row in group),
                "Invalid calibration sample")
    rate = sum(row["words"] for row in train) * 60 / sum(row["audioSeconds"] for row in train)
    # Use the measured rate, not a per-scene arithmetic mean. Do not fit the holdout.
    require(math.isfinite(rate) and rate > 0, "Invalid fitted speech rate")
    old, candidate = metrics(holdout, BASELINE_WPM), metrics(holdout, rate)
    improves = (abs(candidate["signedAggregateErrorPercent"])
                < abs(old["signedAggregateErrorPercent"])
                and candidate["meanAbsoluteSceneErrorSeconds"]
                < old["meanAbsoluteSceneErrorSeconds"])
    within = abs(candidate["signedAggregateErrorPercent"]) <= 10
    return {"method": "total-training-words / total-training-speech-minutes",
            "baselineWordsPerMinute": BASELINE_WPM, "fittedWordsPerMinute": rate,
            "training": {"samples": len(train), "baseline": metrics(train, BASELINE_WPM),
                         "candidate": metrics(train, rate)},
            "holdout": {"samples": len(holdout), "baseline": old, "candidate": candidate},
            "holdoutImprovesBothMetrics": improves, "holdoutWithinTenPercent": within,
            "candidateForFurtherQualification": improves and within,
            "runtimePolicyChanged": False, "planningPauseSeconds": PAUSE_SEC,
            "measuredFinalVideo": False}


def self_test():
    sample = [{"words": 30, "audioSeconds": 10.0}]
    result = calibration(sample * 8, sample * 3)
    require(result["fittedWordsPerMinute"] == 180
            and result["holdout"]["candidate"]["signedAggregateErrorPercent"] == 0
            and result["candidateForFurtherQualification"], "Calibration arithmetic failed")
    worse = calibration(sample * 8, [{"words": 20, "audioSeconds": 10.0}] * 3)
    require(not worse["candidateForFurtherQualification"], "Holdout gate failed")
    require(total_duration(sample * 3) == 30.5, "Pause accounting failed")
    try:
        calibration([{"words": 0, "audioSeconds": 1.0}], sample)
    except RuntimeError:
        pass
    else:
        raise RuntimeError("Invalid sample accepted")
    print("Calibration self-tests: 4/4 passed.", flush=True)


def main():
    require(sys.argv[1:] == ["--measure-local-speech"], "Explicit local measurement required")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected Docker environment")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected synchronized clean main")
    require(not run("git", "diff", "--name-only", SOURCE, head, "--",
                    "apps", "packages", "examples", "Dockerfile", ".dockerignore", "compose.yaml",
                    "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc"),
            "Qualified runtime source changed")
    self_test()
    observed, deployed = post.accepted_evidence()
    require(len(post.b.verify_manifest(TRAIN, TRAIN_HASH)) == 11,
            "Training evidence inventory differs")
    retained = r.read(TRAIN / "result.json")
    require(r.read(TRAIN / "report.json")["passed"] and retained["scriptReused"]
            and not retained["editorialApproval"], "Training source not accepted")
    training = retained["storyboard"]
    holdout = r.read(post.LIVE / "storyboard.json")
    terminal = r.read(post.LIVE / "terminal-state.json")
    require(terminal["revision"]["storyboard"] == holdout
            and terminal["revision"]["status"] == "draft"
            and len(training["scenes"]) == 8 and len(holdout["scenes"]) == 3,
            "Unexpected immutable storyboard sources")
    texts = [scene["narration"] for board in (training, holdout) for scene in board["scenes"]]
    require(len(set(texts)) == 11 and all(isinstance(t, str) and t.strip()
            and len(t) <= 2400 for t in texts), "Duplicate or invalid narration samples")
    post.binding.build.fixture_clear()
    resources = post.binding.build.resources(18)
    before = post.production_fingerprint(observed, deployed)
    require(before == r.read(post.LIVE / "production-after.json"),
            "Production changed since accepted live smoke; review before measuring")
    # Use the same word segmentation as packages/ai/src/generation.ts.
    count = subprocess.run(["node", "--input-type=module", "-e",
        'import {readFileSync} from "node:fs";const s=new Intl.Segmenter("en",{granularity:"word"});'
        'console.log(JSON.stringify(JSON.parse(readFileSync(0,"utf8")).map(t=>'
        '[...s.segment(t)].filter(x=>x.isWordLike).length)));'],
        input=json.dumps(texts).encode(), cwd=ROOT, capture_output=True, timeout=15)
    require(count.returncode == 0, "Word segmentation failed")
    counts = json.loads(count.stdout)
    require(len(counts) == 11 and all(type(n) is int and n > 0 for n in counts),
            "Invalid word segmentation")

    model_dir = ROOT / "models/kokoro"
    python = model_dir / ".venv/bin/python"
    model = model_dir / "kokoro-v1.0.onnx"
    voices = model_dir / "voices-v1.0.bin"
    adapter = ROOT / "packages/media/python/kokoro_synthesize.py"
    require(all(p.is_file() for p in (python, model, voices, adapter)), "Local Kokoro runtime missing")
    provenance = {"modelSha256": r.digest(model), "voicesSha256": r.digest(voices),
                  "adapterSha256": r.digest(adapter), "voice": VOICE, "speed": SPEED,
                  "language": "en-us", "executionProvider": "CPUExecutionProvider",
                  "trainingManifestSha256": TRAIN_HASH, "holdoutManifestSha256": post.LIVE_HASH}
    out = Path(tempfile.mkdtemp(prefix="fp059-calibration-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    save(out / "provenance.json", provenance)
    save(out / "sources.json", {"training": training, "holdout": holdout})
    checks = {"priorEvidence": True, "calibrationSelfTests": True}
    failure = None
    samples = {"training": [], "holdout": []}
    report = None
    try:
        # No credentials are needed or inherited by the speech subprocess.
        env = {k: v for k, v in os.environ.items()
               if k in ("PATH", "HOME", "USER", "LOGNAME", "TMPDIR", "LANG", "LC_ALL")}
        env["ONNX_PROVIDER"] = "CPUExecutionProvider"
        env["PYTHONDONTWRITEBYTECODE"] = "1"
        index = 0
        for group, board in (("training", training), ("holdout", holdout)):
            for position, scene in enumerate(board["scenes"], 1):
                prefix = f"{group}-{position:02d}"
                request = out / (prefix + "-request.json")
                audio = out / (prefix + ".wav")
                save(request, {"text": scene["narration"], "language": "en-us",
                               "voiceId": VOICE, "speed": SPEED})
                start = time.monotonic()
                proc = subprocess.run([str(python), str(adapter), str(model), str(voices),
                                       str(request), str(audio)], cwd=out, env=env,
                                      stdin=subprocess.DEVNULL, capture_output=True, timeout=120)
                require(proc.returncode == 0, "Local speech synthesis failed: " + prefix)
                require(audio.is_file() and not audio.is_symlink() and audio.stat().st_size <= 16*1024*1024,
                        "Invalid local WAV")
                with wave.open(str(audio), "rb") as wav:
                    frames, rate = wav.getnframes(), wav.getframerate()
                    require(wav.getnchannels() == 1 and wav.getsampwidth() == 2
                            and wav.getcomptype() == "NONE" and rate == 24000 and frames > 0,
                            "Unexpected speech format")
                    pcm = wav.readframes(frames)
                require(len(pcm) == frames * 2, "Incomplete PCM frames")
                values = array.array("h")
                values.frombytes(pcm)
                if sys.byteorder != "little":
                    values.byteswap()
                peak = max(abs(v) for v in values)
                require(peak > 0, "Silent narration")
                row = {"sceneId": scene["id"], "narrationSha256": sha_text(scene["narration"]),
                       "words": counts[index], "plannedSeconds": scene["estimatedDurationSec"],
                       "audioSeconds": frames / rate, "pcmFrames": frames, "sampleRate": rate,
                       "peak": peak, "audioSha256": r.digest(audio),
                       "elapsedMs": round((time.monotonic() - start) * 1000)}
                index += 1
                samples[group].append(row)
                save(out / (prefix + "-measurement.json"), row)
                print(prefix, json.dumps(row), flush=True)
        checks["actualLocalSpeech"] = index == 11
        require(r.digest(model) == provenance["modelSha256"]
                and r.digest(voices) == provenance["voicesSha256"]
                and r.digest(adapter) == provenance["adapterSha256"],
                "Speech implementation or model changed")
        report = calibration(samples["training"], samples["holdout"])
        report["sourcePlannedSeconds"] = {
            group: sum(row["plannedSeconds"] for row in rows) for group, rows in samples.items()}
        report["samples"] = samples
        report["resources"] = resources
        report["illustrative900SecondWordTarget"] = round(
            (900 - 63 * PAUSE_SEC) * report["fittedWordsPerMinute"] / 60)
        save(out / "calibration-report.json", report)
        checks["calibrationReport"] = True
    except BaseException as error:
        failure = str(error) if isinstance(error, RuntimeError) else type(error).__name__
        print("Measurement failed:", failure, flush=True)
    finally:
        try:
            after = post.production_fingerprint(observed, deployed)
            save(out / "production-after.json", after)
            require(after == before, "Production fingerprint changed")
            checks["productionUnchanged"] = True
            post.accepted_evidence()
            require(len(post.b.verify_manifest(TRAIN, TRAIN_HASH)) == 11, "Training evidence changed")
            require(run("git", "rev-parse", "HEAD") == head
                    and not run("git", "status", "--porcelain"), "Source changed")
            checks["sourceAndEvidenceUnchanged"] = True
        except BaseException as error:
            failure = (failure + "; " if failure else "") + type(error).__name__
        passed = failure is None and len(checks) == 6 and all(checks.values())
        save(out / "outcome.json", {"task": "FP-059", "commit": head, "passed": passed,
             "failure": failure, "checks": checks, "newLanguageModelRequests": 0,
             "newHostedRequests": 0, "runtimePolicyChanged": False,
             "productionDeploymentPerformed": False, "editorialApproval": False})
        with (out / "SHA256SUMS").open("x") as stream:
            for path in sorted(out.iterdir()):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    stream.write(r.digest(path) + "  " + path.name + "\n")
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", r.digest(out / "SHA256SUMS"), flush=True)
    require(passed, "Calibration measurement incomplete")


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
    else:
        with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            main()
