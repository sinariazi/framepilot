#!/usr/bin/env python3
"""Recover the exact first Gemma documentary with explicit editorial amendments.

Retain the rejected evidence, never rewrite it or issue another model request.
This is a private revised script, not publication approval.
"""
import argparse
import copy
import json
import os
from pathlib import Path
import tempfile

from documentary_director import BRIEF, MODEL_DIGEST, request_body, validate_proposal
from local_ai_architecture import strict_json, write_json
from pattern_ai_director import CREATIVE_CANDIDATE
from render_adapter import ROOT, require, sha
from reviewed_plan import checked_json

REPORT_SHA = "d380f281e7b821eb63159af229550cfa55628255ea871ab4696bb3defb1bf3b8"
EVIDENCE_NAME = "fp060-documentary-proposal-m5uucukm"
FILES = {"brief.json": "briefSha256", "request.json": "requestSha256",
         "response.json": "responseSha256", "raw-proposal.json": "rawProposalSha256"}

# Explicit editorial decisions, not model output. Use a read-only stock check
# rather than suggest automatically retrying a potentially non-idempotent order.
EDITS = {
    ("coldOpen", 0): {
        "narration": "Imagine a busy shopping app. A user checks whether an item is in stock, but the request vanishes into a void. The connection is dead. What just happened?",
        "visual": "A split screen showing a shopping app stock check and a stylized server room.",
        "action": "The stock check stalls and the app displays a connection error.",
    },
    ("coldOpen", 1): {
        "narration": "One possible culprit in Kubernetes is the ephemeral nature of Pods. A replacement Pod can have a different IP address. A client tied to the old address can fail.",
        "visual": "Two successive Pod instances with different illustrative IP labels, moving through the same revolving door.",
        "action": "The old Pod disappears and a replacement with a different address appears.",
    },
    ("problem", 0): {
        "narration": "If an in-cluster client connects directly to a Pod's IP, you're walking on thin ice. When that Pod is replaced, its old address may no longer work.",
    },
    ("problem", 1): {
        "narration": "Now imagine hundreds of clients trying to track individual Pod addresses as backends are replaced. How can every client keep its list up to date? You can't rely on that.",
        "cue": "track individual Pod addresses",
    },
    ("mechanism", 0): {
        "narration": "Enter the ClusterIP Service. Think of it as a stable virtual address. While the Service exists, this address can stay the same even as backend Pods are replaced.",
        "cue": "stable virtual address",
        "action": "The backend Pods change identity while the Service address stays highlighted.",
    },
    ("failureRecovery", 1): {
        "narration": "During that window, a request might hit a dead end. Once routing has updated, a new request can reach an eligible remaining Pod. That does not rescue the failed connection.",
        "cue": "a new request",
        "visual": "A failed request stops at the unavailable backend. A separate new request follows an updated route to a remaining eligible Pod.",
        "action": "Show the failed packet stop, then introduce a distinct request along the updated route.",
    },
    ("failureRecovery", 2): {
        "narration": "The Service helps, but it doesn't do it alone. Reliability depends on remaining eligible backends and how your application handles failures, including safe retries where appropriate.",
        "action": "A separate retry of the read-only stock check reaches a remaining eligible backend in this example.",
    },
    ("takeaway", 0): {
        "narration": "So, why do Services exist? They provide a stable identity in a world of disappearing Pods, shielding your clients from needing to track each backend address.",
        "visual": "Return to the same fictional shopping app. A subsequent stock check returns an in-stock result.",
        "action": "The stock check result appears for the new request.",
    },
    ("takeaway", 1): {
        "narration": "Remember: a Service is a map, not a guarantee. It directs traffic, but application resilience and healthy backends also matter. Some requests can still fail.",
        "cue": "a map, not a guarantee",
    },
    ("takeaway", 2): {
        "narration": "That is the practical value of this abstraction. You're no longer chasing individual Pods; you're managing a more stable destination for your application's requests.",
        "cue": "a more stable destination",
    },
}


