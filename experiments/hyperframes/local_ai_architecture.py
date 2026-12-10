#!/usr/bin/env python3
"""One local, bounded AI proposal. Never synthesize, render or publish automatically."""
import argparse
import http.client
import json
import os
from pathlib import Path
import re
import tempfile
import time

from aws_plan_preview import validate_plan
from index_official_assets import group_records, reference_shortlist, validate_import
from render_adapter import ROOT, require, run, sha

MODEL = "qwen3:4b"
DIGEST_PREFIX = "359d7dd4bcda"
TOPIC = "How an application retrieves a file from Amazon S3 using a serverless API"
REQUIRED = {"generic:client", "aws:api-gateway", "aws:lambda", "aws:s3"}
OPTIONAL = {"aws:cloudwatch"}
ALLOWED = REQUIRED | OPTIONAL
REQUIRED_LINKS = {
    ("generic:client", "aws:api-gateway", "HTTPS request"),
    ("aws:api-gateway", "aws:lambda", "Invoke"),
    ("aws:lambda", "aws:s3", "Read object"),
    ("aws:s3", "aws:lambda", "Object result"),
    ("aws:lambda", "aws:api-gateway", "Function result"),
    ("aws:api-gateway", "generic:client", "HTTP response"),
}
LOG_LINK = ("aws:lambda", "aws:cloudwatch", "Logs")
MODES = ("overview", "route-flow", "service-focus", "summary")
MAX_RESPONSE = 262144


def strict_json(data):
    def pairs(items):
        result = {}
        for key, value in items:
            require(key not in result, "Duplicate JSON key")
            result[key] = value
        return result

    def reject_constant(value):
        raise RuntimeError("Invalid JSON number")

    return json.loads(data, object_pairs_hook=pairs, parse_constant=reject_constant)


def request_local(path, body=None, timeout=30):
    require(path in ("/api/version", "/api/tags", "/api/generate"), "Unsupported local endpoint")
    if path == "/api/generate":
        require(type(body) is dict and body.get("model") == "gemma4:12b",
                "Gemma 4 12B is the only active local generation model; legacy Qwen is replay-only")
    # Direct loopback only; http.client does not follow redirects or use proxy
    # environment variables. The installed local daemon remains a trusted dependency.
    conn = http.client.HTTPConnection("127.0.0.1", 11434, timeout=timeout)
    try:
        conn.request("GET" if body is None else "POST", path,
                     body=None if body is None else json.dumps(body).encode("utf-8"),
                     headers={"Content-Type": "application/json", "Connection": "close"})
        response = conn.getresponse()
        data = response.read(MAX_RESPONSE + 1)
        require(len(data) <= MAX_RESPONSE, "Local API response exceeds budget")
        require(response.status == 200, f"Local Ollama HTTP status {response.status}")
        return strict_json(data)
    finally:
        conn.close()


def model_digest(tags):
    require(type(tags) is dict and type(tags.get("models")) is list, "Invalid model inventory")
    matches = [item for item in tags["models"] if type(item) is dict and item.get("name") == MODEL]
    require(len(matches) == 1, "Required local model not installed uniquely; no model pull performed")
    item = matches[0]
    digest = item.get("digest", "")
    require(type(digest) is str and re.fullmatch(r"[a-f0-9]{64}", digest) and digest.startswith(DIGEST_PREFIX),
            "Installed model does not match the recorded local Qwen digest prefix")
    require(not item.get("remote_host") and not item.get("remote_model"), "Remote model not allowed")
    return digest


def object_schema(properties):
    return {"type": "object", "properties": properties, "required": list(properties), "additionalProperties": False}


def array_schema(item, lower, upper):
    return {"type": "array", "items": item, "minItems": lower, "maxItems": upper}


def schema(concepts):
    ident = {"type": "string", "pattern": "^[a-z][a-z0-9_]{0,23}$"}
    return object_schema({
        "title": {"type": "string", "minLength": 1, "maxLength": 90},
        "nodes": array_schema(object_schema({
            "id": ident, "concept": {"type": "string", "enum": sorted(concepts)},
        }), 4, 5),
        "edges": array_schema(object_schema({
            "id": ident, "from": ident, "to": ident,
            "relation": {"type": "string", "enum": sorted({r[2] for r in REQUIRED_LINKS | {LOG_LINK}})},
        }), 6, 7),
        "beats": array_schema(object_schema({
            "edge": ident, "caption": {"type": "string", "minLength": 1, "maxLength": 180},
            "visualMode": {"type": "string", "enum": list(MODES)},
        }), 8, 10),
    })


