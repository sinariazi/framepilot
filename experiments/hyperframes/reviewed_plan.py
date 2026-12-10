#!/usr/bin/env python3
"""Explicit, digest-bound handoff of a locally validated architecture proposal.

Creates a private, data-only handoff. Does not confer editorial or vendor rights,
synthesize speech, render media, use a model, or write production state.
"""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import tempfile

from architecture_patterns import authored_proposal, pattern_by_id
from local_ai_architecture import MODEL, DIGEST_PREFIX, strict_json, write_json
from pattern_ai_director import CREATIVE_CANDIDATE, compile_editorial, pattern_request, preflight
from render_adapter import ROOT, require, sha

FILES = {
    "architecture-pattern.json": "architecturePatternSha256",
    "request.json": "requestSha256",
    "response.json": "responseSha256",
    "editorial-proposal.json": "proposalSha256",
    "plan.json": "planSha256",
    "editorial-plan.json": "editorialPlanSha256",
}
MAX_BYTES = 2 * 1024 * 1024


def checked_json(directory, name, digest):
    require(type(digest) is str and re.fullmatch(r"[a-f0-9]{64}", digest), "Invalid evidence digest: " + name)
    path = directory / name
    require(path.is_file() and not path.is_symlink() and 0 < path.stat().st_size <= MAX_BYTES,
            "Missing or invalid evidence: " + name)
    # Parse the same bytes whose digest was checked.
    import hashlib
    data = path.read_bytes()
    require(len(data) <= MAX_BYTES and hashlib.sha256(data).hexdigest() == digest,
            "Evidence digest mismatch: " + name)
    return strict_json(data), data


def load_proposal(directory, expected_report_sha):
    report, report_bytes = checked_json(directory, "report.json", expected_report_sha)
    require(type(report) is dict and report.get("status") == "VALIDATED_PROPOSAL_HOLD"
            and report.get("selectionStatus") == "HOLD"
            and report.get("editorialApproval") is False and report.get("rightsApproval") is False,
            "Proposal is not in the expected private HOLD state")
    require(report.get("scope") == "private proposal only" and report.get("localGenerationAttempts") == 1
            and all(type(report.get(key)) is int and report[key] == 0
                    for key in ("hostedModelRequests", "speechRequests", "renderRequests")),
            "Unexpected proposal activity")
    digest = report.get("modelDigest", "")
    model = report.get("model")
    require(model in (MODEL, CREATIVE_CANDIDATE) and type(digest) is str
            and re.fullmatch(r"[a-f0-9]{64}", digest)
            and (model != MODEL or digest.startswith(DIGEST_PREFIX)), "Unexpected model identity")
    identifier = report["patternId"]
    pattern = pattern_by_id(identifier)
    values, raw = {}, {"report.json": report_bytes}
    for name, key in FILES.items():
        values[name], raw[name] = checked_json(directory, name, report.get(key))
    require(values["architecture-pattern.json"] == pattern, "Repository pattern changed")
    mode = report.get("promptMode", "reference-script-v1")
    require(mode in ("reference-script-v1", "facts-only-v1"), "Unsupported prompt mode")
    require(model == MODEL or mode == "facts-only-v1", "Candidate requires facts-only mode")
    require(values["request.json"] == pattern_request(identifier, facts_only=mode == "facts-only-v1", model=model),
            "Request contract changed")
    response = values["response.json"]
    require(type(response) is dict and response.get("model") == model and response.get("done") is True
            and response.get("done_reason") == "stop" and not response.get("remote_host")
            and not response.get("remote_model"), "Unexpected model response")
    payload = response.get("response")
    require(type(payload) is str and len(payload.encode("utf-8")) <= 65536, "Invalid response payload")
    proposal = values["editorial-proposal.json"]
    require(strict_json(payload) == proposal, "Response and proposal differ")
    required = {node["concept"] for node in pattern["nodes"]}
    plan, shots = compile_editorial(identifier, proposal, required)
    require(plan == values["plan.json"] and shots == values["editorial-plan.json"], "Compiled plan differs")
    require(report.get("wordCount") == sum(len(beat["caption"].split()) for beat in plan["beats"])
            and report.get("visualModes") == sorted({shot["visualMode"] for shot in shots}), "Report content differs")
    reference = authored_proposal(identifier)
    copied = sum(proposal["shots"][slot]["caption"] == shot["caption"]
                 for slot, shot in reference["shots"].items())
    require(mode != "facts-only-v1" or copied < len(reference["shots"]), "Facts-only proposal copies all captions")
    return report, plan, shots, raw, copied


def prepare(directory, source, expected_report_sha):
    root = (ROOT / "tmp").resolve(strict=True)
    require(directory.parent == root and directory.name.startswith("fp060-pattern-ai-plan-"),
            "Proposal must be a retained local evidence directory")
    report, plan, shots, raw, copied = load_proposal(directory, expected_report_sha)
    require(sha(source / "manifest.json") == report["sourceManifestSha256"], "Source manifest changed")
    with tempfile.TemporaryDirectory(prefix="fp060-handoff-preflight-", dir=root) as scratch:
        available, assets = preflight(report["patternId"], source, Path(scratch))
    require(assets == report["sourceAssets"] and available == {n["concept"] for n in plan["nodes"]},
            "Source asset receipts changed")
    target = Path(tempfile.mkdtemp(prefix="fp060-reviewed-plan-", dir=root))
    try:
        evidence = target / "proposal"
        evidence.mkdir(mode=0o700)
        for name, data in raw.items():
            (evidence / name).write_bytes(data)
        # Exact byte identities, not a new plan or rewritten narration.
        for name in ("plan.json", "editorial-plan.json"):
            (target / name).write_bytes(raw[name])
        receipt = {
            "version": 1, "scope": "private preview handoff only", "patternId": report["patternId"],
            "reviewIntent": "operator selected exact report for private handoff",
            "sourceReportSha256": expected_report_sha,
            "sourceManifestSha256": report["sourceManifestSha256"],
            "patternSha256": report["architecturePatternSha256"],
            "planSha256": report["planSha256"], "editorialPlanSha256": report["editorialPlanSha256"],
            "proposalSha256": report["proposalSha256"], "sourceAssets": assets,
            "exactReferenceCaptionCount": copied, "referenceCaptionCount": len(plan["beats"]),
            "identicalToAuthoredReference": strict_json(raw["editorial-proposal.json"]) == authored_proposal(report["patternId"]),
            "durationMeasured": False, "localLLMRequests": 0, "hostedModelRequests": 0,
            "speechRequests": 0, "renderRequests": 0, "editorialApproval": False,
            "rightsApproval": False, "publicationAllowed": False, "selectionStatus": "HOLD",
        }
        write_json(target / "handoff-receipt.json", receipt)
    except Exception:
        shutil.rmtree(target)
        raise
    print(json.dumps(receipt, indent=2), flush=True)
    print(f"FP-060 PRIVATE PLAN HANDOFF: {target}", flush=True)
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--proposal-dir", type=Path, required=True)
    parser.add_argument("--import-dir", type=Path, required=True)
    parser.add_argument("--reviewed-report-sha256", required=True)
    parser.add_argument("--authorize-private-handoff", action="store_true", required=True)
    args = parser.parse_args()
    os.umask(0o077)
    prepare(args.proposal_dir.resolve(strict=True), args.import_dir.resolve(strict=True), args.reviewed_report_sha256)


if __name__ == "__main__":
    main()
