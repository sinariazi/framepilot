#!/usr/bin/env python3
"""Shared local editorial director for repository-owned architecture patterns.

A single explicit loopback generation request. Produces a reviewable proposal,
never speech, video, production mutations or publication approval.
"""
import argparse
import json
import os
import re
from pathlib import Path
import tempfile
import time

from architecture_patterns import KUBERNETES_ID, S3_ID, REFERENCES, authored_proposal, compile_pattern, pattern_by_id
from aws_plan_preview import stage_assets
from index_official_assets import validate_import
from local_ai_architecture import MODEL, model_digest, object_schema, request_local, strict_json, write_json
from render_adapter import ROOT, require, run, sha


CREATIVE_CANDIDATE = "gemma4:12b"


def candidate_digest(tags, expected):
    require(type(expected) is str and re.fullmatch(r"[a-f0-9]{64}", expected), "Expected full candidate digest required")
    require(type(tags) is dict and type(tags.get("models")) is list, "Invalid local model inventory")
    matches = [item for item in tags["models"] if type(item) is dict and item.get("name") == CREATIVE_CANDIDATE]
    require(len(matches) == 1, "Candidate not installed uniquely; no model pull performed")
    item = matches[0]
    require(not item.get("remote_host") and not item.get("remote_model"), "Remote candidate not allowed")
    require(item.get("digest") == expected, "Candidate digest mismatch")
    return expected


def pattern_request(identifier, *, facts_only=False, model=MODEL):
    require(model in (MODEL, CREATIVE_CANDIDATE), "Unsupported local model")
    require(model == MODEL or facts_only, "Candidate requires facts-only mode")
    pattern = pattern_by_id(identifier)
    contract = object_schema({
        "title": {"type": "string", "minLength": 1, "maxLength": 90},
        "shots": object_schema({
            slot["slot"]: object_schema({
                "caption": {"type": "string", "minLength": 1, "maxLength": 180},
                "visualMode": {"type": "string", "enum": slot["allowedModes"]},
            }) for slot in pattern["slots"]
        }),
    })
    # Supply a factual reference as context, not a required exact script.
    prompt = (
        "Write natural English narration for a short technical explainer. "
        "Use the supplied architecture and ordered shot facts. Do not invent graph nodes, edges, services, "
        "claims of guaranteed success, security guarantees, or deployment details. "
        "Explain the reason for the design and what each operation does. "
        "Return a title and one caption and allowed visual mode per named slot. "
        "Use ASCII English, no markup or URLs, at most 180 characters per caption. "
        "Aim for 12 to 22 words per caption; do not pad for a fixed duration. "
        "The actual duration will be measured from speech. "
        "Keep limitations from the factual reference explicit. "
        "Return exactly one JSON object.\nPattern:\n"
        + json.dumps(pattern, separators=(",", ":"))
        + "\nFactual narration reference:\n"
        + json.dumps(authored_proposal(identifier), separators=(",", ":"))
        + "\nSchema:\n" + json.dumps(contract, separators=(",", ":"))
    )
    if facts_only:
        # Keep factual constraints without handing the model a complete script.
        limitations = {
            KUBERNETES_ID: "Scope: selector-based ClusterIP Service within a cluster. "
                "Kubernetes maintains EndpointSlices. Networking directs traffic to eligible endpoints. "
                "The Service is not a separate application process. Do not promise uninterrupted connections.",
            S3_ID: "Scope: a small private text file within applicable response limits. "
                "Configured integration and authorization are required. Retrieval can fail for reasons other than permissions. "
                "Private storage does not establish end-to-end security.",
        }
        prompt = (
            "Write an original English technical explainer from these facts, not a deployment guide. "
            "Use the supplied graph and named slots in order. Each caption should explain its slot in natural spoken language. "
            "Use ASCII English, no markup or URLs, at most 180 characters per caption. Aim for 12 to 22 words. "
            "Do not invent services, graph edges, deployment details, or guarantees. "
            "Return title and per-slot caption and allowed visual mode as JSON. "
            + limitations[identifier] + "\nPattern:\n" + json.dumps(pattern, separators=(",", ":"))
            + "\nSchema:\n" + json.dumps(contract, separators=(",", ":"))
        )
    return {"model": model, "prompt": prompt, "format": contract, "stream": False,
            "think": False, "keep_alive": 0,
            "options": {"temperature": 0, "seed": 42, "num_ctx": 8192, "num_predict": 2048}}


def compile_editorial(identifier, proposal, available):
    plan, shots = compile_pattern(identifier, proposal, available)
    captions = [beat["caption"] for beat in plan["beats"]]
    require(all(5 <= len(caption.split()) <= 35 for caption in captions), "Caption outside diagnostic word bounds")
    require(len({caption.strip().casefold() for caption in captions}) == len(captions),
            "Repeated narration caption")
    return plan, shots


def preflight(identifier, source, scratch):
    pattern = pattern_by_id(identifier)
    required = {node["concept"] for node in pattern["nodes"]}
    plan, _ = compile_pattern(identifier, authored_proposal(identifier), required)
    manifest = validate_import(source)
    receipts = stage_assets(plan, scratch, source, manifest)
    available = {r["concept"] for r in receipts}
    require(available == required, "Asset preflight roster mismatch")
    return available, receipts


