#!/usr/bin/env python3
"""Evaluate existing D2/ELK automatic layout using local licensed symbols.

This produces reviewed static SVG candidates, not a video renderer, a new
diagram layout engine, or a mechanism to execute model-generated D2 files.
"""

import hashlib
import json
import os
from pathlib import Path
import shutil
import tempfile
import xml.etree.ElementTree as ET

from architecture_study import load_pack
from render_adapter import ROOT, require, run, sha


def diagram_source(direction):
    require(direction in ("right", "down"), "Unsupported diagram direction")
    return f"""direction: {direction}
client: Client {{
  icon: ./icons/device-desktop.svg
}}
application: Application system {{
  style.stroke-dash: 5
  balancer: Load balancer {{
    icon: ./icons/load-balancer.svg
  }}
  api_a: API replica 1 {{
    icon: ./icons/server.svg
  }}
  api_b: API replica 2 {{
    icon: ./icons/server.svg
  }}
  database: Shared database {{
    shape: cylinder
  }}
  balancer -> api_a: route
  balancer -> api_b: route
  api_a -> database: query
  api_b -> database: query
}}
client -> application.balancer: HTTPS
"""


def main():
    os.umask(0o077)
    d2 = shutil.which("d2")
    require(d2 is not None, "Install the free D2 CLI first (brew install d2)")
    pack, assets = load_pack()
    target = Path(tempfile.mkdtemp(prefix="fp060-d2-layout-", dir=(ROOT / "tmp").resolve(strict=True)))
    # D2 does not need access to the project, private model credentials or media.
    # This external working directory is not an enforceable sandbox.
    staging = Path(tempfile.mkdtemp(prefix="fp060-d2-tools-"))
    home = staging / "home"
    home.mkdir(mode=0o700)
    original_home = os.environ.get("HOME")
    os.environ["HOME"] = str(home)
    try:
        version = run([d2, "--version"], cwd=staging, capture=True, timeout=30).decode().strip()
        require(bool(version), "Missing D2 version")
        icons = staging / "icons"
        icons.mkdir(mode=0o700)
        for name in ("device-desktop", "load-balancer", "server"):
            path = icons / (name + ".svg")
            path.write_text(assets[name]["svg"], encoding="utf-8")
        (staging / "TABLER-LICENSE.txt").write_text(pack["licenseText"], encoding="utf-8")
        records = []
        for orientation, direction in (("landscape", "right"), ("portrait", "down")):
            source = staging / (orientation + ".d2")
            svg = staging / (orientation + ".svg")
            source.write_text(diagram_source(direction), encoding="utf-8")
            run([d2, "--layout=elk", "--bundle=true", source, svg], cwd=staging, timeout=120)
            data = svg.read_bytes()
            require(0 < len(data) <= 16 * 1024 * 1024, "Unexpected D2 SVG size")
            root = ET.fromstring(data)
            require(root.tag == "{http://www.w3.org/2000/svg}svg", "D2 did not produce SVG")
            for element in root.iter():
                require(element.tag.rsplit("}", 1)[-1] not in ("script", "foreignObject"), "Active SVG element")
                for key, value in element.attrib.items():
                    name = key.rsplit("}", 1)[-1].lower()
                    require(not name.startswith("on"), "Active SVG attribute")
                    if name == "href":
                        require(value.startswith(("#", "data:image/")), "Unbundled SVG reference")
            shutil.copyfile(source, target / source.name)
            shutil.copyfile(svg, target / svg.name)
            records.append({
                "orientation": orientation,
                "direction": direction,
                "sourceSha256": sha(source),
                "svgSha256": hashlib.sha256(data).hexdigest(),
                "viewBox": root.get("viewBox"),
            })
        shutil.copytree(icons, target / "icons")
        shutil.copyfile(staging / "TABLER-LICENSE.txt", target / "TABLER-LICENSE.txt")
        (target / "manifest.json").write_text(json.dumps({
            "scope": "private static auto-layout evaluation, NOT approved",
            "backend": "d2",
            "layout": "elk",
            "version": version,
            "upstreamTablerRef": pack["ref"],
            "newHostedModelRequests": 0,
            "editorialApproval": False,
            "diagrams": records,
        }, indent=2) + "\n", encoding="utf-8")
        print(f"FP-060 D2 AUTO-LAYOUT PREPARED: {target}", flush=True)
    finally:
        if original_home is None:
            os.environ.pop("HOME", None)
        else:
            os.environ["HOME"] = original_home
        shutil.rmtree(staging)


if __name__ == "__main__":
    main()