def request_body(concepts):
    contract = schema(concepts)
    links = sorted(REQUIRED_LINKS | ({LOG_LINK} if "aws:cloudwatch" in concepts else set()))
    prompt = (
        "Create a technically accurate English educational video proposal for this topic: " + TOPIC + ".\n"
        "This is an illustrative read-only architecture, not a deployment. "
        "Use each required concept exactly once: " + ", ".join(sorted(REQUIRED)) + ". "
        "Optionally use aws:cloudwatch only if listed in the schema. "
        "Each edge must be one of these directed concept/relation triples: " + json.dumps(links) + ". "
        "Include all six request and response edges; include the log edge only if CloudWatch is used. "
        "Node and edge IDs are short lowercase unique identifiers; edge endpoints are node IDs. "
        "Write 8 to 10 beats, each references an existing edge, every edge explained at least once. "
        "Explain the request, invocation, object read, return and HTTP response in causal order. "
        "Describe a small text file whose content fits response limits; do not imply arbitrary file sizes, "
        "automatic access permissions, direct public S3 access, or guaranteed success. "
        "Use plain ASCII English captions, at most 180 characters each; total 130 to 180 words. "
        "Avoid markdown, URLs, code, invented product names and promotional claims. "
        "Use overview in the first beat and summary in the last; at least one interior service-focus "
        "and two interior route-flow beats. Visual modes are editorial suggestions only. "
        "Return exactly one JSON object matching this schema:\n" + json.dumps(contract, separators=(",", ":"))
    )
    return {"model": MODEL, "prompt": prompt, "format": contract, "stream": False,
            "think": False, "keep_alive": 0,
            "options": {"temperature": 0, "seed": 42, "num_ctx": 8192, "num_predict": 3072}}


# Pattern-owned topology, not a model-generated graph. This is the same
# bounded S3 contract used by the original topology-generation experiment.
FIXED_NODES = (
    ("client", "generic:client"), ("gateway", "aws:api-gateway"),
    ("function", "aws:lambda"), ("store", "aws:s3"),
)
FIXED_EDGES = (
    ("request", "client", "gateway", "HTTPS request"),
    ("invoke", "gateway", "function", "Invoke"),
    ("read", "function", "store", "Read object"),
    ("object", "store", "function", "Object result"),
    ("result", "function", "gateway", "Function result"),
    ("response", "gateway", "client", "HTTP response"),
)
FIXED_SLOTS = (
    ("hook", "request", ("overview",), "Introduce a small private text file and the problem."),
    ("request", "request", ("route-flow",), "Client sends HTTPS to a configured API Gateway endpoint."),
    ("invoke", "invoke", ("service-focus",), "Gateway invokes Lambda with the configured integration event."),
    ("read", "read", ("route-flow",), "Lambda requests the S3 object using configured permissions."),
    ("object", "object", ("route-flow", "service-focus"), "S3 returns content if successful; errors are possible."),
    ("result", "result", ("route-flow", "service-focus"), "Lambda prepares a small response in the expected integration format."),
    ("response", "response", ("route-flow", "service-focus"), "Gateway returns HTTP response to the client."),
    ("recap", "response", ("summary",), "Summarize API, compute and private object storage."),
)


def fixed_pattern():
    return {
        "id": "aws-s3-small-text-v1",
        "nodes": [{"id": a, "concept": b} for a, b in FIXED_NODES],
        "edges": [{"id": a, "from": b, "to": c, "relation": d} for a, b, c, d in FIXED_EDGES],
        "slots": [{"slot": a, "edge": b, "allowedModes": list(c), "fact": d}
                  for a, b, c, d in FIXED_SLOTS],
    }