def propose(identifier, source, *, facts_only=False, model=MODEL, expected_model_sha256=None):
    body = pattern_request(identifier, facts_only=facts_only, model=model)
    require((model == MODEL and expected_model_sha256 is None) or
            (model == CREATIVE_CANDIDATE and type(expected_model_sha256) is str
             and re.fullmatch(r"[a-f0-9]{64}", expected_model_sha256)), "Invalid candidate selection")
    def installed_digest():
        tags = request_local("/api/tags")
        return model_digest(tags) if model == MODEL else candidate_digest(tags, expected_model_sha256)
    pattern = pattern_by_id(identifier)
    tmp = (ROOT / "tmp").resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix="fp060-pattern-preflight-", dir=tmp) as name:
        available, assets = preflight(identifier, source, Path(name))
    version = request_local("/api/version").get("version")
    require(type(version) is str and 0 < len(version) <= 80, "Invalid local runtime version")
    digest = installed_digest()
    target = Path(tempfile.mkdtemp(prefix="fp060-pattern-ai-plan-", dir=tmp))
    write_json(target / "architecture-pattern.json", pattern)
    write_json(target / "request.json", body)
    print(f"Pattern AI proposal evidence: {target}", flush=True)
    report = {
        "scope": "private proposal only", "patternId": identifier, "model": model,
        "promptMode": "facts-only-v1" if facts_only else "reference-script-v1",
        "modelDigest": digest, "runtimeVersion": version,
        "sourceCommit": run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture=True).decode().strip(),
        "sourceManifestSha256": sha(source / "manifest.json"),
        "architecturePatternSha256": sha(target / "architecture-pattern.json"),
        "requestSha256": sha(target / "request.json"),
        "references": REFERENCES[identifier], "sourceAssets": assets,
        "localGenerationAttempts": 0, "hostedModelRequests": 0, "speechRequests": 0,
        "renderRequests": 0, "editorialApproval": False, "rightsApproval": False,
        "selectionStatus": "HOLD",
    }
    started = time.monotonic()
    try:
        report["localGenerationAttempts"] = 1
        result = request_local("/api/generate", body, timeout=300)
        write_json(target / "response.json", result)
        require(type(result) is dict and result.get("model") == model and result.get("done") is True
                and result.get("done_reason") == "stop", "Incomplete or unexpected local model response")
        require(not result.get("remote_host") and not result.get("remote_model"), "Unexpected remote response")
        require(installed_digest() == digest, "Installed model changed during inference")
        payload = result.get("response")
        require(type(payload) is str and len(payload.encode("utf-8")) <= 65536, "Invalid proposal payload")
        proposal = strict_json(payload)
        plan, shots = compile_editorial(identifier, proposal, available)
        reference = authored_proposal(identifier)
        copied = sum(proposal["shots"][slot]["caption"] == shot["caption"]
                     for slot, shot in reference["shots"].items())
        report.update(exactReferenceCaptionCount=copied, referenceCaptionCount=len(reference["shots"]),
                      exactReferenceProposal=proposal == reference)
        if facts_only:
            require(copied < len(reference["shots"]), "Facts-only proposal reproduces all reference captions")
        write_json(target / "editorial-proposal.json", proposal)
        write_json(target / "plan.json", plan)
        write_json(target / "editorial-plan.json", shots)
        report.update(status="VALIDATED_PROPOSAL_HOLD",
                      proposalSha256=sha(target / "editorial-proposal.json"),
                      planSha256=sha(target / "plan.json"),
                      editorialPlanSha256=sha(target / "editorial-plan.json"),
                      wordCount=sum(len(beat["caption"].split()) for beat in plan["beats"]),
                      visualModes=sorted({shot["visualMode"] for shot in shots}))
    except Exception as error:
        report.update(status="REJECTED_PROPOSAL", reason=str(error)[:500])
        raise
    finally:
        report["elapsedSeconds"] = round(time.monotonic() - started, 3)
        if (target / "response.json").is_file():
            report["responseSha256"] = sha(target / "response.json")
        write_json(target / "report.json", report)
    print(json.dumps(report, indent=2), flush=True)
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pattern", choices=(S3_ID, KUBERNETES_ID), required=True)
    parser.add_argument("--import-dir", required=True, type=Path)
    parser.add_argument("--authorize-one-local-proposal", action="store_true", required=True)
    parser.add_argument("--facts-only", action="store_true", help="Supply facts without the complete reference script")
    parser.add_argument("--model", choices=(CREATIVE_CANDIDATE,), default=CREATIVE_CANDIDATE)
    parser.add_argument("--expected-model-sha256", help="Exact locally installed candidate digest; required for Gemma 4 12B")
    args = parser.parse_args()
    if not args.facts_only:
        parser.error("--facts-only is required for new Gemma generation")
    os.umask(0o077)
    propose(args.pattern, args.import_dir.resolve(strict=True), facts_only=args.facts_only,
            model=args.model, expected_model_sha256=args.expected_model_sha256)


if __name__ == "__main__":
    main()
