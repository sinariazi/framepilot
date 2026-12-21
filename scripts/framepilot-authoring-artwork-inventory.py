#!/usr/bin/env python3
"""Read-only inventory of existing artwork sources, not a rights approval."""
import hashlib
import json
from pathlib import Path
import sys
import runpy
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "packages/video/python"))
from framepilot_video.official_index import (
    validate_standard_catalog, STANDARD_CATALOG_SHA, group_records, reference_shortlist,
)
from framepilot_video.artwork import LABELS
from framepilot_video.registry import load_registry, registry_digest

PREVIEW = ROOT / "local-assets/standard-architecture-preview"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError("Unexpected preview redirect")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def inventory():
    bundled = {"status": "unavailable", "assets": []}
    try:
        assets = load_registry()
        bundled = {
            "status": "verified-source",
            "registrySha256": registry_digest(assets),
            "assets": [assets[key].metadata() for key in sorted(assets)],
            "editorialApproval": "not established by source inventory",
        }
    except (OSError, ValueError, RuntimeError) as error:
        bundled["reason"] = type(error).__name__

    contextual = {"status": "unavailable", "assets": []}
    try:
        contextual = runpy.run_path(str(ROOT / "scripts/verify-contextual-artwork.py"))["verified_contextual"]()
    except (OSError, ValueError, RuntimeError, KeyError) as error:
        contextual["reason"] = type(error).__name__

    vendor = {"status": "unavailable", "assets": [], "families": [], "referenceShortlist": {}}
    try:
        source = validate_standard_catalog()
        records = source["assets"]
        families = group_records(records)
        # Keep source identity, semantic labels, provenance and approval state.
        # Do not export the local filesystem paths, SVG bytes or private files.
        keys = (
            "id", "providerPack", "nameFromSource", "categoryFromSource",
            "sourceMember", "sourcePage", "termsPage", "mediaType", "sha256",
            "selectionStatus", "editorialApproval", "rightsApproval",
        )
        vendor = {
            "status": "verified-source",
            "catalogSha256": STANDARD_CATALOG_SHA,
            "assets": [{key: item[key] for key in keys if key in item} for item in records],
            "families": families,
            "referenceShortlist": reference_shortlist(families, records),
        }
    except (OSError, ValueError, RuntimeError) as error:
        vendor["reason"] = type(error).__name__

    preview = {"status": "unavailable", "assets": []}
    try:
        receipt = json.loads((PREVIEW / "receipt.json").read_text())
        if vendor["status"] != "verified-source" or receipt["catalogSha256"] != STANDARD_CATALOG_SHA:
            raise RuntimeError("Unverified source catalog")
        expected = set(LABELS) - {"generic:client"}
        if (len(receipt["assets"]) != len(expected)
                or {item["concept"] for item in receipt["assets"]} != expected):
            raise RuntimeError("Unexpected preview roster")
        output = []
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
        source_digests = {item["id"]: item["sha256"] for item in vendor["assets"]}
        for item in receipt["assets"]:
            concept = item["concept"]
            filename = concept.replace(":", "-") + ".svg"
            local = PREVIEW / "icons" / filename
            if (not local.is_file() or local.is_symlink()
                    or sha(local.read_bytes()) != item["sha256"]
                    or source_digests.get(item["id"]) != item["sha256"]
                    or item["selectionStatus"] != "HOLD"
                    or item["editorialApproval"] is not False
                    or item["rightsApproval"] is not False):
                raise RuntimeError("Preview receipt mismatch")
            served = False
            try:
                with opener.open("http://127.0.0.1:3000/icons/" + filename, timeout=3) as response:
                    served = (response.status == 200 and
                              response.headers.get_content_type() == "image/svg+xml" and
                              sha(response.read(4 * 1024 * 1024 + 1)) == item["sha256"])
            except OSError:
                pass
            output.append({**item, "previewExactBytes": served})
        preview = {"status": "local-source-verified", "assets": output}
    except (OSError, ValueError, RuntimeError, KeyError) as error:
        preview["reason"] = type(error).__name__

    return {
        "summary": {
            "bundledSourceCount": len(bundled["assets"]),
            "bundledStatus": bundled["status"],
            "vendorSourceCount": len(vendor["assets"]),
            "vendorStatus": vendor["status"],
            "stagedConceptCount": len(preview["assets"]),
            "workingPreviewConceptCount": sum(item["previewExactBytes"] for item in preview["assets"]),
            "rightsAndEditorialApproval": "must be established separately",
        },
        "standardConceptVocabulary": {
            key: value for key, value in LABELS.items() if key != "generic:client"
        },
        "bundled": bundled,
        "contextual": contextual,
        "vendor": vendor,
        "preview": preview,
        "note": "Catalog membership does not establish compatibility, selection rights, or publication approval.",
    }


if __name__ == "__main__":
    print(json.dumps(inventory(), ensure_ascii=False))
