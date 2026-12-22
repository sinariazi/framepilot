#!/usr/bin/env python3
"""Qualify the additive Michael adapter candidate without changing production.

Uses the previously retained native calibration's independent holdout only.
The old adapter is executed unchanged for Sarah/Heart compatibility checks.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import struct
import subprocess
import tempfile
import time
import wave

ROOT = Path(__file__).resolve().parents[1]
MODEL = "beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a"
VOICES = "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d"
LEGACY = "26ded66aebb66915ca8857f81bfbadd3dc1822eb1eaed37389f654423cd58b04"
WPM = 126.99885006129838
ADAPTER = ROOT / "packages/media/python/kokoro_synthesize.py"
OLD = b'{"af_sarah", "af_heart"}'
NEW = b'{"af_sarah", "af_heart", "am_michael"}'


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def make_candidate():
    require(sha(ADAPTER) == LEGACY, "Original adapter fingerprint changed; re-audit instead of weakening the gate.")
    source = ADAPTER.read_bytes()
    require(source.count(OLD) == 1, "Unexpected legacy voice guard.")
    candidate = source.replace(OLD, NEW, 1)
    compile(candidate, "kokoro_synthesize_candidate.py", "exec")
    return candidate


def read_holdout(path):
    report = json.loads(path.read_text())
    p = report["provenance"]
    require(
        (p["modelSha256"], p["voicesSha256"], p["adapterSha256"], p["language"], p["speed"], p["executionProvider"])
        == (MODEL, VOICES, LEGACY, "en-us", 1, "CPUExecutionProvider"),
        "Calibration provenance changed.",
    )
    require(report["ownerPreferredVoice"] == "am_michael", "Wrong owner-selected voice.")
    voice = report["results"]["am_michael"]
    require(math.isclose(voice["fittedWordsPerMinute"], WPM, rel_tol=1e-12), "Unexpected training profile.")
    rows = voice["samples"]["holdout"]
    require(len(rows) == 5 and len({r["text"] for r in rows}) == 5, "Independent holdout must contain five unique passages.")
    require(not (set(r["text"] for r in rows) & set(r["text"] for r in voice["samples"]["training"])), "Holdout overlaps training.")
    require(sum(r["words"] for r in rows) == 158, "Unexpected holdout word count.")
    return rows


def synthesize(python, adapter, model, voices, directory, name, text, voice):
    request = directory / (name + ".json")
    output = directory / (name + ".wav")
    request.write_text(json.dumps({"text": text, "voiceId": voice, "speed": 1, "language": "en-us"}))
    start = time.monotonic()
    subprocess.run([str(python), str(adapter), str(model), str(voices), str(request), str(output)], check=True, timeout=120)
    elapsed = time.monotonic() - start
    with wave.open(str(output), "rb") as wav:
        require((wav.getnchannels(), wav.getsampwidth(), wav.getframerate(), wav.getcomptype()) == (1, 2, 24000, "NONE"), "Invalid PCM contract.")
        frames = wav.getnframes()
        data = wav.readframes(frames)
    samples = [v[0] for v in struct.iter_unpack("<h", data)]
    require(frames > 0 and len(samples) == frames and any(samples), "Empty or silent WAV.")
    clipped = sum(abs(v) >= 32767 for v in samples)
    require(clipped == 0, f"{name}: clipped PCM samples.")
    return {"voiceId": voice, "audioSeconds": frames / 24000, "generationSeconds": round(elapsed, 3), "clippedSamples": clipped, "sha256": sha(output)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--calibration", type=Path, help="Previously saved calibration-report.json")
    parser.add_argument("--source-only", action="store_true", help="Validate exact source/receipt without speech inference")
    args = parser.parse_args()
    candidate = make_candidate()
    candidate_sha = hashlib.sha256(candidate).hexdigest()
    if args.calibration is not None:
        holdout = read_holdout(args.calibration)
    if args.source_only:
        print(json.dumps({"legacyAdapterSha256": LEGACY, "candidateAdapterSha256": candidate_sha, "calibrationValidated": args.calibration is not None, "speechGenerated": False, "productionModified": False}, indent=2))
        return
    require(args.calibration is not None, "--calibration is required for native qualification.")
    subprocess.run(["python3", "-B", str(ROOT / "scripts/host-resource-manager.py"), "--check"], cwd=ROOT, check=True)
    model = ROOT / "models/kokoro/kokoro-v1.0.onnx"
    voices = ROOT / "models/kokoro/voices-v1.0.bin"
    python = ROOT / "models/kokoro/.venv/bin/python"
    require(sha(model) == MODEL and sha(voices) == VOICES and python.is_file(), "Local runtime/model mismatch.")
    (ROOT / "tmp").mkdir(exist_ok=True)
    directory = Path(tempfile.mkdtemp(prefix="michael-adapter-review-", dir=ROOT / "tmp"))
    print(f"Evidence: {directory}", flush=True)
    adapter = directory / "kokoro_synthesize_candidate.py"
    adapter.write_bytes(candidate)
    legacy_results = []
    for voice in ("af_sarah", "af_heart"):
        text = holdout[0]["text"]
        original = synthesize(python, ADAPTER, model, voices, directory, voice + "-legacy", text, voice)
        changed = synthesize(python, adapter, model, voices, directory, voice + "-candidate", text, voice)
        legacy_results.append({"voiceId": voice, "original": original, "candidate": changed, "byteIdentical": original["sha256"] == changed["sha256"]})
    samples = []
    for i, row in enumerate(holdout, 1):
        result = synthesize(python, adapter, model, voices, directory, f"michael-holdout-{i}", row["text"], "am_michael")
        samples.append({**result, "words": row["words"], "previousActualSeconds": row["audioSeconds"]})
    actual = sum(r["audioSeconds"] for r in samples)
    predicted = sum(r["words"] for r in samples) * 60 / WPM
    error = 100 * (predicted - actual) / actual
    passed = abs(error) <= 10 and all(r["byteIdentical"] for r in legacy_results)
    report = {
        "commit": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
        "legacyAdapterSha256": LEGACY, "candidateAdapterSha256": candidate_sha,
        "calibrationReportSha256": sha(args.calibration), "modelSha256": MODEL, "voicesSha256": VOICES,
        "voiceId": "am_michael", "speed": 1, "language": "en-us",
        "trainingWordsPerMinute": WPM, "holdoutActualSeconds": actual,
        "holdoutPredictedSeconds": predicted, "holdoutErrorPercent": error,
        "legacyCompatibility": legacy_results, "holdout": samples,
        "candidateGatePassed": passed, "productionModified": False,
        "paidInferenceRequests": 0, "editorialApproval": False,
    }
    (directory / "adapter-report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))
    require(passed, "Candidate gate failed; retain evidence, do not integrate or relax checks.")


if __name__ == "__main__":
    main()
