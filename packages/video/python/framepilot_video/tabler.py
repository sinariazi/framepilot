"""Exact source-backed Tabler architecture symbols and license."""
import hashlib
from pathlib import Path
import xml.etree.ElementTree as ET

from .runtime import read_json, require

PACK = Path(__file__).with_name("assets") / "tabler-architecture-v1.json"
NS = "{http://www.w3.org/2000/svg}"


def load_pack(path=PACK):
    pack = read_json(path)
    require(
        pack["version"] == 1
        and pack["pack"] == "tabler-architecture"
        and pack["ref"] == "v3.34.1"
        and pack["upstream"] == "https://github.com/tabler/tabler-icons"
        and pack["license"] == "MIT"
        and "Copyright (c) 2020-2024" in pack["licenseText"],
        "Unexpected artwork source or license",
    )
    assets = {}
    for entry in pack["assets"]:
        identifier = entry["id"]
        require(identifier.startswith("tabler:"), "Unexpected asset identity")
        name = identifier.split(":", 1)[1]
        require(name not in assets and entry["sourcePath"] == f"icons/outline/{name}.svg", "Invalid asset identity")
        source = entry["svg"].encode("utf-8")
        blob = hashlib.sha1(f"blob {len(source)}\0".encode() + source).hexdigest()
        require(blob == entry["gitBlobSha"], f"Upstream blob mismatch: {name}")
        root = ET.fromstring(source)
        require(root.tag == NS + "svg" and root.get("viewBox") == "0 0 24 24", "Unexpected SVG bounds")
        require(
            all(element.tag in {NS + tag for tag in ("svg", "path", "circle", "rect", "line", "polyline", "polygon", "ellipse", "g")} for element in root.iter()),
            "Unexpected SVG element",
        )
        for element in root.iter():
            require(
                all(not key.lower().startswith("on") and "href" not in key.lower() and key != "style" for key in element.attrib)
                and all("url(" not in value.lower() and "javascript:" not in value.lower() for value in element.attrib.values()),
                "Unexpected active or external SVG content",
            )
        assets[name] = entry
    require(len(assets) == 15 and {"device-desktop", "load-balancer", "server", "database"} <= set(assets), "Incomplete curated pack")
    return pack, assets
