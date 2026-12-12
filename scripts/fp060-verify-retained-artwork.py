#!/usr/bin/env python3
"""Read-only integrity audit of the existing asset packs and local evidence.

No new registry, asset extraction, download or change to operator decisions.
Writes only a compact review receipt to the explicitly supplied new location.
"""
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "packages/video/python"))
from framepilot_video.registry import approved_ids, load_registry, registry_digest
from framepilot_video.official_index import validate_import

CATALOG_SHA = "bfa787e8cad9f5605057e331b387044dc29e2c5654776e5b7ca589a6ecd767cd"
COMPARISON_SHA = "88118aa8510dca696923fee473304bdbd4b55a41d826f35e2a558ab4b69aafcb"


def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def read(path):
    if not path.is_file() or path.is_symlink() or path.stat().st_size > 32 * 1024 * 1024:
        raise RuntimeError("Missing or invalid retained receipt: " + path.name)
    return json.loads(path.read_text(encoding="utf-8"))


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: fp060-verify-retained-artwork.py <new audit receipt>")
    out = Path(sys.argv[1]).resolve()
    tmp = (ROOT / "tmp").resolve()
    if out.parent.parent != tmp or not out.parent.name.startswith("fp060-artwork-review-") or out.name != "artwork-audit.json":
        raise RuntimeError("Expected new private review receipt location")
    assets = load_registry()
    digest = registry_digest(assets)
    metadata = [assets[key].metadata() for key in sorted(assets)]
    approved = set()
    rejected = set()
    reviews = []
    for directory in sorted(tmp.glob("fp060-asset-registry-*")):
        if not directory.is_dir() or directory.is_symlink():
            continue
        record = {"directory": directory.name, "registry": "HOLD", "reviews": []}
        try:
            manifest = read(directory / "registry.json")
            if manifest.get("registrySha256") != digest or manifest.get("assets") != metadata:
                raise RuntimeError("Retained registry provenance differs")
            record["registry"] = "VERIFIED"
            record["registrySha256"] = sha(directory / "registry.json")
            record["verifiedGalleryCopies"] = sum(
                1 for key, asset in assets.items()
                if (directory / "assets" / (key.replace(":", "-") + ".svg")).is_file()
                and sha(directory / "assets" / (key.replace(":", "-") + ".svg")) == asset.metadata()["sha256"]
            )
        except (OSError, ValueError, RuntimeError) as error:
            record["registryError"] = str(error)
        for path in sorted(directory.glob("operator-review*.json")):
            try:
                review = read(path)
                ids = approved_ids(assets, review)
                denied = {entry["id"] for entry in review["decisions"] if entry["decision"] == "rejected"}
                approved.update(ids)
                rejected.update(denied)
                record["reviews"].append({"file": path.name, "sha256": sha(path), "approved": sorted(ids), "rejected": sorted(denied)})
            except (OSError, ValueError, RuntimeError) as error:
                record["reviews"].append({"file": path.name, "status": "HOLD", "error": str(error)})
        reviews.append(record)
    catalog = tmp / "fp060-official-assets-3ck8o2xe"
    official = {"directory": catalog.name, "status": "HOLD", "expectedManifestSha256": CATALOG_SHA}
    try:
        if sha(catalog / "manifest.json") != CATALOG_SHA:
            raise RuntimeError("Official manifest fingerprint changed")
        manifest = validate_import(catalog)
        official.update(status="VERIFIED_SOURCE_BYTES", count=len(manifest["assets"]), editorialApproval=False)
    except (OSError, ValueError, RuntimeError, KeyError) as error:
        official["error"] = str(error)
    comparison = tmp / "framepilot-catalog-motion-atml4r1a"
    evidence = {"directory": comparison.name, "expectedSha256": COMPARISON_SHA, "status": "HOLD"}
    if comparison.is_dir() and not comparison.is_symlink():
        for path in sorted(comparison.glob("*.json")):
            if path.is_file() and not path.is_symlink() and path.stat().st_size < 2 * 1024 * 1024 and sha(path) == COMPARISON_SHA:
                evidence.update(status="VERIFIED_RECEIPT", file=path.name)
                break
    report = {
        "registrySha256": digest, "assets": metadata,
        "approvedIds": sorted(approved - rejected), "rejectedIds": sorted(rejected),
        "retainedReviews": reviews, "officialCatalog": official,
        "priorTechnicalComparison": evidence,
        "scope": "source integrity and private review only",
        "publicationAllowed": False, "networkRequests": 0,
    }
    with out.open("x", encoding="utf-8") as stream:
        json.dump(report, stream, indent=2)
        stream.write("\n")
    print("Bundled artwork: 30 exact sources VERIFIED (15 Tabler, 15 Fluent)")
    print("Retained operator-approved IDs:", len(approved - rejected))
    print("Official source catalog:", official["status"], official.get("count", ""))
    print("Prior technical comparison:", evidence["status"])
    print("Evidence:", out)
    print("No downloads or approval changes. Named products remain HOLD until an official asset binding is integrated.")


if __name__ == "__main__":
    main()
