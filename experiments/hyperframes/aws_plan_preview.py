#!/usr/bin/env python3
"""Compile a bounded data-only architecture plan to private D2/HyperFrames review media.

No production selection, publication approval, AI execution or cloud deployment.
The operator explicitly enables review-only use of source-verified candidates.
"""
import argparse
import html
import json
import os
from pathlib import Path
import re
import shutil
import tempfile
import xml.etree.ElementTree as ET

from architecture_study import load_pack
from import_official_assets import image_error
from index_official_assets import group_records, reference_shortlist, validate_import
from render_adapter import ROOT, RenderSpec, read_json, render_reviewed_silent, require, run, sha, verify_video

LABELS = {
    "generic:client": "Client",
    "aws:api-gateway": "Amazon API Gateway",
    "aws:lambda": "AWS Lambda",
    "aws:dynamodb": "Amazon DynamoDB",
    "aws:s3": "Amazon S3",
    "aws:ec2": "Amazon EC2",
    "aws:cloudwatch": "Amazon CloudWatch",
    "aws:sqs": "Amazon SQS",
    "aws:sns": "Amazon SNS",
    "aws:eks": "Amazon EKS",
    "aws:ecs": "Amazon ECS",
}
RELATIONS = {
    "HTTPS request", "Invoke", "Read item", "Write item", "Logs",
    "Publish", "Consume", "Read object", "Write object", "Route",
}
IDENTIFIER = re.compile(r"[a-z][a-z0-9_]{0,23}")
# Captions are text only, not D2 source or JavaScript.
TEXT = re.compile(r"[A-Za-z0-9 .,!?()/:'-]{1,140}")
FIXTURE = Path(__file__).with_name("studies") / "aws-serverless-plan.json"


def fields(value, expected):
    require(type(value) is dict and set(value) == set(expected), "Unexpected plan fields")


def bounded_list(value, minimum, maximum):
    require(type(value) is list and minimum <= len(value) <= maximum, "Plan list size outside bounds")


def validate_plan(plan):
    fields(plan, ("version", "title", "nodes", "edges", "beats"))
    require(type(plan["version"]) is int and plan["version"] == 1, "Unsupported plan version")
    require(type(plan["title"]) is str and TEXT.fullmatch(plan["title"]), "Invalid title")
    nodes, edges, beats = plan["nodes"], plan["edges"], plan["beats"]
    bounded_list(nodes, 2, 8)
    bounded_list(edges, 1, 10)
    bounded_list(beats, 1, 10)
    node_ids, edge_ids, pairs = set(), set(), set()
    for node in nodes:
        fields(node, ("id", "concept"))
        identifier = node["id"]
        require(type(identifier) is str and IDENTIFIER.fullmatch(identifier) and identifier not in node_ids, "Invalid node identity")
        require(type(node["concept"]) is str and node["concept"] in LABELS, "Unknown service concept")
        node_ids.add(identifier)
    require(any(node["concept"].startswith("aws:") for node in nodes), "AWS concept required")
    for edge in edges:
        fields(edge, ("id", "from", "to", "relation"))
        identifier = edge["id"]
        require(type(identifier) is str and IDENTIFIER.fullmatch(identifier) and identifier not in edge_ids, "Invalid edge identity")
        require(all(type(edge[k]) is str and edge[k] in node_ids for k in ("from", "to")), "Unknown edge endpoint")
        pair = (edge["from"], edge["to"])
        require(pair[0] != pair[1] and pair not in pairs, "Self or duplicate edge")
        require(type(edge["relation"]) is str and edge["relation"] in RELATIONS, "Unsupported edge relation")
        pairs.add(pair)
        edge_ids.add(identifier)
    require({n for pair in pairs for n in pair} == node_ids, "Isolated node")
    reachable = {nodes[0]["id"]}
    for _ in nodes:
        for a, b in pairs:
            if a in reachable or b in reachable:
                reachable.update((a, b))
    require(reachable == node_ids, "Disconnected topology")
    for beat in beats:
        fields(beat, ("edge", "frames", "caption"))
        require(type(beat["edge"]) is str and beat["edge"] in edge_ids, "Unknown beat edge")
        require(type(beat["frames"]) is int and 75 <= beat["frames"] <= 240, "Beat duration outside bounds")
        require(type(beat["caption"]) is str and TEXT.fullmatch(beat["caption"]), "Invalid caption")
    require({beat["edge"] for beat in beats} == edge_ids, "Unexplained edge")
    require(sum(beat["frames"] for beat in beats) <= 1800, "Plan too long")
    return plan