def fixed_request_body(concepts):
    require(REQUIRED <= concepts, "Missing fixed-pattern asset")
    contract = object_schema({
        "title": {"type": "string", "minLength": 1, "maxLength": 90},
        "shots": object_schema({
            slot: object_schema({
                "caption": {"type": "string", "minLength": 1, "maxLength": 180},
                "visualMode": {"type": "string", "enum": list(modes)},
            }) for slot, _, modes, _ in FIXED_SLOTS
        }),
    })
    prompt = (
        "Write an English educational video script about retrieving a small text file from private Amazon S3. "
        "The architecture and shot order are already defined. Do not generate nodes, edges or IDs. "
        "For each named shot write a distinct natural spoken caption of 17 to 21 words, "
        "plain ASCII, maximum 180 characters, and choose one of its allowed visual modes. "
        "Use only the supplied facts, no guarantees, no public S3 access, no arbitrary file sizes. "
        "Keep captions technically accurate and avoid code, URLs, and markdown. "
        "Return only a JSON object matching the schema. Pattern facts and shot order:\n"
        + json.dumps(fixed_pattern(), separators=(",", ":"))
        + "\nSchema:\n" + json.dumps(contract, separators=(",", ":"))
    )
    return {"model": MODEL, "prompt": prompt, "format": contract, "stream": False,
            "think": False, "keep_alive": 0,
            "options": {"temperature": 0, "seed": 42, "num_ctx": 8192, "num_predict": 2048}}


def compile_fixed_proposal(raw, concepts, *, short_diagnostic=False):
    require(type(raw) is dict and set(raw) == {"title", "shots"}, "Unexpected fixed proposal fields")
    shots = raw["shots"]
    require(type(shots) is dict and set(shots) == {s[0] for s in FIXED_SLOTS}, "Unexpected or missing shot slots")
    pattern = fixed_pattern()
    beats = []
    for slot, edge, modes, _ in FIXED_SLOTS:
        shot = shots[slot]
        require(type(shot) is dict and set(shot) == {"caption", "visualMode"}, "Unexpected shot fields")
        require(type(shot["visualMode"]) is str and shot["visualMode"] in modes, "Unsupported mode for slot: " + slot)
        beats.append({"edge": edge, "caption": shot["caption"], "visualMode": shot["visualMode"]})
    return compile_proposal({"title": raw["title"], "nodes": pattern["nodes"],
                             "edges": pattern["edges"], "beats": beats}, concepts, minimum_words=80 if short_diagnostic else 130)


def compile_proposal(raw, concepts, *, minimum_words=130):
    require(type(raw) is dict and set(raw) == {"title", "nodes", "edges", "beats"}, "Unexpected proposal fields")
    require(type(raw["title"]) is str and 0 < len(raw["title"]) <= 90, "Invalid proposal title")
    require(type(raw["nodes"]) is list and 4 <= len(raw["nodes"]) <= 5, "Invalid proposal nodes")
    require(type(raw["edges"]) is list and 6 <= len(raw["edges"]) <= 7, "Invalid proposal edges")
    require(type(raw["beats"]) is list and 8 <= len(raw["beats"]) <= 10, "Invalid proposal beats")
    beats, shots = [], []
    for i, beat in enumerate(raw["beats"]):
        require(type(beat) is dict and set(beat) == {"edge", "caption", "visualMode"}, "Unexpected beat fields")
        mode = beat["visualMode"]
        require(type(mode) is str and mode in MODES, "Unsupported visual mode")
        beats.append({"edge": beat["edge"], "caption": beat["caption"], "frames": 120})
        shots.append({"beat": i, "edge": beat["edge"], "visualMode": mode})
    plan = validate_plan({"version": 2, "title": raw["title"], "nodes": raw["nodes"], "edges": raw["edges"], "beats": beats})
    concepts_used = [node["concept"] for node in plan["nodes"]]
    require(len(set(concepts_used)) == len(concepts_used) and REQUIRED <= set(concepts_used) <= set(concepts),
            "Unexpected or repeated service concept")
    nodes = {node["id"]: node["concept"] for node in plan["nodes"]}
    edges = {edge["id"]: (nodes[edge["from"]], nodes[edge["to"]], edge["relation"]) for edge in plan["edges"]}
    expected = REQUIRED_LINKS | ({LOG_LINK} if "aws:cloudwatch" in concepts_used else set())
    require(set(edges.values()) == expected and len(edges) == len(expected), "Incorrect S3 reference topology")
    sequence = [edges[beat["edge"]][2] for beat in beats]
    causal = ["HTTPS request", "Invoke", "Read object", "Object result", "Function result", "HTTP response"]
    first = [sequence.index(relation) for relation in causal]
    require(first == sorted(first), "Request/response beats out of causal order")
    modes = [shot["visualMode"] for shot in shots]
    require(modes[0] == "overview" and modes[-1] == "summary" and "service-focus" in modes[1:-1]
            and modes[1:-1].count("route-flow") >= 2, "Insufficient visual diversity")
    words = sum(len(beat["caption"].split()) for beat in beats)
    require(minimum_words in (80, 130) and minimum_words <= words <= 180, "Narration word budget outside bounds")
    return plan, shots


