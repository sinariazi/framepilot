#!/usr/bin/env python3
"""Reusable, repository-authored architecture patterns and private narration preview.

The graph and shot slots are trusted data. No arbitrary model graph/code,
hosted inference, publication approval, or production writes.
"""
import argparse
import copy
import os
from pathlib import Path
import tempfile

from aws_narrated_preview import synthesize
from aws_plan_preview import render, stage_assets, validate_editorial, validate_plan
from index_official_assets import validate_import
from local_ai_architecture import fixed_pattern, write_json
from render_adapter import ROOT, require, sha

KUBERNETES_ID = "kubernetes-service-v1"
S3_ID = "aws-s3-small-text-v1"


def kubernetes_pattern():
    return {
        "id": KUBERNETES_ID,
        "nodes": [
            {"id": "client", "concept": "generic:client"},
            {"id": "service", "concept": "kubernetes:service"},
            {"id": "backend", "concept": "kubernetes:pod"},
        ],
        "edges": [
            {"id": "request", "from": "client", "to": "service", "relation": "Service request"},
            {"id": "traffic", "from": "service", "to": "backend", "relation": "Backend traffic"},
        ],
        "slots": [
            {"slot": "hook", "edge": "request", "allowedModes": ["overview"],
             "fact": "An in-cluster client uses a stable Service address rather than a Pod IP."},
            {"slot": "request", "edge": "request", "allowedModes": ["route-flow"],
             "fact": "Client connects to a ClusterIP Service via its address or configured cluster DNS."},
            {"slot": "select", "edge": "traffic", "allowedModes": ["service-focus"],
             "fact": "A selector-based Service targets matching Pods; endpoint data is maintained by Kubernetes."},
            {"slot": "traffic", "edge": "traffic", "allowedModes": ["route-flow"],
             "fact": "The networking implementation directs Service traffic to an eligible backend endpoint."},
            {"slot": "change", "edge": "traffic", "allowedModes": ["service-focus"],
             "fact": "Backend endpoint information can change while the Service access point remains stable."},
            {"slot": "recap", "edge": "traffic", "allowedModes": ["summary"],
             "fact": "Logical traffic path, not a separate Service application process or a complete cluster diagram."},
        ],
    }


def pattern_by_id(identifier):
    if identifier == S3_ID:
        return fixed_pattern()  # Preserve the exact historic S3 pattern bytes/shape.
    if identifier == KUBERNETES_ID:
        return kubernetes_pattern()
    raise RuntimeError("Unknown architecture pattern")


def authored_proposal(identifier):
    if identifier == KUBERNETES_ID:
        title = "How Kubernetes Services reach Pods"
        captions = (
            "Pods can be replaced, but your application still needs a stable address. Here is how a Kubernetes Service helps.",
            "A client inside the cluster connects to the Service using its cluster address or DNS name instead of a specific Pod IP.",
            "For a selector-based Service, Kubernetes tracks matching Pods and maintains EndpointSlices that describe the backend endpoints.",
            "The cluster networking implementation directs Service traffic to an eligible endpoint, such as the backend Pod shown here.",
            "When backend Pods change, Kubernetes updates endpoint information. The Service can keep its stable address while it exists.",
            "The Service is a networking abstraction, not an application process. This diagram shows a simplified path to one backend.",
        )
    elif identifier == S3_ID:
        title = "How a serverless API reads a private S3 file"
        captions = (
            "How can an application read a small private file without connecting directly to its storage? Consider this serverless example.",
            "The client sends an HTTPS request to a configured API Gateway endpoint. The application must enforce its access policy.",
            "API Gateway invokes the Lambda function using the configured integration, passing information about the request to the function.",
            "The function requests a specific S3 object using its configured permissions. It must handle authorization and other retrieval errors.",
            "If the object exists and the request succeeds, S3 returns its content. A failed request requires separate error handling.",
            "Lambda prepares a small response in the format expected by the configured API Gateway integration.",
            "API Gateway returns the resulting HTTP response to the client. This example assumes the file fits the applicable response limits.",
            "API, compute and storage have different responsibilities. A private bucket alone does not establish end-to-end application security.",
        )
    else:
        raise RuntimeError("Unknown architecture pattern")
    slots = pattern_by_id(identifier)["slots"]
    require(len(slots) == len(captions), "Authored script roster mismatch")
    return {"title": title, "shots": {
        slot["slot"]: {"caption": caption, "visualMode": slot["allowedModes"][0]}
        for slot, caption in zip(slots, captions)
    }}


