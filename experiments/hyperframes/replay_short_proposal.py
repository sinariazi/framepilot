#!/usr/bin/env python3
"""Replay the exact rejected 105-word fixed-pattern proposal as a private diagnostic.

No new LLM requests. Historical rejection is retained. The only alternate
validation is the explicit short-script budget; no editorial/rights approval.
"""
import argparse
import copy
import os
from pathlib import Path
import shutil
import tempfile

from aws_narrated_preview import synthesize
from aws_plan_preview import render, validate_plan, validate_editorial
from index_official_assets import validate_import
from local_ai_architecture import (
    available_concepts, compile_fixed_proposal, fixed_pattern, strict_json, write_json,
)
from render_adapter import ROOT, decoded_audio_sha, require, sha

EXPECTED = {
    "report.json": "d65f30c44c7e60f9c24c06132787b1641cf7f154dc54188fb3ab067b2b7229d3",
    "request.json": "1503e7377223948436c01b81d3d1abb4742088a42fa45d4ec918a2bde240212a",
    "response.json": "f0d98d789a175b32a329c53723be8fc6b87419805002d16b8a785f9be0b5f88c",
    "architecture-pattern.json": "9094ca6cdbdd9eb0ea60aadddfcc00aa48afdd2db10b257b6777a54eb88f2364",
}


def recover(previous, source):
    require(previous.parent == (ROOT / "tmp").resolve() and previous.name == "fp060-local-ai-plan-sdni8jv3", "Unexpected proposal directory")
    for filename, digest in EXPECTED.items():
        path = previous / filename
        require(path.is_file() and not path.is_symlink() and sha(path) == digest, "Historical evidence mismatch: " + filename)
    report = strict_json((previous / "report.json").read_bytes())
    require(report["status"] == "REJECTED_PROPOSAL" and report["reason"] == "Narration word budget outside bounds" and report["planningMode"] == "fixed-topology", "Unexpected historical rejection")
    require(report["sourceManifestSha256"] == sha(source / "manifest.json"), "Asset import differs from original proposal")
    require(strict_json((previous / "architecture-pattern.json").read_bytes()) == fixed_pattern(), "Pattern changed since original proposal")
    result = strict_json((previous / "response.json").read_bytes())
    require(result["done"] is True and result["done_reason"] == "stop" and result["model"] == report["model"], "Unexpected response")
    raw = strict_json(result["response"])
    concepts = available_concepts(validate_import(source))
    try:
        compile_fixed_proposal(raw, concepts)
    except RuntimeError as error:
        require(str(error) == report["reason"], "Different rejection reason")
    else:
        raise RuntimeError("Historical strict rejection did not reproduce")
    plan, editorial = compile_fixed_proposal(raw, concepts, short_diagnostic=True)
    words = sum(len(beat["caption"].split()) for beat in plan["beats"])
    require(words == 105, "Unexpected replay word count")
    return plan, editorial


BASELINE_SUMMARY_SHA = "7753d93f04213d982a9f0857431df2a9079321ea55195b0527939221934569bd"


def verify_file(path, digest):
    require(path.is_file() and not path.is_symlink() and sha(path) == digest,
            "Retained evidence mismatch: " + path.name)


def validate_measured_replay(plan, measured, editorial, retained_editorial, narration):
    validate_plan(measured)
    require(retained_editorial == editorial, "Retained editorial choices changed")
    validate_editorial(measured, editorial)
    unmeasured = copy.deepcopy(measured)
    for beat, original in zip(unmeasured["beats"], plan["beats"]):
        beat["frames"] = original["frames"]
    require(unmeasured == plan, "Measured plan changed original content")
    require(narration["frames"] == sum(b["frames"] for b in measured["beats"]), "Narration frame mismatch")
    offset = 0
    require(len(narration["beats"]) == len(measured["beats"]), "Speech roster mismatch")
    for i, (cue, beat) in enumerate(zip(narration["beats"], measured["beats"])):
        require(cue["beat"] == i and cue["edge"] == beat["edge"] and cue["caption"] == beat["caption"]
                and cue["startFrame"] == offset and cue["endFrame"] == offset + beat["frames"],
                "Retained speech cue mismatch")
        require(cue["speechStartSample"] == offset * 800 + 4800
                and cue["speechEndSample"] - cue["speechStartSample"] == cue["speechSamples"]
                and cue["speechEndSample"] <= cue["endFrame"] * 800 - 8400,
                "Retained speech sample timing mismatch")
        offset += beat["frames"]