def stage_assets(plan, directory, source, manifest):
    pack, generic = load_pack()
    shortlist = reference_shortlist(group_records(manifest["assets"]), manifest["assets"])
    by_id = {record["id"]: record for record in manifest["assets"]}
    icons = directory / "icons"
    icons.mkdir(mode=0o700)
    receipts = []
    for concept in sorted({node["concept"] for node in plan["nodes"]}):
        name = concept.replace(":", "-") + ".svg"
        destination = icons / name
        if concept == "generic:client":
            asset = generic["device-desktop"]
            destination.write_bytes(asset["svg"].encode("utf-8"))
            (directory / "TABLER-LICENSE.txt").write_text(pack["licenseText"], encoding="utf-8")
            receipt = {"concept": concept, "id": asset["id"], "source": pack["upstream"],
                       "sourceMember": asset["sourcePath"], "revision": pack["ref"]}
        else:
            entry = shortlist[concept]
            require(entry["matchStatus"] == "exact-name-candidate" and len(entry["candidates"]) == 1, "Missing or ambiguous official icon: " + concept)
            candidate = entry["candidates"][0]
            record = by_id[candidate["assetId"]]
            require(record["providerPack"] == "aws" and record["mediaType"] == "image/svg+xml", "Unexpected icon provider")
            original = source / record["file"]
            data = original.read_bytes()
            require(image_error(data, ".svg") is None, "Official icon no longer passes validation")
            destination.write_bytes(data)
            require(sha(destination) == candidate["sha256"] == record["sha256"], "Icon bytes changed")
            receipt = {"concept": concept, "id": record["id"], "source": record["sourcePage"],
                       "sourceMember": record["sourceMember"], "sourceFileSha256": record["sourceFileSha256"],
                       "termsPage": record["termsPage"]}
        receipts.append({**receipt, "sha256": sha(destination), "selectionStatus": "HOLD",
                         "editorialApproval": False, "rightsApproval": False})
    return receipts


def d2_source(plan, direction, active):
    require(direction in ("right", "down"), "Invalid orientation")
    validate_plan(plan)
    require(active in {edge["id"] for edge in plan["edges"]}, "Unknown active edge")
    # Use compiler-assigned identifiers, not model-supplied D2 keys.
    names = {node["id"]: "n" + str(i) for i, node in enumerate(plan["nodes"])}
    lines = ["direction: " + direction]
    for node in plan["nodes"]:
        name = names[node["id"]]
        concept = node["concept"]
        filename = concept.replace(":", "-") + ".svg"
        lines.extend([f'{name}: "{LABELS[concept]}" {{', "  shape: image",
                      f"  icon: ./icons/{filename}", "  width: 84", "  height: 84", "}"])
    for edge in plan["edges"]:
        stroke = "#007E87" if edge["id"] == active else "#A8B6C5"
        lines.extend([f'{names[edge["from"]]} -> {names[edge["to"]]}: "{edge["relation"]}" {{',
                      f'  style.stroke: "{stroke}"', "  style.stroke-width: 4", "}"])
    return "\n".join(lines) + "\n"


def check_compiled_svg(path):
    data = path.read_bytes()
    require(0 < len(data) <= 16 * 1024 * 1024, "Unexpected D2 SVG size")
    require(not re.search(rb"<!DOCTYPE|<!ENTITY|<\?xml-stylesheet", data, re.I), "Unexpected compiled declaration")
    root = ET.fromstring(data)
    require(root.tag == "{http://www.w3.org/2000/svg}svg", "D2 output is not SVG")
    for element in root.iter():
        require(element.tag.rsplit("}", 1)[-1] not in ("script", "foreignObject", "a"), "Unexpected active element")
        for key, value in element.attrib.items():
            name = key.rsplit("}", 1)[-1].lower()
            require(not name.startswith("on") and name != "base", "Active attribute")
            if name == "href":
                require(value.startswith(("#", "data:image/svg+xml", "data:image/png")), "Unbundled icon")
    viewbox = root.get("viewBox")
    require(bool(viewbox), "Missing D2 viewBox")
    return viewbox


