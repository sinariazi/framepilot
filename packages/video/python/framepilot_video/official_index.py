#!/usr/bin/env python3
"""Build a compact searchable review index from an existing vendor import.

Grouping is a filename-based review aid, not semantic mapping, rights approval
or automatic selection. Original import and every variant remain unchanged.
"""
import argparse
from collections import Counter, defaultdict
import hashlib
import html
import json
import os
from pathlib import Path, PurePosixPath
import re
import tempfile

from .official_import import source_packs
from .runtime import ROOT, require, sha

AWS_SIZE = re.compile(r"[_-](16|24|32|48|64|96|128|256|512)(?:px)?$", re.I)
AWS_DIRECTORY_VARIANT = re.compile(r"(?:(?:arch|res|resource|group|icons?)[_-])?(?:16|24|32|48|64|96|128|256|512)(?:px)?|svg|png", re.I)


def family_key(record):
    pack = record["providerPack"]
    member = PurePosixPath(record["sourceMember"])
    if pack != "aws":
        # No guessing equivalent logos, variants, or cross-provider identities.
        return (pack, record["id"])
    stem = AWS_SIZE.sub("", member.stem)
    # Ignore only known size/format folders. Retain all other source categories,
    # archive identities, and dark/light qualifiers.
    category = tuple(part for part in member.parts[:-1] if not AWS_DIRECTORY_VARIANT.fullmatch(part))
    return (pack, record["sourceFilename"], *category, stem)


def preview_rank(record):
    size = AWS_SIZE.search(PurePosixPath(record["sourceMember"]).stem)
    return (
        record["mediaType"] == "image/svg+xml",
        int(size.group(1)) if size else 0,
        record["id"],
    )


def group_records(records):
    groups = defaultdict(list)
    for record in records:
        groups[family_key(record)].append(record)
    result = []
    for key, variants in groups.items():
        ordered = sorted(variants, key=preview_rank, reverse=True)
        preview = ordered[0]
        identifier = hashlib.sha256(json.dumps(key, ensure_ascii=False).encode()).hexdigest()
        result.append({
            "familyId": identifier,
            "providerPack": preview["providerPack"],
            "label": AWS_SIZE.sub("", preview["nameFromSource"]) if preview["providerPack"] == "aws" else preview["nameFromSource"],
            "category": preview["categoryFromSource"],
            "previewAssetId": preview["id"],
            "variantIds": [r["id"] for r in ordered],
            "selectionStatus": "HOLD",
        })
    return sorted(result, key=lambda group: (group["providerPack"], group["label"].casefold(), group["familyId"]))


# Exact known AWS architecture filename stems, not fuzzy matches or an
# assertion of official product semantics. Missing/ambiguous matches HOLD.
AWS_REFERENCE_SERVICES = {
    "aws:api-gateway": "Arch_Amazon-API-Gateway",
    "aws:lambda": "Arch_AWS-Lambda",
    "aws:dynamodb": "Arch_Amazon-DynamoDB",
    "aws:s3": "Arch_Amazon-Simple-Storage-Service",
    "aws:ec2": "Arch_Amazon-EC2",
    "aws:cloudwatch": "Arch_Amazon-CloudWatch",
    "aws:sqs": "Arch_Amazon-Simple-Queue-Service",
    "aws:sns": "Arch_Amazon-Simple-Notification-Service",
    "aws:eks": "Arch_Amazon-Elastic-Kubernetes-Service",
    "aws:ecs": "Arch_Amazon-Elastic-Container-Service",
}


# Kubernetes resource glyphs, distinct from CNCF brand marks. Only the
# exact unlabeled resource path is accepted; no fuzzy logo matching.
KUBERNETES_REFERENCE_SERVICES = {
    "kubernetes:service": "resources/unlabeled/svc.svg",
    "kubernetes:pod": "resources/unlabeled/pod.svg",
}


def reference_shortlist(groups, records):
    result = {}
    by_id = {record["id"]: record for record in records}
    for concept, stem in AWS_REFERENCE_SERVICES.items():
        matches = [
            group for group in groups
            if group["providerPack"] == "aws" and group["label"].casefold() == stem.casefold()
            and by_id[group["previewAssetId"]]["mediaType"] == "image/svg+xml"
        ]
        result[concept] = {
            "expectedSourceStem": stem,
            "matchStatus": "missing" if not matches else "exact-name-candidate" if len(matches) == 1 else "ambiguous",
            "candidates": [
                {"familyId": group["familyId"], "assetId": group["previewAssetId"],
                 "sha256": by_id[group["previewAssetId"]]["sha256"],
                 "sourceMember": by_id[group["previewAssetId"]]["sourceMember"]}
                for group in matches
            ],
            "selectionStatus": "HOLD",
        }
    for concept, member in KUBERNETES_REFERENCE_SERVICES.items():
        matches = [
            group for group in groups
            if group["providerPack"] == "kubernetes"
            and by_id[group["previewAssetId"]]["mediaType"] == "image/svg+xml"
            and (by_id[group["previewAssetId"]]["sourceMember"] == member
                 or by_id[group["previewAssetId"]]["sourceMember"].endswith("/" + member))
        ]
        result[concept] = {
            "expectedSourceMember": member,
            "matchStatus": "missing" if not matches else "exact-name-candidate" if len(matches) == 1 else "ambiguous",
            "candidates": [
                {"familyId": group["familyId"], "assetId": group["previewAssetId"],
                 "sha256": by_id[group["previewAssetId"]]["sha256"],
                 "sourceMember": by_id[group["previewAssetId"]]["sourceMember"]}
                for group in matches
            ],
            "selectionStatus": "HOLD",
        }
    return result