def available_concepts(manifest):
    shortlist = reference_shortlist(group_records(manifest["assets"]), manifest["assets"])
    concepts = {"generic:client"}
    for concept in sorted(ALLOWED - {"generic:client"}):
        entry = shortlist[concept]
        if entry["matchStatus"] == "exact-name-candidate" and len(entry["candidates"]) == 1:
            concepts.add(concept)
    require(REQUIRED <= concepts, "Missing or ambiguous required official asset")
    return concepts


def write_json(path, data):
    with path.open("x", encoding="utf-8") as file:
        json.dump(data, file, indent=2, ensure_ascii=False)
        file.write("\n")


def propose(source, fixed_topology=False):
    manifest = validate_import(source)
    concepts = available_concepts(manifest)
    version = request_local("/api/version").get("version")
    require(type(version) is str and re.fullmatch(r"[0-9A-Za-z.+-]{1,80}", version), "Invalid local runtime version")
    digest = model_digest(request_local("/api/tags"))
    target = Path(tempfile.mkdtemp(prefix="fp060-local-ai-plan-", dir=(ROOT / "tmp").resolve(strict=True)))
    body = fixed_request_body(concepts) if fixed_topology else request_body(concepts)
    if fixed_topology:
        write_json(target / "architecture-pattern.json", fixed_pattern())
    write_json(target / "request.json", body)
    print(f"Local proposal evidence: {target}", flush=True)
    started = time.monotonic()
    report = {"scope": "private proposal only", "topic": TOPIC, "model": MODEL,
              "modelDigest": digest, "runtimeVersion": version, "sourceManifestSha256": sha(source / "manifest.json"),
              "sourceCommit": run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture=True).decode().strip(),
              "requestSha256": sha(target / "request.json"), "localGenerationAttempts": 1,
              "planningMode": "fixed-topology" if fixed_topology else "model-topology",
              "topologySource": "compiler-owned S3 pattern" if fixed_topology else "local model",
              "hostedModelRequests": 0, "speechRequests": 0, "renderRequests": 0,
              "editorialApproval": False, "rightsApproval": False, "selectionStatus": "HOLD"}
    if fixed_topology:
        report["architecturePatternSha256"] = sha(target / "architecture-pattern.json")
    try:
        result = request_local("/api/generate", body, timeout=300)
        write_json(target / "response.json", result)
        require(type(result) is dict and result.get("model") == MODEL and result.get("done") is True
                and result.get("done_reason") == "stop", "Incomplete or unexpected local model response")
        require(not result.get("remote_host") and not result.get("remote_model"), "Unexpected remote response")
        require(model_digest(request_local("/api/tags")) == digest, "Installed model changed during inference")
        payload = result.get("response")
        require(type(payload) is str and len(payload.encode("utf-8")) <= 65536, "Invalid proposal payload")
        compiler = compile_fixed_proposal if fixed_topology else compile_proposal
        plan, shots = compiler(strict_json(payload), concepts)
        write_json(target / "plan.json", plan)
        write_json(target / "editorial-plan.json", shots)
        report.update(status="VALIDATED_PROPOSAL_HOLD", planSha256=sha(target / "plan.json"),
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
    parser.add_argument("--import-dir", required=True, type=Path)
    parser.add_argument("--authorize-one-local-proposal", action="store_true", required=True)
    parser.add_argument("--fixed-topology", action="store_true", help="Use the compiler-owned S3 graph and generate only editorial content")
    args = parser.parse_args()
    os.umask(0o077)
    propose(args.import_dir.resolve(strict=True), args.fixed_topology)


if __name__ == "__main__":
    main()
