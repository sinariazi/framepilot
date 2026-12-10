#!/usr/bin/env python3
"""Replay the exact rejected 105-word fixed-pattern proposal as a private diagnostic.

No new LLM requests. Historical rejection is retained. The only alternate
validation is the explicit short-script budget; no editorial/rights approval.
"""
import argparse
import os
from pathlib import Path
import shutil
import tempfile

from aws_narrated_preview import synthesize
from aws_plan_preview import render
from index_official_assets import validate_import
from local_ai_architecture import (
    available_concepts, compile_fixed_proposal, fixed_pattern, strict_json, write_json,
)
from render_adapter import ROOT, require, sha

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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tools", type=Path, required=True)
    parser.add_argument("--import-dir", type=Path, required=True)
    parser.add_argument("--proposal-dir", type=Path, required=True)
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
    measured, narration = synthesize(plan, tools, plan_path)
    narration["proposalReplay"] = receipt
    output = render(measured, source, tools, narration, editorial)
    shutil.copytree(target, output / "proposal-replay")
    print(f"FP-060 SHORT PROPOSAL PRIVATE PREVIEW: {output}", flush=True)


if __name__ == "__main__":
    main()