STANDARD_CATALOG = ROOT / "local-assets" / "standard-architecture-v1"
STANDARD_CATALOG_SHA = "bfa787e8cad9f5605057e331b387044dc29e2c5654776e5b7ca589a6ecd767cd"


def validate_import(directory):
    require(directory.parent == (ROOT / "tmp").resolve() and directory.name.startswith("fp060-official-assets-"), "Expected retained private import")
    return _validate_catalog_records(directory)


def validate_standard_catalog():
    # The runtime location is fixed, separate from experimental imports and
    # not supplied by an AI response or a user-controlled render parameter.
    directory = STANDARD_CATALOG
    require(directory.is_dir() and directory.resolve() == directory
            and not directory.is_symlink() and not directory.parent.is_symlink(),
            "Standard architecture catalog HOLD: provision local-assets/standard-architecture-v1")
    manifest_path = directory / "manifest.json"
    require(manifest_path.is_file() and not manifest_path.is_symlink()
            and sha(manifest_path) == STANDARD_CATALOG_SHA,
            "Standard architecture catalog HOLD: pinned manifest missing or changed")
    return _validate_catalog_records(directory)


def _validate_catalog_records(directory):
    manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    require(manifest["version"] == 1 and manifest["approvedAssetCount"] == 0, "Unsupported or approved import")
    packs = {pack["id"] for pack in source_packs()}
    require(set(manifest["packs"]) == packs, "Unexpected source roster")
    records = manifest["assets"]
    require(len(records) <= 100000, "Index size limit exceeded")
    seen = set()
    for record in records:
        identifier = record["id"]
        require(record["providerPack"] in packs and re.fullmatch(r"[a-z0-9-]+:[a-z0-9-]+-[0-9a-f]{16}", identifier) is not None, "Invalid source ID")
        require(identifier.startswith(record["providerPack"] + ":") and identifier not in seen, "Duplicate or mismatched asset")
        seen.add(identifier)
        extension = {"image/svg+xml": ".svg", "image/png": ".png"}.get(record["mediaType"])
        require(extension is not None and record["file"] == "assets/" + identifier.replace(":", "-") + extension, "Unexpected asset path")
        path = directory / record["file"]
        require(path.is_file() and not path.is_symlink() and path.resolve().parent == directory / "assets", "Missing or external asset")
        require(sha(path) == record["sha256"], "Imported asset fingerprint mismatch")
        require(record["selectionStatus"] == "HOLD" and record["editorialApproval"] is False and record["rightsApproval"] is False, "Unexpected asset approval")
    counts = Counter(record["providerPack"] for record in records)
    for pack, status in manifest["packs"].items():
        require(counts[pack] == status["candidateCount"] and len(status["blocked"]) == status["blockedCount"], "Import count mismatch")
    return manifest


# Fixed trusted UI script; no source strings are injected into executable code.
SCRIPT = """const q=document.querySelector('#query'), p=document.querySelector('#provider');
const cards=Array.from(document.querySelectorAll('article'));
function filter(){const words=q.value.toLowerCase().trim().split(/\\s+/).filter(Boolean);let n=0;
for(const c of cards){const ok=(!p.value||p.value===c.dataset.pack)&&words.every(w=>c.dataset.search.includes(w));c.hidden=!ok;if(ok)n++;}
document.querySelector('#matches').textContent=n+' matching families';}
q.addEventListener('input',filter);p.addEventListener('change',filter);filter();"""


