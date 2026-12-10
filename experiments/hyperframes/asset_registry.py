#!/usr/bin/env python3
"""Offline, approved-only asset selection for private composition experiments.

The caller supplies a trusted operator review, never a model-generated review.
This is a small data catalog, not an animation or layout engine. No production
approval, authenticated review service, arbitrary code execution or rendering.
"""

import argparse
from dataclasses import dataclass
import hashlib
import html
import json
import os
from pathlib import Path
import tempfile

from architecture_study import load_pack
from prepare_object_library import get_pinned, load_bundles, read_manifest, verify_svg
from render_adapter import ROOT, require


@dataclass(frozen=True)
class Asset:
    id: str
    category: str
    concept: str
    purpose: str
    style: str
    upstream: str
    revision: str
    source_path: str
    blob_sha: str
    content: bytes
    license_notice: bytes

    def metadata(self):
        return {
            "id": self.id,
            "category": self.category,
            "concept": self.concept,
            "purpose": self.purpose,
            "style": self.style,
            "source": self.upstream,
            "revision": self.revision,
            "sourcePath": self.source_path,
            "gitBlobSha": self.blob_sha,
            "sha256": digest(self.content),
            "license": "MIT",
            "licenseSha256": digest(self.license_notice),
            "mediaType": "image/svg+xml",
        }


def digest(data):
    return hashlib.sha256(data).hexdigest()


def canonical(data):
    return json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


# Deliberately narrow semantic vocabulary. A list icon is not automatically
# a message broker, a box is not a Kubernetes product, and an API icon is
# not automatically an API gateway. No fuzzy substitute for a missing object.
TABLER_CONCEPTS = {
    "device-desktop": "desktop-client",
    "world": "internet",
    "router": "router",
    "server": "server",
    "database": "database",
    "cloud": "generic-cloud",
    "network": "network",
    "shield-lock": "security",
    "api": "api",
    "box": "generic-container",
    "cpu": "processor",
    "list": "ordered-list",
    "arrows-split": "branching-route",
    "activity": "activity-monitoring",
    "load-balancer": "load-balancer",
}


class SelectionHold(RuntimeError):
    """No reviewed asset matches; stop rather than invent artwork."""


def load_registry():
    tabler, icons = load_pack()
    assets = {}
    require(set(icons) == set(TABLER_CONCEPTS), "Unexpected architecture roster")
    for name, item in icons.items():
        asset = Asset(
            item["id"], item["category"], TABLER_CONCEPTS[name],
            "architecture", "tabler-outline", tabler["upstream"], tabler["ref"],
            item["sourcePath"], item["gitBlobSha"], item["svg"].encode("utf-8"),
            tabler["licenseText"].encode("utf-8"),
        )
        assets[asset.id] = asset
    fluent = read_manifest()
    sources = load_bundles()
    license_file = fluent["licenseFile"]
    notice = get_pinned(license_file["path"], license_file["gitBlobSha"], sources)
    require(b"MIT License" in notice and b"Microsoft Corporation" in notice, "Unexpected Fluent license")
    for item in fluent["assets"]:
        content = get_pinned(item["path"], item["gitBlobSha"], sources)
        verify_svg(content)
        asset = Asset(
            item["id"], item["category"], item["id"].split(":", 1)[1],
            "conceptual-insert", "fluent-color", fluent["upstream"], fluent["revision"],
            item["path"], item["gitBlobSha"], content, notice,
        )
        require(asset.id not in assets, "Duplicate asset ID")
        assets[asset.id] = asset
    require(len(assets) == 30, "Incomplete registry")
    return assets


def registry_digest(assets):
    return digest(canonical([assets[identifier].metadata() for identifier in sorted(assets)]))


def review_template(assets):
    return {
        "version": 1,
        "registrySha256": registry_digest(assets),
        "decisions": [
            {
                "id": identifier,
                "sha256": digest(assets[identifier].content),
                "purpose": assets[identifier].purpose,
                "style": assets[identifier].style,
                "decision": "pending",
            }
            for identifier in sorted(assets)
        ],
    }


def approved_ids(assets, operator_review):
    require(type(operator_review) is dict and set(operator_review) == {"version", "registrySha256", "decisions"}, "Invalid operator review")
    require(type(operator_review["version"]) is int and operator_review["version"] == 1, "Unsupported review version")
    require(operator_review["registrySha256"] == registry_digest(assets), "Stale asset review")
    require(type(operator_review["decisions"]) is list, "Invalid review decisions")
    approved = set()
    seen = set()
    for entry in operator_review["decisions"]:
        require(type(entry) is dict and set(entry) == {"id", "sha256", "purpose", "style", "decision"}, "Invalid review entry")
        identifier = entry["id"]
        require(type(identifier) is str and identifier in assets and identifier not in seen, "Unknown or duplicate reviewed asset")
        seen.add(identifier)
        asset = assets[identifier]
        require(
            entry["sha256"] == digest(asset.content)
            and entry["purpose"] == asset.purpose
            and entry["style"] == asset.style,
            "Review does not match exact artwork or intended use",
        )
        require(entry["decision"] in ("pending", "approved", "rejected"), "Invalid review decision")
        if entry["decision"] == "approved":
            approved.add(identifier)
    require(seen == set(assets), "Incomplete operator review")
    return frozenset(approved)


