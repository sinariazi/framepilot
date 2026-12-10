#!/usr/bin/env python3
"""Stage pinned upstream artwork for local visual review, never automatic approval.

The checked-in manifest and exact upstream SVG bytes are the only asset source.
Preparation is offline; no network access or Python TLS configuration is needed.
These illustrations remain review candidates, not approved production assets.
"""

import argparse
import hashlib
import html
import json
import os
from pathlib import Path
import re
import tempfile
import xml.etree.ElementTree as ET

from render_adapter import ROOT, require, sha

HERE = Path(__file__).resolve().parent
MANIFEST = HERE / "assets" / "fluent-color-objects-v1.json"
UPSTREAM = "https://github.com/microsoft/fluentui-emoji"
REVISION = "1ffb34c752ecf5d402f04cfb4b392c77f57c54bc"
BUNDLES = tuple(HERE / "assets" / f"fluent-color-objects-part{i}.json" for i in (1, 2))
MAX_BYTES = 512 * 1024
NS = "{http://www.w3.org/2000/svg}"


def git_blob(data):
    return hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()


def load_bundles():
    sources = {}
    for bundle in BUNDLES:
        contents = json.loads(bundle.read_text(encoding="utf-8"))
        require(isinstance(contents, dict), "Invalid artwork bundle")
        require(not sources.keys() & contents.keys(), "Duplicate artwork source")
        sources.update(contents)
    manifest = read_manifest()
    expected = {manifest["licenseFile"]["path"], *(asset["path"] for asset in manifest["assets"])}
    require(set(sources) == expected, "Unexpected bundled source roster")
    return sources


def get_pinned(path, expected, sources):
    require(
        re.fullmatch(r"[a-f0-9]{40}", expected) is not None,
        "Invalid Git blob fingerprint",
    )
    require(
        path == "LICENSE"
        or re.fullmatch(r"assets/[A-Za-z0-9 _-]+/Color/[a-z0-9_]+_color\.svg", path)
        is not None,
        "Unexpected upstream asset path",
    )
    require(path in sources and isinstance(sources[path], str), "Missing bundled artwork")
    data = sources[path].encode("utf-8")
    require(0 < len(data) <= MAX_BYTES, "Invalid asset size")
    require(git_blob(data) == expected, f"Upstream blob mismatch: {path}")
    return data


def verify_svg(data):
    require(
        not re.search(rb"<!DOCTYPE|<!ENTITY|<\?", data, re.IGNORECASE),
        "Unsupported SVG document declaration",
    )
    root = ET.fromstring(data)
    require(root.tag == NS + "svg" and root.get("viewBox") == "0 0 32 32", "Unexpected artwork bounds")
    # Keep vector gradients and filters. Reject script, CSS, HTML, external
    # images and references. Load only as a separate img, not inline markup.
    allowed = {
        "svg", "g", "path", "circle", "ellipse", "rect", "line",
        "polyline", "polygon", "defs", "linearGradient", "radialGradient",
        "stop", "clipPath", "mask", "filter", "feBlend", "feColorMatrix",
        "feComponentTransfer", "feComposite", "feFlood", "feGaussianBlur",
        "feOffset", "feMerge", "feMergeNode", "feFuncR", "feFuncG",
        "feFuncB", "feFuncA", "feMorphology", "feTurbulence",
        "feDisplacementMap", "feDropShadow", "feDiffuseLighting",
        "feSpecularLighting", "feDistantLight", "fePointLight",
        "feSpotLight", "use", "title", "desc",
    }
    identifiers = {element.get("id") for element in root.iter() if element.get("id")}
    for element in root.iter():
        require(element.tag in {NS + tag for tag in allowed}, f"Unsupported SVG element: {element.tag}")
        for key, value in element.attrib.items():
            name = key.rsplit("}", 1)[-1].lower()
            require(not name.startswith("on") and name != "style", "Active SVG attribute")
            require("javascript:" not in value.lower(), "Active SVG URL")
            if name == "href":
                require(value.startswith("#") and value[1:] in identifiers, "External SVG reference")
            for target in re.findall(r"url\(([^)]+)\)", value, re.IGNORECASE):
                require(target.startswith("#") and target[1:] in identifiers, "External SVG URL")
    return root


