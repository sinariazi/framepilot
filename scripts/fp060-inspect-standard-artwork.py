#!/usr/bin/env python3
"""Read-only selection evidence from the existing official artwork catalog.

No new registry, inference, rendering, downloads or approval changes. The ZIP
contains a bounded set of exact original SVGs for private visual inspection;
filename matches are candidates, never a semantic assignment.
"""
import json
from pathlib import Path
import re
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "packages/video/python"))
from framepilot_video.official_index import group_records, reference_shortlist
from framepilot_video.official_import import image_error
from framepilot_video.runtime import require, sha

EXPECTED = "bfa787e8cad9f5605057e331b387044dc29e2c5654776e5b7ca589a6ecd767cd"
ROLE = re.compile(
    r"\b(?:generic|general|traditional|server|servers|application|applications|api|gateway|microservice|microservices|service|services|client|clients|computer|desktop|workstation|database|compute)\b",
    re.I,
)
GENERIC = re.compile(r"\b(?:generic|general|traditional|neutral|on premises|on premises server)\b", re.I)


def words(value):
    return re.sub(r"[^a-zA-Z0-9]+", " ", value).strip()


def main():
    require(len(sys.argv) == 2, "Usage: fp060-inspect-standard-artwork.py <new evidence ZIP>")
    out = Path(sys.argv[1]).absolute()
    tmp = (ROOT / "tmp").resolve()
    require(out.parent.resolve() == tmp and out.name.startswith("fp060-standard-artwork-")
            and out.suffix == ".zip" and not out.exists(), "Use a fresh private tmp ZIP")
    source = tmp / "fp060-official-assets-3ck8o2xe"
    manifest_path = source / "manifest.json"
    require(sha(manifest_path) == EXPECTED, "Retained manifest fingerprint mismatch")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    by_id = {record["id"]: record for record in manifest["assets"]}
    groups = group_records(manifest["assets"])
    shortlist = reference_shortlist(groups, manifest["assets"])
    selected = {}
    for concept, entry in shortlist.items():
        if entry["matchStatus"] == "exact-name-candidate":
            asset = by_id[entry["candidates"][0]["assetId"]]
            selected[asset["id"]] = ("known named reference: " + concept, asset)
    candidates = []
    for group in groups:
        asset = by_id[group["previewAssetId"]]
        if asset["mediaType"] != "image/svg+xml" or asset["id"] in selected:
            continue
        label = words(group["label"])
        category = words(group["category"])
        member = words(asset["sourceMember"])
        if not ROLE.search(label):
            continue
        # First inspect the explicitly generic/general/traditional families.
        # Then consider exact generic nouns in source categories. No automatic
        # assignment or assumption that a vendor resource is vendor-neutral.
        clean_label = re.sub(r"^(?:(?:arch|res|resource|icon|ic|general|generic)\s+)+", "", label, flags=re.I)
        exact = bool(re.fullmatch(
            r"(?:traditional )?(?:server|servers|application|applications|api|gateway|service|services|client|computer|desktop|workstation|database|compute)(?: \d+)?",
            clean_label, re.I))
        general = bool(GENERIC.search(label + " " + category + " " + member))
        if not general and not exact:
            continue
        candidates.append((not (general and exact), not general, not exact, group["label"].casefold(), asset["id"], asset))
    candidates.sort(key=lambda item: item[:-1])
    for *_, asset in candidates[:48]:
        selected[asset["id"]] = ("unreviewed potential generic role", asset)
    records = []
    total = 0
    with zipfile.ZipFile(out, "x", compression=zipfile.ZIP_DEFLATED) as archive:
        for reason, record in selected.values():
            path = source / record["file"]
            require(path.is_file() and not path.is_symlink() and path.resolve().parent == source / "assets",
                    "Unexpected source path")
            require(sha(path) == record["sha256"], "Source bytes changed: " + record["id"])
            data = path.read_bytes()
            require(image_error(data, ".svg") is None, "Source SVG failed safety validation")
            total += len(data)
            require(total <= 12 * 1024 * 1024, "Review ZIP source size limit exceeded")
            filename = "sources/" + record["id"].replace(":", "-") + ".svg"
            archive.writestr(filename, data)
            records.append({**record, "reviewReason": reason, "reviewFile": filename})
        archive.writestr("review.json", json.dumps({
            "manifestSha256": EXPECTED,
            "sourceFiles": len(manifest["assets"]),
            "matchedGenericFamilies": len(candidates),
            "candidateLimit": 48,
            "selection": records,
            "editorialApproval": False,
            "rightsApproval": False,
            "publicationAllowed": False,
        }, indent=2) + "\n")
    print("Retained catalog:", len(manifest["assets"]), "source files")
    print("Named reference artwork:", sum(r["reviewReason"].startswith("known") for r in records))
    print("Potential generic artwork families:", len(candidates))
    for record in records:
        print(record["id"], "|", record["sourceMember"], "|", record["reviewReason"])
    print("Private source evidence:", out)
    print("No changes to original catalog, no new model requests or rendering.")


if __name__ == "__main__":
    main()
