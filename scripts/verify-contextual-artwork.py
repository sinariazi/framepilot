#!/usr/bin/env python3
"""Verify the exact original FramePilot artwork bytes, independently of legacy packs."""
import hashlib
import json
from pathlib import Path
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]

def verified_contextual():
    catalog = json.loads((ROOT / "packages/schemas/src/contextual-artwork-v1.json").read_text())
    sources = json.loads((ROOT / "packages/video/src/contextual-artwork-v1.json").read_text())
    assets = catalog["assets"]
    if catalog["version"] != 1 or len(assets) != len(sources) or len({a["id"] for a in assets}) != len(assets):
        raise ValueError("Unexpected contextual artwork roster")
    for item in assets:
        svg = sources[item["id"]]
        if (not item["id"].startswith("contextual:") or item["style"] != "framepilot-contextual-v1"
                or item["license"] != "MIT" or hashlib.sha256(svg.encode()).hexdigest() != item["sha256"]):
            raise ValueError("Contextual artwork identity mismatch")
        root = ET.fromstring(svg)
        if root.tag != "{http://www.w3.org/2000/svg}svg" or root.get("viewBox") != "0 0 160 160":
            raise ValueError("Unexpected illustration geometry")
        for el in root.iter():
            if el.tag.rsplit("}", 1)[-1] not in {"svg", "path", "rect", "ellipse"} or any(
                k.startswith("on") or "href" in k or "url(" in v.lower()
                for k, v in el.attrib.items()
            ):
                raise ValueError("Unsupported SVG content")
    return {"status": "verified-source", "assets": assets}

if __name__ == "__main__":
    print(f"Verified {len(verified_contextual()['assets'])} exact original artwork identities (MIT).")