def read_manifest():
    data = json.loads(MANIFEST.read_text(encoding="utf-8"))
    require(
        data["version"] == 1 and data["pack"] == "fluent-color-objects"
        and data["upstream"] == UPSTREAM and data["revision"] == REVISION
        and data["license"] == "MIT" and data["status"] == "review-candidate",
        "Unexpected source manifest",
    )
    require(data["licenseFile"]["path"] == "LICENSE", "Unexpected license path")
    ids = [asset["id"] for asset in data["assets"]]
    require(len(ids) == len(set(ids)) == 15, "Unexpected asset roster")
    require(all(re.fullmatch(r"fluent:[a-z0-9-]+", identifier) for identifier in ids), "Invalid asset ID")
    return data


def catalog_html(records):
    cards = []
    for record in records:
        identifier = html.escape(record["id"])
        label = html.escape(record["id"].split(":", 1)[1].replace("-", " ").title())
        category = html.escape(record["category"])
        file = html.escape(record["file"], quote=True)
        cards.append(
            f'<article><div class="art"><img src="{file}" alt="{label}"></div>'
            f'<h2>{label}</h2><p>{category} · {identifier}</p></article>'
        )
    return """<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline';">
<title>FramePilot | Object artwork review</title>
<style>
*{box-sizing:border-box}body{margin:0;padding:40px;background:#101b2c;color:#ecf2f6;font-family:Arial,sans-serif}
main{max-width:1280px;margin:auto}h1{font-size:36px;margin:0 0 12px}p{color:#bdcedb;line-height:1.5}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:18px;margin:28px 0}
article{background:#1b2c40;border:1px solid #375268;border-radius:12px;padding:16px}
.art{display:grid;place-items:center;height:190px;background:linear-gradient(145deg,#fff,#e3edf3);border-radius:8px}
.art img{width:156px;height:156px;object-fit:contain}h2{font-size:19px;margin:16px 0 4px}article p{font-size:12px;margin:0}
a{color:#9edce4}
</style></head><body><main>
<h1>Full-color object artwork</h1>
<p>Microsoft Fluent Emoji · MIT · pinned upstream source. These assets are review candidates for conceptual inserts, not formal architecture symbols or approved channel artwork.</p>
<div class="grid">""" + "\n".join(cards) + """</div>
<p>Review readability, visual style, recognizable shape and suitability at large video sizes. Keep visual styles consistent within a scene. See the accompanying manifest and original license notice.</p>
</main></body></html>
"""


def prepare():
    data = read_manifest()
    sources = load_bundles()
    license_file = data["licenseFile"]
    license_bytes = get_pinned(license_file["path"], license_file["gitBlobSha"], sources)
    require(b"MIT License" in license_bytes and b"Microsoft Corporation" in license_bytes, "Unexpected license")
    verified = []
    for item in data["assets"]:
        content = get_pinned(item["path"], item["gitBlobSha"], sources)
        verify_svg(content)
        verified.append((item, content))
    tmp = (ROOT / "tmp").resolve(strict=True)
    target = Path(tempfile.mkdtemp(prefix="fp060-object-library-", dir=tmp))
    assets = target / "objects"
    assets.mkdir(mode=0o700)
    (target / "LICENSE.txt").write_bytes(license_bytes)
    records = []
    for item, content in verified:
        filename = item["id"].split(":", 1)[1] + ".svg"
        path = assets / filename
        with path.open("xb") as stream:
            stream.write(content)
        records.append({
            **item,
            "file": "objects/" + filename,
            "sha256": sha(path),
            "mediaType": "image/svg+xml",
            "license": data["license"],
            "status": "review-candidate",
        })
    output = {
        "version": 1,
        "pack": data["pack"],
        "upstream": UPSTREAM,
        "revision": REVISION,
        "sourceManifestSha256": sha(MANIFEST),
        "sourceBundleSha256": {bundle.name: sha(bundle) for bundle in BUNDLES},
        "networkRequests": 0,
        "license": data["license"],
        "licenseSha256": sha(target / "LICENSE.txt"),
        "editorialApproval": False,
        "newHostedModelRequests": 0,
        "assets": records,
    }
    (target / "manifest.json").write_text(json.dumps(output, indent=2) + "\n", encoding="utf-8")
    (target / "index.html").write_text(catalog_html(records), encoding="utf-8")
    print(f"FP-060 OBJECT LIBRARY PREPARED: {target}", flush=True)
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--download-pinned-artwork", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--prepare-local-artwork", action="store_true", help="Prepare the bundled artwork without network access")
    parser.parse_args()
    os.umask(0o077)
    prepare()


if __name__ == "__main__":
    main()