def reuse_narration(baseline, plan, editorial, receipt, target, source):
    require(baseline.parent == (ROOT / "tmp").resolve()
            and baseline.name == "fp060-aws-narrated-preview-jdtm65bm", "Unexpected retained preview")
    verify_file(baseline / "summary.json", BASELINE_SUMMARY_SHA)
    summary = strict_json((baseline / "summary.json").read_bytes())
    require(summary["importManifestSha256"] == sha(source / "manifest.json"), "Retained import mismatch")
    require(summary["editorialApproval"] is False and summary["rightsApproval"] is False, "Unexpected approval")
    narration = summary["narration"]
    require(narration["proposalReplay"] == receipt, "Historical replay receipt changed")
    verify_file(baseline / "plan.json", summary["planSha256"])
    verify_file(baseline / "editorial-plan.json", summary["editorialPlanSha256"])
    measured = strict_json((baseline / "plan.json").read_bytes())
    validate_measured_replay(plan, measured, editorial,
                             strict_json((baseline / "editorial-plan.json").read_bytes()), narration)
    original = baseline / "narration"
    require(original.is_dir() and not original.is_symlink(), "Invalid retained narration directory")
    destination = target / "retained-speech"
    destination.mkdir()
    files = {"narration.wav": narration["wavSha256"], "narration.m4a": narration["audioSha256"],
             "captions.srt": narration["captionsSha256"], "timing.json": narration["timingSha256"]}
    for i, cue in enumerate(narration["beats"]):
        files[f"beat-{i:02}.wav"] = cue["wavSha256"]
    for filename, digest in files.items():
        verify_file(original / filename, digest)
        shutil.copyfile(original / filename, destination / filename)
        verify_file(destination / filename, digest)
    speech_report = original / "speech-report.json"
    require(speech_report.is_file() and not speech_report.is_symlink(), "Missing speech report")
    require(strict_json(speech_report.read_bytes()) == {k:v for k,v in narration.items() if k != "proposalReplay"},
            "Retained speech report mismatch")
    shutil.copyfile(speech_report, destination / speech_report.name)
    require(decoded_audio_sha(destination / "narration.m4a") == narration["decodedAudioSha256"],
            "Retained audio decoder mismatch")
    evidence = {"baselineSummarySha256": BASELINE_SUMMARY_SHA, "baselinePlanSha256": summary["planSha256"],
                "baselineVideos": {item["orientation"]: item["videoSha256"] for item in summary["studies"]},
                "newLocalLLMRequests": 0, "newHostedModelRequests": 0, "newSpeechRequests": 0,
                "editorialApproval": False, "rightsApproval": False}
    write_json(target / "retained-narration-receipt.json", evidence)
    return measured, {**narration, "retainedNarration": evidence, "directory": destination,
                      "audio": destination / "narration.m4a"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tools", type=Path, required=True)
    parser.add_argument("--import-dir", type=Path, required=True)
    parser.add_argument("--proposal-dir", type=Path, required=True)
    parser.add_argument("--reuse-preview", type=Path, help="Reuse exact narration from the qualified multi-mode baseline")
    parser.add_argument("--private-review-preview", required=True, action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    tools = args.tools.resolve(strict=True)
    source = args.import_dir.resolve(strict=True)
    previous = args.proposal_dir.resolve(strict=True)
    require(ROOT != tools and ROOT not in tools.parents, "External tools required")
    require(Path(os.environ.get("HOME", "")).resolve() == (tools / "home").resolve(), "Private tool HOME required")
    plan, editorial = recover(previous, source)
    target = Path(tempfile.mkdtemp(prefix="fp060-short-proposal-replay-", dir=(ROOT / "tmp").resolve(strict=True)))
    print(f"Replay evidence: {target}", flush=True)
    (target / "original").mkdir()
    for filename, digest in EXPECTED.items():
        shutil.copyfile(previous / filename, target / "original" / filename)
        require(sha(target / "original" / filename) == digest, "Evidence copy mismatch")
    plan_path = target / "plan.json"
    write_json(plan_path, plan)
    write_json(target / "editorial-plan.json", editorial)
    receipt = {"historicalStatus": "REJECTED_PROPOSAL", "historicalReason": "Narration word budget outside bounds",
               "diagnosticWordBudget": [80, 180], "wordCount": 105, "originalEvidence": EXPECTED,
               "newLocalLLMRequests": 0, "newHostedModelRequests": 0,
               "editorialApproval": False, "rightsApproval": False, "selectionStatus": "HOLD",
               "editorialConcerns": ["Security claims are not demonstrated by the architecture alone",
                                     "Correct permissions do not guarantee successful object retrieval"],
               "planSha256": sha(plan_path), "editorialPlanSha256": sha(target / "editorial-plan.json")}
    write_json(target / "replay-receipt.json", receipt)
    if args.reuse_preview:
        measured, narration = reuse_narration(args.reuse_preview.resolve(strict=True), plan, editorial, receipt, target, source)
    else:
        measured, narration = synthesize(plan, tools, plan_path)
        narration["proposalReplay"] = receipt
    output = render(measured, source, tools, narration, editorial)
    shutil.copytree(target, output / "proposal-replay", ignore=shutil.ignore_patterns("retained-speech"))
    print(f"FP-060 SHORT PROPOSAL PRIVATE PREVIEW: {output}", flush=True)


if __name__ == "__main__":
    main()
