#!/usr/bin/env python3
"""Compile a bounded data-only architecture plan to private D2/HyperFrames review media.

No production selection, publication approval, AI execution or cloud deployment.
The operator explicitly enables review-only use of source-verified candidates.
"""
import argparse
import hashlib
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
from render_adapter import ROOT, RenderSpec, decoded_audio_sha, read_json, render_reviewed_silent, require, run, sha, verify_video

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
    "kubernetes:service": "Kubernetes Service",
    "kubernetes:pod": "Backend Pod",
}
RELATIONS = {
    "HTTPS request", "Invoke", "Read item", "Write item", "Logs",
    "Publish", "Consume", "Read object", "Write object", "Route",
    "Item result", "Object result", "Function result", "HTTP response",
    "Service request", "Backend traffic",
}
IDENTIFIER = re.compile(r"[a-z][a-z0-9_]{0,23}")
# Captions are text only, not D2 source or JavaScript.
TEXT = re.compile(r"[A-Za-z0-9 .,!?()/:'-]{1,180}")
# Ordinary semicolons are valid in escaped display text and speech requests.
# Retain the title and identifier contracts; do not allow markup or code delimiters.
CAPTION_TEXT = re.compile(r"[A-Za-z0-9 .,!?()/:;'-]{1,180}")
FIXTURE = Path(__file__).with_name("studies") / "aws-serverless-plan.json"


def fields(value, expected):
    require(type(value) is dict and set(value) == set(expected), "Unexpected plan fields")


def bounded_list(value, minimum, maximum):
    require(type(value) is list and minimum <= len(value) <= maximum, "Plan list size outside bounds")


def validate_plan(plan):
    fields(plan, ("version", "title", "nodes", "edges", "beats"))
    require(type(plan["version"]) is int and plan["version"] in (1, 2), "Unsupported plan version")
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
    require(any(node["concept"].startswith(("aws:", "kubernetes:")) for node in nodes), "Architecture service concept required")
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
    max_frames = 240 if plan["version"] == 1 else 360
    max_total = 1800 if plan["version"] == 1 else 2700
    max_text = 140 if plan["version"] == 1 else 180
    for beat in beats:
        fields(beat, ("edge", "frames", "caption"))
        require(type(beat["edge"]) is str and beat["edge"] in edge_ids, "Unknown beat edge")
        require(type(beat["frames"]) is int and 75 <= beat["frames"] <= max_frames, "Beat duration outside bounds")
        require(type(beat["caption"]) is str and len(beat["caption"]) <= max_text and CAPTION_TEXT.fullmatch(beat["caption"]), "Invalid caption")
    require({beat["edge"] for beat in beats} == edge_ids, "Unexplained edge")
    require(sum(beat["frames"] for beat in beats) <= max_total, "Plan too long")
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
            require(record["providerPack"] == concept.split(":", 1)[0] and record["mediaType"] == "image/svg+xml", "Unexpected icon provider")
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
                      f"  icon: ./icons/{filename}", "  width: 112", "  height: 112", "  style.font-size: 24", "}"])
    for edge in plan["edges"]:
        stroke = "#007E87" if edge["id"] == active else "#A8B6C5"
        lines.extend([f'{names[edge["from"]]} -> {names[edge["to"]]}: "{edge["relation"]}" {{',
                      f'  style.stroke: "{stroke}"', "  style.stroke-width: 4", "  style.font-size: 21", "}"])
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


SVG = "{http://www.w3.org/2000/svg}"
NUMBER_LIST = re.compile(r"[0-9eE+.,%\s-]{1,160}")
PATH_DATA = re.compile(r"[MmLlHhVvCcSsQqTtAaZz0-9eE+.,\s-]{1,24000}")
TRANSFORM = re.compile(r"(?:\s*(?:translate|scale|matrix|rotate|skewX|skewY)\([0-9eE+.,\s-]+\)\s*){1,12}")