def document(plan, spec):
    validate_plan(plan)
    stages = []
    for i, beat in enumerate(plan["beats"]):
        hidden = " hidden-stage" if i else ""
        stages.append(f'<section class="stage{hidden}" id="stage-{i}"><img src="./stage-{i}.svg" alt=""><p>{html.escape(beat["caption"])}</p></section>')
    frames = json.dumps([beat["frames"] for beat in plan["beats"]])
    title = html.escape(plan["title"])
    width, height, seconds = spec.width, spec.height, spec.seconds
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width={width}, height={height}">
<script src="./gsap.min.js"></script>
<style>
*{{box-sizing:border-box}}body{{margin:0;overflow:hidden;font-family:Arial,sans-serif}}
#root{{position:relative;width:{width}px;height:{height}px;background:#f8fafc;color:#15283a;overflow:hidden}}
header{{position:absolute;top:6%;left:7%;right:7%}}small{{font-size:28px;letter-spacing:3px;color:#007E87;font-weight:bold}}
h1{{font-size:64px;line-height:1.08;margin:18px 0 0;max-width:95%}}
.stage{{position:absolute;inset:23% 6% 14%;display:flex;flex-direction:column;align-items:center}}
.stage img{{width:100%;height:78%;object-fit:contain;min-height:0}}
.stage p{{font-size:38px;line-height:1.2;font-weight:600;text-align:center;margin:2.5% 0 0;max-width:94%}}
.hidden-stage{{opacity:0}}
.track{{position:absolute;bottom:7%;left:7%;width:86%;height:8px;background:#d9e3eb;border-radius:4px;overflow:hidden}}
#progress{{height:100%;background:#007E87;transform:scaleX(0);transform-origin:left center}}
@media(max-aspect-ratio:1/1){{h1{{font-size:76px}}.stage{{inset:24% 5% 12%}}.stage p{{font-size:46px}}}}
</style></head><body>
<main id="root" data-composition-id="main" data-start="0" data-duration="{seconds}" data-width="{width}" data-height="{height}">
<header><small>SYSTEMS OF TOMORROW / PRIVATE STUDY</small><h1>{title}</h1></header>
{"".join(stages)}
<div class="track"><div id="progress"></div></div></main>
<script>
const frames={frames};
const timeline=gsap.timeline({{paused:true}});
let elapsed=0;
frames.forEach((count,i)=>{{
  if(i>0){{
    timeline.set("#stage-"+(i-1),{{opacity:0}},elapsed/30);
    timeline.fromTo("#stage-"+i,{{opacity:0}},{{opacity:1,duration:0.22,immediateRender:false}},elapsed/30);
  }}
  elapsed+=count;
}});
timeline.to("#progress",{{scaleX:1,duration:{seconds},ease:"none"}},0);
window.__timelines=window.__timelines||{{}};window.__timelines.main=timeline;
</script></body></html>"""


def render(plan, source, tools):
    manifest = validate_import(source)
    require(ROOT != tools and ROOT not in tools.parents, "External tools required")
    require(Path(os.environ.get("HOME", "")).resolve() == (tools / "home").resolve(), "Private tool HOME required")
    modules = tools / "node_modules"
    cli = modules / ".bin" / "hyperframes"
    gsap = modules / "gsap" / "dist" / "gsap.min.js"
    versions = {name: read_json(modules / name / "package.json")["version"] for name in ("hyperframes", "gsap")}
    require(versions == {"hyperframes": "0.10.25", "gsap": "3.14.2"}, "Unexpected tooling versions")
    d2 = shutil.which("d2")
    require(d2 is not None, "D2 unavailable")
    version = run([d2, "--version"], cwd=tools, capture=True, timeout=30).decode().strip()
    require(version == "v0.11.0", "Unexpected D2 version")
    target = Path(tempfile.mkdtemp(prefix="fp060-aws-plan-preview-", dir=(ROOT / "tmp").resolve(strict=True)))
    staging = Path(tempfile.mkdtemp(prefix="aws-plan-", dir=tools))
    print(f"Private AWS preview: {target}", flush=True)
    run([cli, "telemetry", "disable"], cwd=tools)
    reports = []
    for orientation, direction, width, height in (("landscape", "right", 1920, 1080), ("portrait", "down", 1080, 1920)):
        directory = staging / orientation
        directory.mkdir(mode=0o700)
        receipts = stage_assets(plan, directory, source, manifest)
        spec = RenderSpec(width, height, sum(b["frames"] for b in plan["beats"]))
        diagrams = []
        for i, beat in enumerate(plan["beats"]):
            d2file, svg = directory / f"stage-{i}.d2", directory / f"stage-{i}.svg"
            d2file.write_text(d2_source(plan, direction, beat["edge"]), encoding="utf-8")
            run([d2, "--layout=elk", "--bundle=true", d2file, svg], cwd=directory, timeout=120)
            diagrams.append({"sourceSha256": sha(d2file), "svgSha256": sha(svg), "viewBox": check_compiled_svg(svg)})
        require(len({item["viewBox"] for item in diagrams}) == 1, "Diagram extents changed across beats")
        (directory / "index.html").write_text(document(plan, spec), encoding="utf-8")
        shutil.copyfile(gsap, directory / "gsap.min.js")
        rendered = render_reviewed_silent(directory, cli, spec)
        final = directory / "aws-plan-preview.mp4"
        run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-n", "-i", rendered["path"], "-map", "0:v:0", "-c:v", "copy", final])
        probe = verify_video(final, spec, False)
        require(all(s["codec_type"] != "audio" for s in probe["streams"]), "Unexpected audio")
        run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", final, "-map", "0:v:0", "-f", "null", "-"])
        report = {"orientation": orientation, "assets": receipts, "diagrams": diagrams,
                  "compositionSha256": sha(directory / "index.html"), "videoSha256": sha(final),
                  "renderSeconds": rendered["renderSeconds"], "browserCheckExitCode": rendered["browserCheckExitCode"],
                  "browserCheckLogSha256": rendered["browserCheckLogSha256"], "probe": probe,
                  "editorialApproval": False, "rightsApproval": False, "selectionStatus": "HOLD"}
        (directory / "report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        # Retain exact inputs, output and browser evidence. No publication.
        shutil.copytree(directory, target / orientation)
        reports.append(report)
    (target / "plan.json").write_text(json.dumps(plan, indent=2) + "\n", encoding="utf-8")
    (target / "summary.json").write_text(json.dumps({
        "scope": "private silent diagnostic only; not approved or selectable",
        "sourceCommit": run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture=True).decode().strip(),
        "importManifestSha256": sha(source / "manifest.json"),
        "planSha256": sha(target / "plan.json"), "d2Version": version, "toolVersions": versions,
        "toolLockSha256": sha(tools / "package-lock.json"), "newHostedModelRequests": 0,
        "automaticAIGeneration": False, "editorialApproval": False, "rightsApproval": False,
        "studies": reports,
    }, indent=2) + "\n", encoding="utf-8")
    print(f"FP-060 AWS STRUCTURED PLAN PREVIEW: {target}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tools", type=Path, required=True)
    parser.add_argument("--import-dir", type=Path, required=True)
    parser.add_argument("--plan", type=Path, default=FIXTURE)
    parser.add_argument("--private-review-preview", action="store_true", required=True)
    args = parser.parse_args()
    os.umask(0o077)
    require(args.plan.stat().st_size <= 65536, "Plan exceeds size budget")
    render(validate_plan(read_json(args.plan)), args.import_dir.resolve(strict=True), args.tools.resolve(strict=True))


if __name__ == "__main__":
    main()
