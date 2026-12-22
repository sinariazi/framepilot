#!/usr/bin/env python3
"""Native qualification of a separate Michael adapter; never activate production."""
import argparse
import json
import runpy
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
q = runpy.run_path(str(ROOT / "scripts/qualify-michael-adapter.py"))
require, sha, synthesize = (q[k] for k in ("require", "sha", "synthesize"))
CANDIDATE = "389d0e85f9ea0743b58798847f9cf65a6b2c9babac5b958335265eaba2c3252a"
CALIBRATION = "285d5427d28a776a149b30edcd1326b24ff972e50f03d374d3bbe1d241b99eec"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--calibration", type=Path, required=True)
    parser.add_argument("--prior-report", type=Path, required=True)
    parser.add_argument("--source-only", action="store_true")
    args = parser.parse_args()
    legacy = q["ADAPTER"]
    michael = legacy.with_name("kokoro_synthesize_michael_v1.py")
    require(sha(args.calibration) == CALIBRATION, "Calibration receipt changed.")
    holdout = q["read_holdout"](args.calibration)
    prior = json.loads(args.prior_report.read_text())
    require(sha(legacy) == q["LEGACY"] and sha(michael) == CANDIDATE
            and michael.read_bytes() == q["make_candidate"](), "Adapter identity mismatch.")
    require(prior["legacyAdapterSha256"] == q["LEGACY"]
            and prior["candidateAdapterSha256"] == CANDIDATE
            and prior["calibrationReportSha256"] == CALIBRATION
            and prior["modelSha256"] == q["MODEL"]
            and prior["voicesSha256"] == q["VOICES"]
            and prior["voiceId"] == "am_michael" and prior["speed"] == 1
            and prior["language"] == "en-us"
            and abs(prior["holdoutErrorPercent"]) <= 10
            and len(prior["holdout"]) == 5
            and all(row["clippedSamples"] == 0 for row in prior["holdout"]),
            "Prior Michael-only evidence does not qualify.")
    report = {"priorReportSha256": sha(args.prior_report), "priorCandidateGatePassed": prior["candidateGatePassed"],
              "legacyAdapterSha256": sha(legacy), "michaelAdapterSha256": sha(michael),
              "productionModified": False, "editorialApproval": False, "paidInferenceRequests": 0}
    if args.source_only:
        print(json.dumps({**report, "nativeQualified": False}, indent=2))
        return
    subprocess.run(["python3", "-B", str(ROOT / "scripts/host-resource-manager.py"), "--check"], cwd=ROOT, check=True)
    model = ROOT / "models/kokoro/kokoro-v1.0.onnx"
    voices = ROOT / "models/kokoro/voices-v1.0.bin"
    python = ROOT / "models/kokoro/.venv/bin/python"
    require(sha(model) == q["MODEL"] and sha(voices) == q["VOICES"] and python.is_file(), "Local runtime/model mismatch.")
    (ROOT / "tmp").mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix="michael-integration-review-", dir=ROOT / "tmp"))
    print(f"Evidence: {out}", flush=True)
    repeat = []
    for voice in ("af_sarah", "af_heart"):
        first, second = [synthesize(python, legacy, model, voices, out, f"{voice}-legacy-{i}", holdout[0]["text"], voice) for i in (1, 2)]
        repeat.append({"voiceId": voice, "first": first, "second": second,
                       "byteIdentical": first["sha256"] == second["sha256"],
                       "durationDeltaSeconds": second["audioSeconds"] - first["audioSeconds"]})
    samples = [synthesize(python, michael, model, voices, out, f"michael-holdout-{i}", row["text"], "am_michael") for i, row in enumerate(holdout, 1)]
    actual = sum(row["audioSeconds"] for row in samples)
    predicted = 158 * 60 / q["WPM"]
    error = 100 * (predicted - actual) / actual
    passed = abs(error) <= 10 and sha(legacy) == q["LEGACY"] and sha(michael) == CANDIDATE
    report.update({"legacyRepeat": repeat, "holdout": samples, "actualSeconds": actual,
                   "predictedSeconds": predicted, "errorPercent": error, "nativeAdapterQualified": passed,
                   "nativeProductionQualified": False})
    (out / "integration-report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))
    require(passed, "Michael native adapter gate failed. Do not enable.")


if __name__ == "__main__":
    main()