def route_overlay(svg_file, index):
    """Build a passive overlay from the single highlighted D2 connection.

    Never inject original SVG markup, classes, styles, or arbitrary attributes.
    Preserve the coordinate system of its ancestor groups and SVG viewports.
    The original D2 SVG remains a separate image.
    """
    check_compiled_svg(svg_file)
    root = ET.fromstring(svg_file.read_bytes())
    parents = {child: parent for parent in root.iter() for child in parent}
    matches = []
    for path in root.iter(SVG + "path"):
        if "connection" not in path.get("class", "").split():
            continue
        style = dict((k.strip().lower(), v.strip().lower()) for item in path.get("style", "").split(";")
                     if ":" in item for k, v in [item.split(":", 1)])
        stroke = style.get("stroke", path.get("stroke", "")).lower()
        if stroke == "#007e87":
            matches.append(path)
    require(len(matches) == 1, "Expected exactly one highlighted D2 connection")
    path = matches[0]
    data = path.get("d", "")
    require(PATH_DATA.fullmatch(data) is not None, "Unsupported D2 route geometry")
    ancestors = []
    node = parents[path]
    while node is not root:
        require(node.tag in (SVG + "g", SVG + "svg"), "Unsupported D2 route ancestor")
        ancestors.append(node)
        node = parents[node]

    def attr(name, value, pattern):
        require(pattern.fullmatch(value) is not None, "Unsupported D2 coordinate attribute: " + name)
        return f' {name}="{html.escape(value, quote=True)}"'

    def coordinate_attributes(node, nested_svg=False):
        result = ""
        if nested_svg:
            for name in ("x", "y", "width", "height", "viewBox"):
                if name in node.attrib:
                    result += attr(name, node.attrib[name], NUMBER_LIST)
            if "preserveAspectRatio" in node.attrib:
                result += attr("preserveAspectRatio", node.attrib["preserveAspectRatio"],
                               re.compile(r"(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?:\s+(?:meet|slice))?)"))
        if "transform" in node.attrib:
            result += attr("transform", node.attrib["transform"], TRANSFORM)
        return result

    root_view = attr("viewBox", root.get("viewBox", ""), NUMBER_LIST)
    start = f'<svg class="motion" aria-hidden="true"{root_view}>'
    end = "</svg>"
    # The outer viewport has the same meet behavior as the separate image.
    if "transform" in root.attrib:
        start += "<g" + coordinate_attributes(root) + ">"
        end = "</g>" + end
    for node in reversed(ancestors):
        tag = node.tag.rsplit("}", 1)[-1]
        start += "<" + tag + coordinate_attributes(node, tag == "svg") + ">"
        end = "</" + tag + ">" + end
    if "transform" in path.attrib:
        start += "<g" + coordinate_attributes(path) + ">"
        end = "</g>" + end
    start += (
        f'<path id="route-{index}" d="{html.escape(data, quote=True)}" fill="none" stroke="none"/>'
        f'<circle id="packet-{index}" class="packet" r="7" fill="#007E87" stroke="#FFFFFF" stroke-width="2"/>'
    )
    return start + end


EDITORIAL_MODES = ("overview", "route-flow", "service-focus", "summary")


def validate_editorial(plan, shots):
    require(type(shots) is list and len(shots) == len(plan["beats"]), "Editorial roster mismatch")
    for i, (shot, beat) in enumerate(zip(shots, plan["beats"])):
        fields(shot, ("beat", "edge", "visualMode"))
        require(type(shot["beat"]) is int and shot["beat"] == i and shot["edge"] == beat["edge"], "Editorial beat mismatch")
        require(shot["visualMode"] in EDITORIAL_MODES, "Unknown editorial mode")
    require(shots[0]["visualMode"] == "overview" and shots[-1]["visualMode"] == "summary", "Missing opening or recap")
    return [shot["visualMode"] for shot in shots]


def route_stage_plan(plan, beat):
    """Derive a single-edge close-up from the validated full graph."""
    validate_plan(plan)
    edge = next(edge for edge in plan["edges"] if edge["id"] == beat["edge"])
    nodes = [node for node in plan["nodes"] if node["id"] in (edge["from"], edge["to"])]
    return validate_plan({**plan, "nodes": nodes, "edges": [edge], "beats": [beat]})


