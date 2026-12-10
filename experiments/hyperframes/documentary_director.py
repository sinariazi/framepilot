#!/usr/bin/env python3
"""Gemma-directed documentary script and cinematic shot proposal.

Planning only: descriptions are data, not executable scene code. No synthesis,
rendering, model pull, hosted fallback, production change or approval.
"""
import argparse
import json
import os
from pathlib import Path
import tempfile
import time
import unicodedata

from local_ai_architecture import object_schema, request_local, strict_json, write_json
from pattern_ai_director import CREATIVE_CANDIDATE, candidate_digest
from render_adapter import ROOT, require, run, sha

MODEL_DIGEST = "c7597fc90b86aff6965317f37dd5465402284e26382d9b4bf2dfe3ef1491f4b6"
CHAPTERS = ("coldOpen", "problem", "mechanism", "failureRecovery", "takeaway")
MODES = ("environment", "architecture", "system-state", "data-demo", "conceptual", "typography")
FACTS = {
    "F1": "A Pod has its own IP; replacement Pods need not keep that address.",
    "F2": "A normal ClusterIP Service provides a stable in-cluster address while the Service exists; DNS can provide its name.",
    "F3": "For a selector-based Service, Kubernetes maintains EndpointSlices for matching Pods.",
    "F4": "EndpointSlices describe backend endpoints and conditions such as ready, serving and terminating.",
    "F5": "Service networking directs traffic to eligible backend endpoints; the Service is a network abstraction, not an application process.",
    "F6": "When backend membership changes, endpoint data and network routing can update. Updates are not instantaneous.",
    "F7": "A Service alone does not ensure uninterrupted connections or availability; remaining eligible backends, application behavior and failure handling matter.",
}
SOURCES = {
    "service": "https://kubernetes.io/docs/concepts/services-networking/service/",
    "endpoints": "https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/",
    "termination": "https://kubernetes.io/docs/tutorials/services/pods-and-endpoint-termination-flow/",
    "routing": "https://kubernetes.io/docs/reference/networking/virtual-ips/",
}
BRIEF = {
    "version": 1, "channel": "Systems of Tomorrow",
    "topic": "Why Kubernetes Services exist: what happens when a Pod disappears?",
    "audience": "Curious software developers familiar with basic web requests, new to Kubernetes networking.",
    "targetMinutes": [3, 5], "facts": FACTS, "sources": SOURCES,
    "chapters": {
        "coldOpen": "Open inside a concrete, fictional application failure. Pose a question before defining technical terms.",
        "problem": "Show why a client relying on one Pod address is fragile.",
        "mechanism": "Reveal the stable Service abstraction, selectors and endpoint information.",
        "failureRecovery": "Follow a backend change, its visible consequences and eventual routing to an eligible remaining backend. Do not promise seamless recovery.",
        "takeaway": "Resolve the opening question and explain what the Service does not guarantee.",
    },
    "sceneTypes": {
        "environment": "Cinematic setting or recognizable objects; asset acquisition may be needed.",
        "architecture": "Technical relationships using existing diagram compositions.",
        "system-state": "Visible change to actors or routing over time; new renderer capability needed.",
        "data-demo": "Illustrative endpoint records or payload changes; new renderer capability needed.",
        "conceptual": "Recognizable visual analogy with clear mapping; artwork may be needed.",
        "typography": "A short, visually meaningful emphasis or comparison; not a paragraph slide.",
    },
}


def text_schema(maximum):
    return {"type": "string", "minLength": 1, "maxLength": maximum}


def schema():
    shot = object_schema({
        "narration": text_schema(400),
        "sceneType": {"type": "string", "enum": list(MODES)},
        "visual": text_schema(300),
        "action": text_schema(240),
        "cue": text_schema(100),
        "sound": text_schema(140),
        "facts": {"type": "array", "items": {"type": "string", "enum": list(FACTS)},
                  "minItems": 1, "maxItems": 3},
    })
    return object_schema({
        "title": text_schema(100),
        "chapters": object_schema({name: {"type": "array", "items": shot,
                                          "minItems": 2, "maxItems": 4} for name in CHAPTERS}),
    })