def approved_catalog(assets, operator_review, purpose, style):
    """Metadata only for model context; no paths, SVG markup or review authority."""
    approved = approved_ids(assets, operator_review)
    return [
        {key: value for key, value in assets[identifier].metadata().items()
         if key in ("id", "category", "concept", "purpose", "style", "sha256")}
        for identifier in sorted(approved)
        if assets[identifier].purpose == purpose and assets[identifier].style == style
    ]


def resolve_asset(assets, operator_review, *, asset_id, concept, purpose, style):
    """Resolve an exact model-proposed ID against a trusted scene policy."""
    approved = approved_ids(assets, operator_review)
    if type(asset_id) is not str or asset_id not in approved:
        raise SelectionHold("Asset is missing or not approved")
    asset = assets[asset_id]
    if (asset.concept, asset.purpose, asset.style) != (concept, purpose, style):
        raise SelectionHold("Asset meaning, purpose or style does not match")
    return asset


def gallery(assets):
    sections = []
    for purpose, title in (
        ("architecture", "Architecture symbols — Tabler"),
        ("conceptual-insert", "Full-color conceptual objects — Microsoft Fluent"),
    ):
        cards = []
        for asset in sorted(assets.values(), key=lambda value: value.id):
            if asset.purpose != purpose:
                continue
            safe_id = html.escape(asset.id)
            concept = html.escape(asset.concept)
            filename = asset.id.replace(":", "-") + ".svg"
            cards.append(
                f'<article><div class="art"><img src="assets/{filename}" alt="{concept}"></div>'
                f'<h3>{concept.replace("-", " ").title()}</h3>'
                f'<p>{safe_id}</p><p>{html.escape(asset.category)} · pending review</p></article>'
            )
        sections.append(f"<h2>{title}</h2><section>{''.join(cards)}</section>")
    return """<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline';">
<title>FramePilot | Asset review</title>
<style>
*{box-sizing:border-box}body{margin:0;padding:32px;background:#101b2c;color:#ecf2f6;font-family:Arial,sans-serif}
main{max-width:1450px;margin:auto}h1{font-size:36px;margin:0 0 12px}h2{font-size:25px;margin-top:38px}p{color:#bdcedb;line-height:1.5}
section{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:16px}
article{background:#1b2c40;border:1px solid #375268;border-radius:12px;padding:14px}
.art{display:grid;place-items:center;height:190px;background:#f1f5f9;border-radius:8px}
.art img{width:152px;height:152px;object-fit:contain}h3{font-size:18px;margin:12px 0 4px}article p{font-size:12px;margin:0}
</style></head><body><main><h1>FramePilot · curated asset review</h1>
<p>30 source-verified objects. Technical integrity does not imply editorial approval. Review the two styles separately; these are not complete documentary scenes. Every item starts pending.</p>
""" + "\n".join(sections) + """<p>See registry.json for exact provenance, license notices and fingerprints. The separate operator review template is intentionally unapproved. No selection is authorized by opening this gallery.</p>
</main></body></html>
"""


def prepare():
    assets = load_registry()
    review = review_template(assets)
    require(not approved_ids(assets, review), "Default review must not approve assets")
    target = Path(tempfile.mkdtemp(prefix="fp060-asset-registry-", dir=(ROOT / "tmp").resolve(strict=True)))
    (target / "assets").mkdir(mode=0o700)
    for identifier, asset in sorted(assets.items()):
        (target / "assets" / (identifier.replace(":", "-") + ".svg")).write_bytes(asset.content)
    for style in sorted({asset.style for asset in assets.values()}):
        asset = next(asset for asset in assets.values() if asset.style == style)
        (target / (style + "-LICENSE.txt")).write_bytes(asset.license_notice)
    manifest = {
        "version": 1,
        "registrySha256": registry_digest(assets),
        "scope": "private asset review; no automatic composition or publication approval",
        "assets": [assets[identifier].metadata() for identifier in sorted(assets)],
        "approvedAssetCount": 0,
        "networkRequests": 0,
        "newHostedModelRequests": 0,
    }
    for name, value in (("registry.json", manifest), ("operator-review-template.json", review)):
        (target / name).write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")
    (target / "index.html").write_text(gallery(assets), encoding="utf-8")
    print(f"FP-060 ASSET REGISTRY PREPARED: {target}", flush=True)
    print("30 verified source assets; 0 editorial approvals; selection HOLD.", flush=True)
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    os.umask(0o077)
    prepare()


if __name__ == "__main__":
    main()