def editorial_stage(plan, beat, index, mode, motion):
    nodes = {node["id"]: node["concept"] for node in plan["nodes"]}
    edge = next(edge for edge in plan["edges"] if edge["id"] == beat["edge"])
    def tile(concept):
        # Static artwork belongs to the layout, not HyperFrames timed media.
        # The source bytes and asset receipts remain identical.
        return f'<div class="service-tile"><div class="service-art" style="background-image:url(./icons/{concept.replace(":", "-")}.svg)" aria-hidden="true"></div><strong>{html.escape(LABELS[concept])}</strong></div>'
    heading = plan["title"] if mode == "overview" else "How the pieces fit together" if mode == "summary" else edge["relation"]
    label = {"overview": "THE PROBLEM", "route-flow": "DATA FLOW", "service-focus": "SERVICE FOCUS", "summary": "THE SYSTEM AT A GLANCE"}[mode]
    intro = f'<div class="scene-heading"><div class="editorial-kicker">{index+1:02d} / {len(plan["beats"]):02d} · {label}</div><h2>{html.escape(heading)}</h2></div>'
    filename = f"route-{index}.svg" if mode == "route-flow" else f"stage-{index}.svg"
    diagram = f'<div class="diagram"><img src="./{filename}" alt="">{motion if mode == "route-flow" else ""}</div>'
    if mode in ("route-flow", "overview"):
        return intro + diagram
    if mode == "service-focus":
        return (intro + '<div class="focus-panel">'
                + tile(nodes[edge["from"]]) + '<div class="focus-relation"><span>'
                + html.escape(edge["relation"]) + '</span><div class="focus-track"><div class="focus-packet"></div></div></div>'
                + tile(nodes[edge["to"]]) + '</div>')
    return intro + '<div class="recap-panel"><div class="recap-grid">' + "".join(tile(node["concept"]) for node in plan["nodes"]) + '</div></div>'


