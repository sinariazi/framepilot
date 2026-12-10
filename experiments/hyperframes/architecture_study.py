#!/usr/bin/env python3
"""Private architecture design study with pinned upstream Tabler artwork."""

import argparse
import json
import os
from pathlib import Path
import shutil
import tempfile

from render_adapter import ROOT, RenderSpec, read_json, render_reviewed_silent, require, run, sha, verify_video

HERE = Path(__file__).resolve().parent
from _production import load

_tabler = load("tabler")
PACK = _tabler.PACK
load_pack = _tabler.load_pack
TEMPLATE = HERE / "studies" / "architecture.html"
NODES = (
    ("client", "Client", "device-desktop"),
    ("balancer", "Load balancer", "load-balancer"),
    ("api-a", "API replica 1", "server"),
    ("api-b", "API replica 2", "server"),
    ("database", "Database", "database"),
)
SPECS = {
    "landscape": RenderSpec(1920, 1080, 360),
    "portrait": RenderSpec(1080, 1920, 360),
}


def diagram(orientation, assets):
    # Explicit authored layout for this study, not a general diagram engine.
    if orientation == "landscape":
        positions = [(190, 560), (630, 560), (1060, 390), (1060, 730), (1580, 560)]
        boundary = (440, 225, 1380, 675)
        edges = [
            ("entry", "M302 560H518", 405, 535, "HTTPS"),
            ("a", "M742 560H830V390H948", 875, 365, "route"),
            ("b", "M742 560H830V730H948", 875, 775, "route"),
            ("db-a", "M1172 390H1320V560H1468", 1260, 365, "query"),
            ("db-b", "M1172 730H1320V560H1468", 1260, 775, "query"),
        ]
        x, title_y, caption_y, title_size = 100, 145, 992, 76
        center = 960
    else:
        positions = [(540, 410), (540, 760), (270, 1130), (810, 1130), (540, 1510)]
        boundary = (78, 570, 924, 1070)
        edges = [
            ("entry", "M540 502V668", 650, 596, "HTTPS"),
            ("a", "M540 852V940H270V1038", 360, 915, "route"),
            ("b", "M540 852V940H810V1038", 720, 915, "route"),
            ("db-a", "M270 1222V1330H540V1418", 360, 1305, "query"),
            ("db-b", "M810 1222V1330H540V1418", 720, 1305, "query"),
        ]
        x, title_y, caption_y, title_size = 75, 158, 1770, 72
        center = 540
    bx, by, bw, bh = boundary
    parts = [
        f'<text x="{x}" y="{title_y - 78}" fill="#8be2e4" font-size="26" font-weight="700" letter-spacing="3">SYSTEMS OF TOMORROW / ARCHITECTURE</text>',
        f'<text x="{x}" y="{title_y}" fill="#eef8fa" font-size="{title_size}" font-weight="700">Load balancing</text>',
        f'<text x="{x}" y="{title_y + 52}" fill="#bed7e2" font-size="36">Two API replicas · one shared database</text>',
        f'<rect class="boundary" x="{bx}" y="{by}" width="{bw}" height="{bh}" rx="22" />',
        f'<text x="{bx + 24}" y="{by + 46}" fill="#c4dbe6" font-size="29" font-weight="700">Application system</text>',
    ]
    for name, path, lx, ly, label in edges:
        parts.append(f'<path class="edge" d="{path}" marker-end="url(#arrow)" />')
        parts.append(f'<path id="flow-{name}" class="flow" d="{path}" pathLength="1" />')
        parts.append(f'<text class="route-label" x="{lx}" y="{ly}">{label}</text>')
    for (identifier, label, icon), (nx, ny) in zip(NODES, positions):
        # Original upstream SVG is embedded unchanged; currentColor inherits
        # the channel color. The transform enlarges the standard 24-unit icon.
        markup = assets[icon]["svg"]
        parts.append(
            f'<g class="node" id="{identifier}" transform="translate({nx} {ny})">'
            '<rect x="-112" y="-92" width="224" height="184" rx="18" />'
            f'<g transform="translate(-60 -75) scale(5)">{markup}</g>'
            f'<text y="67">{label}</text></g>'
        )
    for identifier, label in (
        ("a", "Example: request A → replica 1"),
        ("b", "Example: request B → replica 2"),
        ("c", "Both replicas use the same database."),
    ):
        parts.append(f'<text id="caption-{identifier}" class="caption" x="{center}" y="{caption_y}">{label}</text>')
    return "\n".join(parts)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tools", type=Path, required=True)
    args = parser.parse_args()
    os.umask(0o077)
    tools = args.tools.resolve(strict=True)
    require(ROOT != tools and ROOT not in tools.parents, "External tools required")
    require(Path(os.environ.get("HOME", "")).resolve() == (tools / "home").resolve(), "Private tool HOME required")
    modules = tools / "node_modules"
    cli = modules / ".bin" / "hyperframes"
    gsap = modules / "gsap" / "dist" / "gsap.min.js"
    versions = {name: read_json(modules / name / "package.json")["version"] for name in ("hyperframes", "gsap")}
    require(versions == {"hyperframes": "0.10.25", "gsap": "3.14.2"}, "Unexpected tooling versions")
    pack, assets = load_pack()
    tmp = (ROOT / "tmp").resolve(strict=True)
    target = Path(tempfile.mkdtemp(prefix="fp060-architecture-study-", dir=tmp))
    staging = Path(tempfile.mkdtemp(prefix="architecture-", dir=tools))
    print(f"Architecture study target: {target}", flush=True)
    run([cli, "telemetry", "disable"], cwd=tools)
    reports = []
    for orientation, spec in SPECS.items():
        directory = staging / orientation
        directory.mkdir(mode=0o700)
        document = TEMPLATE.read_text(encoding="utf-8")
        for marker, value in (("__WIDTH__", str(spec.width)), ("__HEIGHT__", str(spec.height)), ("__DIAGRAM__", diagram(orientation, assets))):
            require(marker in document, f"Missing template marker: {marker}")
            document = document.replace(marker, value)
        (directory / "index.html").write_text(document, encoding="utf-8")
        (directory / "TABLER-LICENSE.txt").write_text(pack["licenseText"], encoding="utf-8")
        shutil.copyfile(gsap, directory / "gsap.min.js")
        rendered = render_reviewed_silent(directory, cli, spec)
        final = directory / "architecture-study.mp4"
        run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-n", "-i", rendered["path"], "-map", "0:v:0", "-c:v", "copy", final])
        probe = verify_video(final, spec, False)
        require(all(s["codec_type"] != "audio" for s in probe["streams"]), "Unexpected audio")
        run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", final, "-map", "0:v:0", "-f", "null", "-"])
        report = {
            "scope": "private authored silent architecture study, NOT approved",
            "orientation": orientation,
            "newHostedModelRequests": 0,
            "editorialApproval": False,
            "packSha256": sha(PACK),
            "upstreamRef": pack["ref"],
            "assetIds": sorted({assets[icon]["id"] for _, _, icon in NODES}),
            "compositionSha256": sha(directory / "index.html"),
            "gsapSha256": sha(directory / "gsap.min.js"),
            "videoSha256": sha(final),
            "renderSeconds": rendered["renderSeconds"],
            "browserCheckExitCode": rendered["browserCheckExitCode"],
            "browserCheckLogSha256": rendered["browserCheckLogSha256"],
            "probe": probe,
        }
        (directory / "study-report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        shutil.copytree(directory, target / orientation)
        reports.append(report)
    (target / "summary.json").write_text(json.dumps({
        "versions": versions,
        "sourceCommit": run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture=True).decode().strip(),
        "toolLockSha256": sha(tools / "package-lock.json"),
        "studies": reports,
    }, indent=2) + "\n", encoding="utf-8")
    print(f"FP-060 ARCHITECTURE STUDIES RENDERED: {target}")


if __name__ == "__main__":
    main()