def gallery(directory, manifest, groups):
    import base64
    script_hash = base64.b64encode(hashlib.sha256(SCRIPT.encode()).digest()).decode()
    records = {record["id"]: record for record in manifest["assets"]}
    names = {pack["id"]: pack["name"] for pack in source_packs()}
    esc = html.escape
    options = '<option value="">All providers</option>' + "".join(
        f'<option value="{esc(pack, quote=True)}">{esc(name)}</option>' for pack, name in names.items()
    )
    summary = []
    cards = []
    for pack, status in manifest["packs"].items():
        reasons = Counter(entry["reason"] for entry in status["blocked"])
        counts = "; ".join(f"{reason}: {count}" for reason, count in reasons.most_common()) or "None"
        summary.append(f'<tr><td>{esc(names[pack])}</td><td>{status["candidateCount"]}</td><td>{status["blockedCount"]}</td><td>{esc(status["status"])}</td><td>{esc(counts)}</td></tr>')
    for group in groups:
        record = records[group["previewAssetId"]]
        # All paths were verified against the retained import. Use file URI so
        # the new gallery does not copy artwork or depend on the working cwd.
        src = (directory / record["file"]).as_uri()
        label = esc(group["label"])
        search = esc((group["label"] + " " + group["category"] + " " + group["providerPack"]).lower(), quote=True)
        variants = "".join(
            f'<li>{esc(records[identifier]["sourceMember"])} · {esc(records[identifier]["mediaType"])}</li>'
            for identifier in group["variantIds"]
        )
        cards.append(f'<article data-pack="{esc(group["providerPack"], quote=True)}" data-search="{search}"><div class="art"><img loading="lazy" src="{esc(src, quote=True)}" alt="{label}"></div><strong>{label}</strong><small>{esc(group["providerPack"])} · {esc(group["category"])}</small><details><summary>{len(group["variantIds"])} source variants</summary><ul>{variants}</ul></details></article>')
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src file:; style-src 'unsafe-inline'; script-src 'sha256-{script_hash}';">
<title>FramePilot · official asset families</title>
<style>body{{margin:0;padding:24px;background:#101b2c;color:#edf4fa;font:15px Arial,sans-serif}}main{{max-width:1450px;margin:auto}}
h1{{margin-top:0}}p,small,summary{{color:#becddd}}.controls{{display:flex;gap:12px;flex-wrap:wrap;position:sticky;top:0;padding:14px 0;background:#101b2c;z-index:2}}
input,select{{font:inherit;padding:12px;border-radius:6px;border:1px solid #6b8198;background:#22364d;color:white}}input{{flex:1;min-width:220px}}
.grid{{display:grid;grid-template-columns:repeat(auto-fill,minmax(185px,1fr));gap:12px}}article{{border:1px solid #405872;border-radius:8px;padding:12px;min-width:0;overflow-wrap:anywhere}}
.art{{display:grid;place-items:center;background:#edf2f7;border-radius:4px;height:110px;margin-bottom:10px}}img{{width:92px;height:92px;object-fit:contain}}
small{{display:block;margin:6px 0;font-size:12px}}details{{font-size:12px}}table{{border-collapse:collapse;width:100%;margin-bottom:20px}}td,th{{text-align:left;padding:7px;border-bottom:1px solid #405872}}[hidden]{{display:none!important}}</style></head>
<body><main><h1>Official asset families</h1><p>{len(records)} retained source files · {len(groups)} review groups · 0 approvals. AWS size/format grouping is provisional; other marks remain separate.</p>
<details><summary>Pack coverage and exact quarantine reasons</summary><table><thead><tr><th>Collection</th><th>Files</th><th>Blocked</th><th>Status</th><th>Reasons</th></tr></thead><tbody>{"".join(summary)}</tbody></table></details>
<div class="controls"><input id="query" type="search" aria-label="Search assets" placeholder="Search: EC2, Lambda, S3, Claude…"><select id="provider" aria-label="Provider">{options}</select></div>
<p id="matches" aria-live="polite"></p><div class="grid">{"".join(cards)}</div>
</main><script>{SCRIPT}</script></body></html>"""


def prepare(directory):
    manifest = validate_import(directory)
    groups = group_records(manifest["assets"])
    target = Path(tempfile.mkdtemp(prefix="fp060-official-index-", dir=directory.parent))
    diagnostics = {
        pack: {"status": status["status"], "candidates": status["candidateCount"],
               "families": sum(group["providerPack"] == pack for group in groups),
               "quarantineReasons": dict(Counter(entry["reason"] for entry in status["blocked"]))}
        for pack, status in manifest["packs"].items()
    }
    output = {"version": 1, "sourceManifestSha256": sha(directory / "manifest.json"),
              "sourceDirectory": directory.name, "sourceFileCount": len(manifest["assets"]),
              "familyCount": len(groups), "packs": diagnostics, "families": groups,
              "approvedAssetCount": 0, "selectionStatus": "HOLD"}
    shortlist = reference_shortlist(groups, manifest["assets"])
    (target / "aws-reference-shortlist.json").write_text(json.dumps(shortlist, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    output["referenceShortlist"] = {concept: entry["matchStatus"] for concept, entry in shortlist.items()}
    (target / "index.json").write_text(json.dumps(output, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    (target / "index.html").write_text(gallery(directory, manifest, groups), encoding="utf-8")
    print(json.dumps({"sourceFileCount": output["sourceFileCount"], "familyCount": len(groups), "packs": diagnostics}, indent=2), flush=True)
    print("AWS reference shortlist:", json.dumps(output["referenceShortlist"], indent=2), flush=True)
    print(f"FP-060 OFFICIAL ASSET INDEX: {target}", flush=True)
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--import-dir", required=True, type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    prepare(args.import_dir.resolve(strict=True))


if __name__ == "__main__":
    main()