def compile_pattern(identifier, proposal, available):
    pattern = pattern_by_id(identifier)
    require(type(proposal) is dict and set(proposal) == {"title", "shots"}, "Unexpected editorial fields")
    require(type(proposal["title"]) is str and 0 < len(proposal["title"]) <= 90, "Invalid title")
    required = {node["concept"] for node in pattern["nodes"]}
    require(required <= available, "Missing or ambiguous pattern artwork")
    slots = pattern["slots"]
    shots = proposal["shots"]
    require(type(shots) is dict and set(shots) == {s["slot"] for s in slots}, "Unexpected or missing shot slots")
    beats, editorial = [], []
    for i, slot in enumerate(slots):
        shot = shots[slot["slot"]]
        require(type(shot) is dict and set(shot) == {"caption", "visualMode"}, "Unexpected shot fields")
        require(type(shot["visualMode"]) is str and shot["visualMode"] in slot["allowedModes"], "Disallowed shot mode")
        require(type(shot["caption"]) is str and shot["caption"].strip(), "Empty caption")
        beats.append({"edge": slot["edge"], "caption": shot["caption"], "frames": 120})
        editorial.append({"beat": i, "edge": slot["edge"], "visualMode": shot["visualMode"]})
    plan = validate_plan({"version": 2, "title": proposal["title"], "nodes": copy.deepcopy(pattern["nodes"]),
                          "edges": copy.deepcopy(pattern["edges"]), "beats": beats})
    validate_editorial(plan, editorial)
    return plan, editorial


REFERENCES = {
    KUBERNETES_ID: [
        "https://kubernetes.io/docs/concepts/services-networking/service/",
        "https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/",
        "https://github.com/kubernetes/community/tree/6b3f7ddfede879bf12abbf58bd4d1fdaf31e7bf6/icons",
    ],
    S3_ID: ["https://docs.aws.amazon.com/apigateway/latest/developerguide/set-up-lambda-integrations.html"],
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tools", type=Path, required=True)
    parser.add_argument("--import-dir", type=Path, required=True)
    parser.add_argument("--pattern", choices=(S3_ID, KUBERNETES_ID), required=True)
    parser.add_argument("--private-review-preview", required=True, action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    tools = args.tools.resolve(strict=True)
    source = args.import_dir.resolve(strict=True)
    require(ROOT != tools and ROOT not in tools.parents, "External tools required")
    require(Path(os.environ.get("HOME", "")).resolve() == (tools / "home").resolve(), "Private tool HOME required")
    pattern = pattern_by_id(args.pattern)
    proposal = authored_proposal(args.pattern)
    plan, editorial = compile_pattern(args.pattern, proposal, {n["concept"] for n in pattern["nodes"]})
    # Resolve exact source candidates and validate bytes before any speech call.
    manifest = validate_import(source)
    with tempfile.TemporaryDirectory(prefix="pattern-preflight-", dir=tools) as name:
        receipts = stage_assets(plan, Path(name), source, manifest)
    target = Path(tempfile.mkdtemp(prefix="fp060-pattern-preview-", dir=(ROOT / "tmp").resolve(strict=True)))
    print(f"Pattern evidence: {target}", flush=True)
    write_json(target / "architecture-pattern.json", pattern)
    write_json(target / "editorial-proposal.json", proposal)
    write_json(target / "plan.json", plan)
    write_json(target / "editorial-plan.json", editorial)
    evidence = {"patternId": args.pattern, "patternSha256": sha(target / "architecture-pattern.json"),
                "proposalSha256": sha(target / "editorial-proposal.json"),
                "planSha256": sha(target / "plan.json"), "editorialPlanSha256": sha(target / "editorial-plan.json"),
                "sourceManifestSha256": sha(source / "manifest.json"), "references": REFERENCES[args.pattern],
                "sourceAssets": receipts, "narrationSource": "repository-authored",
                "newLocalLLMRequests": 0, "newHostedModelRequests": 0, "editorialApproval": False,
                "rightsApproval": False, "selectionStatus": "HOLD"}
    write_json(target / "pattern-receipt.json", evidence)
    measured, narration = synthesize(plan, tools, target / "plan.json")
    narration["architecturePattern"] = evidence
    output = render(measured, source, tools, narration, editorial)
    import shutil
    shutil.copytree(target, output / "pattern-preview")
    print(f"FP-060 ARCHITECTURE PATTERN PRIVATE PREVIEW: {output}", flush=True)


if __name__ == "__main__":
    main()