def revise(original):
    revised = copy.deepcopy(original)
    changes = []
    for (chapter, index), fields in EDITS.items():
        shot = revised["chapters"][chapter][index]
        for field, value in fields.items():
            require(shot[field] != value, "Editorial amendment must change a field")
            changes.append({"chapter": chapter, "shot": index + 1, "field": field,
                            "before": shot[field], "after": value})
            shot[field] = value
    return revised, validate_proposal(revised), changes


def recover(directory):
    root = (ROOT / "tmp").resolve(strict=True)
    require(directory.parent == root and directory.name == EVIDENCE_NAME,
            "Expected retained first documentary evidence directory")
    report, report_bytes = checked_json(directory, "report.json", REPORT_SHA)
    require(report["status"] == "REJECTED_PROPOSAL"
            and report["reason"] == "takeaway/2: cue must be a unique exact narration substring"
            and report["model"] == CREATIVE_CANDIDATE and report["modelDigest"] == MODEL_DIGEST,
            "Unexpected historical report")
    require(report["localGenerationAttempts"] == 1
            and all(report[key] == 0 for key in ("hostedModelRequests", "speechRequests", "renderRequests"))
            and all(report[key] is False for key in ("editorialApproval", "rightsApproval", "publicationAllowed")),
            "Unexpected historical approval or activity")
    values, raw = {}, {"report.json": report_bytes}
    for filename, key in FILES.items():
        values[filename], raw[filename] = checked_json(directory, filename, report[key])
    require(values["brief.json"] == BRIEF and values["request.json"] == request_body(),
            "Documentary request contract changed")
    response = values["response.json"]
    require(response["model"] == CREATIVE_CANDIDATE and response["done"] is True
            and response["done_reason"] == "stop" and not response.get("remote_host")
            and not response.get("remote_model"), "Unexpected historical model response")
    original = values["raw-proposal.json"]
    require(strict_json(response["response"]) == original, "Raw proposal differs from response")
    try:
        validate_proposal(original)
    except RuntimeError as error:
        require(str(error) == report["reason"], "Historical rejection changed")
    else:
        raise RuntimeError("Historical proposal unexpectedly passed")
    revised, plan, changes = revise(original)
    target = Path(tempfile.mkdtemp(prefix="fp060-documentary-revision-", dir=root))
    evidence = target / "original"
    evidence.mkdir(mode=0o700)
    for filename, data in raw.items():
        (evidence / filename).write_bytes(data)
    write_json(target / "revised-proposal.json", revised)
    write_json(target / "documentary-plan.json", plan)
    write_json(target / "editorial-changes.json", changes)
    (target / "narration.txt").write_text("\n\n".join(s["narration"] for s in plan["shots"]) + "\n", encoding="utf-8")
    receipt = {"scope": "private revised documentary proposal", "sourceReportSha256": REPORT_SHA,
               "sourceRawProposalSha256": report["rawProposalSha256"],
               "model": CREATIVE_CANDIDATE, "modelDigest": MODEL_DIGEST,
               "revisionSource": "explicit repository-authored factual and editorial amendments",
               "shotCount": len(plan["shots"]), "wordCount": plan["wordCount"],
               "sceneTypes": plan["sceneTypes"], "changedFields": len(changes),
               "planSha256": sha(target / "documentary-plan.json"),
               "revisedProposalSha256": sha(target / "revised-proposal.json"),
               "changesSha256": sha(target / "editorial-changes.json"),
               "narrationSha256": sha(target / "narration.txt"),
               "newLocalLLMRequests": 0, "hostedModelRequests": 0,
               "speechRequests": 0, "renderRequests": 0, "durationMeasured": False,
               "renderabilityQualified": False, "editorialApproval": False,
               "rightsApproval": False, "publicationAllowed": False}
    write_json(target / "revision-receipt.json", receipt)
    print(json.dumps(receipt, indent=2), flush=True)
    print(f"FP-060 REVISED DOCUMENTARY: {target}", flush=True)
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--proposal-dir", required=True, type=Path)
    parser.add_argument("--authorize-private-revision", action="store_true", required=True)
    args = parser.parse_args()
    os.umask(0o077)
    recover(args.proposal_dir.resolve(strict=True))


if __name__ == "__main__":
    main()