def request_body():
    contract = schema()
    prompt = (
        "You are the writer and creative director of a high-quality educational YouTube documentary. "
        "Create a connected story, not a glossary or slideshow. Use a hypothetical application and a concrete visual incident. "
        "Build curiosity, explain mechanisms through cause and effect, resolve the opening question. "
        "Use conversational spoken English, varied sentence rhythm, concrete examples, and no filler. "
        "Use only the supplied technical facts; do not invent statistics, real incidents, instant failover or guaranteed availability. "
        "Produce 12 to 16 shots across the five ordered chapters, ideally three per chapter. "
        "Aim for 400 to 550 spoken words total, 20 to 42 words per shot. Duration will be measured later. "
        "Choose at least five distinct scene types across the film. Describe what viewers see, what visibly changes, "
        "and a short exact substring from that shot's narration where the action should occur. "
        "Sound describes an editorial intention, not a file or URL. Use silence where appropriate. "
        "A shot should earn its place by revealing something new. Do not repeat narration as a visual description. "
        "Use the supplied fact IDs to ground each shot. Cover all seven facts across the story. "
        "No code, markup, media URLs, arbitrary commands or claimed asset availability. "
        "Visual proposals may require new reusable compositions; do not pretend they are already renderable. "
        "Return exactly the JSON object. Brief:\n" + json.dumps(BRIEF, separators=(",", ":"))
        + "\nSchema:\n" + json.dumps(contract, separators=(",", ":"))
    )
    return {"model": CREATIVE_CANDIDATE, "prompt": prompt, "format": contract, "stream": False,
            "think": False, "keep_alive": 0,
            "options": {"temperature": 0.4, "seed": 42, "num_ctx": 8192, "num_predict": 4096}}


def check_text(value, maximum, field):
    require(type(value) is str and 0 < len(value) <= maximum and value == value.strip(),
            f"{field}: invalid text length or surrounding whitespace")
    require(not any(unicodedata.category(c).startswith("C") for c in value),
            f"{field}: control or invisible character")
    require(not any(c in value for c in "<>{}\x60") and "://" not in value,
            f"{field}: markup, code or URL not allowed")
    return value


def validate_proposal(value):
    require(type(value) is dict and set(value) == {"title", "chapters"}, "Invalid documentary fields")
    check_text(value["title"], 100, "title")
    chapters = value["chapters"]
    require(type(chapters) is dict and set(chapters) == set(CHAPTERS), "Invalid chapter roster")
    shots, seen, modes, facts = [], set(), set(), set()
    for chapter in CHAPTERS:
        items = chapters[chapter]
        require(type(items) is list and 2 <= len(items) <= 4, f"{chapter}: expected 2 to 4 shots")
        for i, shot in enumerate(items):
            field = f"{chapter}/{i+1}"
            require(type(shot) is dict and set(shot) == {"narration", "sceneType", "visual", "action", "cue", "sound", "facts"},
                    f"{field}: invalid shot fields")
            narration = check_text(shot["narration"], 400, field + "/narration")
            require(15 <= len(narration.split()) <= 55, f"{field}: narration word count outside bounds")
            normalized = " ".join(narration.casefold().split())
            require(normalized not in seen, f"{field}: duplicate narration")
            seen.add(normalized)
            require(type(shot["sceneType"]) is str and shot["sceneType"] in MODES, f"{field}: unknown scene type")
            modes.add(shot["sceneType"])
            for key, limit in (("visual", 300), ("action", 240), ("cue", 100), ("sound", 140)):
                check_text(shot[key], limit, field + "/" + key)
            require(len(shot["cue"].split()) >= 2 and narration.count(shot["cue"]) == 1,
                    f"{field}: cue must be a unique exact narration substring")
            ids = shot["facts"]
            require(type(ids) is list and 1 <= len(ids) <= 3 and all(type(f) is str and f in FACTS for f in ids)
                    and len(set(ids)) == len(ids), f"{field}: invalid fact references")
            facts.update(ids)
            shots.append({"id": f"shot-{len(shots)+1:02d}", "chapter": chapter, **shot})
    words = sum(len(s["narration"].split()) for s in shots)
    require(12 <= len(shots) <= 16, "Documentary shot count outside bounds")
    require(340 <= words <= 650, "Documentary word count outside bounds")
    require(len(modes) >= 5 and "system-state" in modes and "architecture" in modes,
            "Insufficient visual diversity or missing required scene type")
    require(facts == set(FACTS), "Incomplete fact reference coverage")
    return {"title": value["title"], "shots": shots, "wordCount": words,
            "sceneTypes": sorted(modes), "factIds": sorted(facts),
            "durationMeasured": False, "renderabilityQualified": False, "editorialApproval": False}