def document(plan, spec, overlays=None, editorial=None):
    validate_plan(plan)
    stages = []
    modes = validate_editorial(plan, editorial) if editorial is not None else None
    require(overlays is None or len(overlays) == len(plan["beats"]), "Motion overlay count mismatch")
    for i, beat in enumerate(plan["beats"]):
        hidden = " hidden-stage" if i else ""
        motion = overlays[i] if overlays is not None else ""
        mode = modes[i] if modes else "route-flow"
        visual = editorial_stage(plan, beat, i, mode, motion) if modes else f'<div class="diagram"><img src="./stage-{i}.svg" alt="">{motion}</div>'
        mode_class = " mode-" + mode if modes else ""
        stages.append(f'<section class="stage{hidden}{mode_class}" id="stage-{i}">{visual}<p>{html.escape(beat["caption"])}</p></section>')
    frames = json.dumps([beat["frames"] for beat in plan["beats"]])
    title = html.escape(plan["title"])
    narrated = " narrated" if plan["version"] == 2 else ""
    if modes:
        narrated += " editorial"
    width, height, seconds = spec.width, spec.height, spec.seconds
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width={width}, height={height}">
<script src="./gsap.min.js"></script>
<style>
*{{box-sizing:border-box}}body{{margin:0;overflow:hidden;font-family:Arial,sans-serif}}
#root{{position:relative;width:{width}px;height:{height}px;background:#f8fafc;color:#15283a;overflow:hidden}}
header{{position:absolute;top:4%;left:6%;right:6%}}small{{font-size:25px;letter-spacing:3px;color:#007E87;font-weight:bold}}
h1{{font-size:62px;line-height:1.08;margin:12px 0 0;max-width:98%}}
.stage{{position:absolute;inset:16% 3% 8%}}
.diagram{{position:absolute;inset:0 0 19%}}
.diagram img,.motion{{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}}
.motion{{pointer-events:none}}
.packet{{opacity:0}}
.stage p{{position:absolute;left:4%;right:4%;bottom:3%;font-size:43px;line-height:1.2;font-weight:600;text-align:center;margin:0}}
.narrated .diagram{{bottom:29%}}
.narrated .stage p{{font-size:38px;line-height:1.26}}
.editorial-kicker{{font-size:30px;font-weight:700;letter-spacing:3px;color:#007E87;text-align:center}}
.mode-overview .editorial-kicker{{position:absolute;top:2%;left:0;right:0}}
.mode-overview .diagram{{top:12%;bottom:27%}}
.focus-panel,.recap-panel{{position:absolute;inset:2% 5% 29%;background:#e8f0f3;border-radius:28px;padding:26px;display:flex;align-items:center;justify-content:center;gap:30px}}
.focus-panel .editorial-kicker,.recap-panel .editorial-kicker{{position:absolute;top:5%;left:0;right:0}}
.service-tile{{display:flex;flex-direction:column;align-items:center;gap:22px;min-width:0;text-align:center}}
.service-art{{width:190px;height:190px;background-position:center;background-repeat:no-repeat;background-size:contain}}
.service-tile strong{{font-size:34px}}
.focus-relation{{font-size:34px;font-weight:bold;color:#007E87;text-align:center}}
.recap-grid{{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:48px;padding-top:45px}}
.recap-grid .service-tile .service-art{{width:135px;height:135px}}
.recap-grid .service-tile strong{{font-size:29px}}
@media(max-aspect-ratio:1/1){{.focus-panel{{flex-direction:column;gap:35px;bottom:23%;padding-top:90px}}.focus-panel .service-tile .service-art{{width:240px;height:240px}}.focus-relation{{font-size:40px}}.recap-panel{{bottom:23%}}.recap-grid{{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:50px 35px}}.recap-grid .service-tile .service-art{{width:180px;height:180px}}}}
.editorial header h1{{display:none}}
.editorial .stage{{inset:10% 3% 8%}}
.scene-heading{{position:absolute;top:0;left:4%;right:4%;text-align:left}}
.scene-heading .editorial-kicker{{position:static;text-align:left;font-size:26px}}
.scene-heading h2{{font-size:62px;line-height:1.04;margin:12px 0 0}}
.editorial .diagram{{top:20%;bottom:22%}}
.editorial .mode-overview .diagram{{top:24%;bottom:22%}}
.editorial .focus-panel,.editorial .recap-panel{{inset:22% 5% 22%;padding:24px;gap:48px}}
.editorial .focus-panel .service-art{{width:230px;height:230px}}
.editorial .focus-relation{{display:flex;flex-direction:column;align-items:center;gap:18px}}
.focus-track{{position:relative;width:170px;height:7px;background:#a5b8c2;border-radius:4px}}
.focus-track::after{{content:"";position:absolute;right:-5px;top:-7px;border-top:10px solid transparent;border-bottom:10px solid transparent;border-left:15px solid #007E87}}
.focus-packet{{position:absolute;width:18px;height:18px;top:-5px;left:0;background:#007E87;border:2px solid white;border-radius:50%;opacity:0}}
.editorial .recap-grid{{padding-top:0}}
.editorial .recap-grid .service-art{{width:165px;height:165px}}
@media(max-aspect-ratio:1/1){{
.editorial .stage{{inset:9% 3% 8%}}
.scene-heading h2{{font-size:66px}}
.editorial .diagram{{top:19%;bottom:20%}}
.editorial .mode-overview .diagram{{top:24%;bottom:20%}}
.editorial .focus-panel,.editorial .recap-panel{{inset:20% 5% 20%;gap:24px;padding:22px}}
.editorial .focus-panel .service-art{{width:220px;height:220px}}
.focus-track{{height:120px;width:7px}}
.focus-track::after{{right:-7px;top:auto;bottom:-5px;border-top:15px solid #007E87;border-bottom:0;border-left:10px solid transparent;border-right:10px solid transparent}}
.focus-packet{{left:-5px;top:0}}
.editorial .recap-grid .service-art{{width:200px;height:200px}}
}}
.hidden-stage{{opacity:0}}
.track{{position:absolute;bottom:4%;left:6%;width:88%;height:8px;background:#d9e3eb;border-radius:4px;overflow:hidden}}
#progress{{width:0%;height:100%;background:#007E87}}
@media(max-aspect-ratio:1/1){{h1{{font-size:68px}}.stage{{inset:16% 3% 7%}}.diagram{{bottom:15%}}.stage p{{font-size:48px;bottom:2%}}.narrated .diagram{{bottom:23%}}.narrated .stage p{{font-size:43px}}}}
</style></head><body>
<main id="root" class="{narrated.strip()}" data-composition-id="main" data-start="0" data-duration="{seconds}" data-width="{width}" data-height="{height}">
<header><small>SYSTEMS OF TOMORROW / PRIVATE STUDY</small><h1>{title}</h1></header>
{"".join(stages)}
<div class="track"><div id="progress"></div></div></main>
<script>
const frames={frames};
const motionRequired={str(overlays is not None).lower()};
const modes={json.dumps(modes or ["route-flow"] * len(plan["beats"]))};
const timeline=gsap.timeline({{paused:true}});
let elapsed=0;
frames.forEach((count,i)=>{{
  if(i>0){{
    timeline.set("#stage-"+(i-1),{{opacity:0}},elapsed/30);
    timeline.set("#stage-"+i,{{opacity:1}},elapsed/30);
  }}
  if(modes[i]==="service-focus"){{
    const marker=document.querySelector("#stage-"+i+" .focus-packet");
    if(!marker) throw new Error("Missing focus marker");
    const vertical={str(spec.height > spec.width).lower()};
    const prop=vertical?"top":"left";
    timeline.set(marker,{{opacity:1}},elapsed/30+0.15);
    timeline.fromTo(marker,{{[prop]:"0%"}},{{[prop]:"90%",duration:count/30-0.5,ease:"none",immediateRender:false}},elapsed/30+0.15);
    timeline.set(marker,{{opacity:0}},(elapsed+count)/30-0.1);
  }}
  const path=document.getElementById("route-"+i);
  const marker=document.getElementById("packet-"+i);
  if(motionRequired && modes[i]==="route-flow" && (!path || !marker)) throw new Error("Missing D2 motion overlay");
  if(path && marker){{
    const length=path.getTotalLength();
    if(!(length>0)) throw new Error("Empty D2 motion route");
    const cursor={{distance:0}};
    function move(){{
      const p=path.getPointAtLength(cursor.distance);
      marker.setAttribute("cx",p.x);
      marker.setAttribute("cy",p.y);
    }}
    move();
    timeline.set(marker,{{opacity:1}},elapsed/30+0.15);
    timeline.fromTo(cursor,{{distance:0}},{{distance:length,duration:count/30-0.5,
      ease:"none",immediateRender:false,onUpdate:move}},elapsed/30+0.15);
    timeline.set(marker,{{opacity:0}},(elapsed+count)/30-0.1);
  }}
  elapsed+=count;
}});
timeline.fromTo("#progress",{{width:"0%"}},{{width:"100%",duration:{seconds},ease:"none"}},0);
window.__timelines=window.__timelines||{{}};window.__timelines.main=timeline;
</script></body></html>"""


def render(plan, source, tools, narration=None, editorial=None):
    modes = validate_editorial(plan, editorial) if editorial is not None else None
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
    prefix = "fp060-aws-narrated-preview-" if narration else "fp060-aws-plan-preview-"
    target = Path(tempfile.mkdtemp(prefix=prefix, dir=(ROOT / "tmp").resolve(strict=True)))
    if narration:
        require(narration["frames"] == sum(b["frames"] for b in plan["beats"]), "Narration frame mismatch")
        require(sha(narration["audio"]) == narration["audioSha256"], "Narration bytes changed")
        shutil.copytree(narration["directory"], target / "narration")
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
        overlays = []
        for i, beat in enumerate(plan["beats"]):
            d2file, svg = directory / f"stage-{i}.d2", directory / f"stage-{i}.svg"
            d2file.write_text(d2_source(plan, direction, beat["edge"]), encoding="utf-8")
            run([d2, "--layout=elk", "--bundle=true", d2file, svg], cwd=directory, timeout=120)
            diagrams.append({"sourceSha256": sha(d2file), "svgSha256": sha(svg), "viewBox": check_compiled_svg(svg)})
            overlay = route_overlay(svg, i)
            diagrams[-1]["motionOverlaySha256"] = hashlib.sha256(overlay.encode("utf-8")).hexdigest()
            if modes and modes[i] == "route-flow":
                closeup = route_stage_plan(plan, beat)
                route_source, route_svg = directory / f"route-{i}.d2", directory / f"route-{i}.svg"
                route_source.write_text(d2_source(closeup, direction, beat["edge"]), encoding="utf-8")
                run([d2, "--layout=elk", "--bundle=true", route_source, route_svg], cwd=directory, timeout=120)
                overlay = route_overlay(route_svg, i)
                diagrams[-1]["closeup"] = {"sourceSha256": sha(route_source), "svgSha256": sha(route_svg),
                                            "viewBox": check_compiled_svg(route_svg),
                                            "motionOverlaySha256": hashlib.sha256(overlay.encode("utf-8")).hexdigest()}
            overlays.append(overlay)
        require(len({item["viewBox"] for item in diagrams}) == 1, "Diagram extents changed across beats")
        (directory / "index.html").write_text(document(plan, spec, overlays, editorial), encoding="utf-8")
        shutil.copyfile(gsap, directory / "gsap.min.js")
        rendered = render_reviewed_silent(directory, cli, spec)
        final = directory / "aws-plan-preview.mp4"
        if narration:
            audio = target / "narration" / narration["audio"].name
            require(sha(audio) == narration["audioSha256"], "Retained narration changed")
            run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-n", "-i", rendered["path"],
                 "-i", audio, "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", "-movflags", "+faststart", final])
            probe = verify_video(final, spec, True)
            require(decoded_audio_sha(final) == narration["decodedAudioSha256"], "Decoded narration changed")
            run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", final, "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-"])
        else:
            run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-n", "-i", rendered["path"], "-map", "0:v:0", "-c:v", "copy", final])
            probe = verify_video(final, spec, False)
            require(all(s["codec_type"] != "audio" for s in probe["streams"]), "Unexpected audio")
            run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", final, "-map", "0:v:0", "-f", "null", "-"])
        report = {"orientation": orientation, "assets": receipts, "diagrams": diagrams,
                  "compositionSha256": sha(directory / "index.html"), "videoSha256": sha(final),
                  "renderSeconds": rendered["renderSeconds"], "browserCheckExitCode": rendered["browserCheckExitCode"],
                  "browserCheckLogSha256": rendered["browserCheckLogSha256"], "probe": probe,
                  "editorialApproval": False, "rightsApproval": False, "selectionStatus": "HOLD"}
        if narration:
            report["decodedNarrationSha256"] = narration["decodedAudioSha256"]
        (directory / "report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        # Retain exact inputs, output and browser evidence. No publication.
        shutil.copytree(directory, target / orientation)
        reports.append(report)
    if editorial is not None:
        (target / "editorial-plan.json").write_text(json.dumps(editorial, indent=2) + "\n", encoding="utf-8")
    (target / "plan.json").write_text(json.dumps(plan, indent=2) + "\n", encoding="utf-8")
    (target / "summary.json").write_text(json.dumps({
        "scope": "private narrated diagnostic only; not approved or selectable" if narration else "private silent diagnostic only; not approved or selectable",
        "narration": {key: value for key, value in narration.items() if key not in ("directory", "audio")} if narration else None,
        "sourceCommit": run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture=True).decode().strip(),
        "importManifestSha256": sha(source / "manifest.json"),
        "planSha256": sha(target / "plan.json"), "d2Version": version, "toolVersions": versions,
        "toolLockSha256": sha(tools / "package-lock.json"), "newHostedModelRequests": 0,
        "automaticAIGeneration": False, "editorialPlanSha256": sha(target / "editorial-plan.json") if editorial is not None else None,
        "motionMode": "d2-route-closeup-and-focus-marker" if modes else "d2-route-marker", "editorialApproval": False, "rightsApproval": False,
        "studies": reports,
    }, indent=2) + "\n", encoding="utf-8")
    print(f"FP-060 AWS STRUCTURED PLAN PREVIEW: {target}", flush=True)
    return target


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