def generate():
    tmp = (ROOT / "tmp").resolve(strict=True)
    version = request_local("/api/version").get("version")
    require(type(version) is str and 0 < len(version) <= 80, "Invalid runtime version")
    candidate_digest(request_local("/api/tags"), MODEL_DIGEST)
    target = Path(tempfile.mkdtemp(prefix="fp060-documentary-proposal-", dir=tmp))
    print(f"Documentary proposal evidence: {target}", flush=True)
    body = request_body()
    write_json(target / "brief.json", BRIEF)
    write_json(target / "request.json", body)
    report = {"scope": "private documentary proposal only", "model": CREATIVE_CANDIDATE,
              "modelDigest": MODEL_DIGEST, "runtimeVersion": version,
              "sourceCommit": run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture=True).decode().strip(),
              "briefSha256": sha(target / "brief.json"), "requestSha256": sha(target / "request.json"),
              "localGenerationAttempts": 0, "hostedModelRequests": 0, "speechRequests": 0, "renderRequests": 0,
              "editorialApproval": False, "rightsApproval": False, "publicationAllowed": False}
    started = time.monotonic()
    try:
        report["localGenerationAttempts"] = 1
        response = request_local("/api/generate", body, timeout=900)
        write_json(target / "response.json", response)
        require(type(response) is dict and response.get("model") == CREATIVE_CANDIDATE
                and response.get("done") is True and response.get("done_reason") == "stop"
                and not response.get("remote_host") and not response.get("remote_model"), "Unexpected or incomplete local response")
        candidate_digest(request_local("/api/tags"), MODEL_DIGEST)
        raw = response.get("response")
        require(type(raw) is str and len(raw.encode("utf-8")) <= 65536, "Invalid documentary payload")
        proposal = strict_json(raw)
        write_json(target / "raw-proposal.json", proposal)
        compiled = validate_proposal(proposal)
        write_json(target / "documentary-plan.json", compiled)
        script = "\n\n".join(s["narration"] for s in compiled["shots"]) + "\n"
        (target / "narration.txt").write_text(script, encoding="utf-8")
        report.update(status="VALIDATED_PROPOSAL_HOLD", wordCount=compiled["wordCount"],
                      shotCount=len(compiled["shots"]), sceneTypes=compiled["sceneTypes"],
                      planSha256=sha(target / "documentary-plan.json"),
                      narrationSha256=sha(target / "narration.txt"))
    except Exception as error:
        report.update(status="REJECTED_PROPOSAL", reason=str(error)[:500])
        raise
    finally:
        report["elapsedSeconds"] = round(time.monotonic() - started, 3)
        for filename, key in (("response.json", "responseSha256"), ("raw-proposal.json", "rawProposalSha256")):
            if (target / filename).is_file():
                report[key] = sha(target / filename)
        write_json(target / "report.json", report)
    print(json.dumps(report, indent=2), flush=True)
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--authorize-one-local-documentary-proposal", action="store_true", required=True)
    parser.parse_args()
    os.umask(0o077)
    generate()


if __name__ == "__main__":
    main()
