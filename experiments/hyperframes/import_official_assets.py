#!/usr/bin/env python3
"""Import official, operator-sourced technology artwork into a private review catalog.

Original archives stay outside Git. No network access, extraction to original
paths, automatic trademark clearance, or approval for AI selection.
"""
import argparse
import hashlib
import html
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import struct
import tempfile
import xml.etree.ElementTree as ET
import zipfile

from render_adapter import ROOT, require, sha

SOURCE_FILE = Path(__file__).with_name("assets") / "official-sources-v1.json"
MAX_IMAGE = 8 * 1024 * 1024
MAX_ARCHIVE = 512 * 1024 * 1024
MAX_ENTRIES = 30000
MAX_TOTAL = 2 * 1024 * 1024 * 1024
SVG_NS = "{http://www.w3.org/2000/svg}"
EXTENSIONS = {".svg", ".png"}
BRAND_WORDS = re.compile(r"logo|wordmark|logomark|symbol|blossom|spark|icon|lockup|kafka|git-|docker|claude|anthropic|openai|kubernetes", re.I)


def source_packs():
    data = json.loads(SOURCE_FILE.read_text(encoding="utf-8"))
    require(data["version"] == 1, "Unsupported official source catalog")
    packs = data["packs"]
    require(len({p["id"] for p in packs}) == len(packs), "Duplicate pack")
    return packs


def digest(data):
    return hashlib.sha256(data).hexdigest()


def safe_member(name):
    p = PurePosixPath(name)
    return (
        bool(name) and not p.is_absolute() and "\\" not in name
        and not any(part in ("", ".", "..") for part in name.split("/"))
        and not re.match(r"^[A-Za-z]:", name)
    )


# Only the editor metadata vocabulary observed in the pinned Kubernetes
# resource SVGs. No arbitrary foreign-namespace element is enabled.
SODIPODI = "{http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd}"
INKSCAPE = "{http://www.inkscape.org/namespaces/inkscape}"
RDF = "{http://www.w3.org/1999/02/22-rdf-syntax-ns#}"
CC = "{http://creativecommons.org/ns#}"
DC = "{http://purl.org/dc/elements/1.1/}"
METADATA_CHILDREN = {
    SVG_NS + "metadata": {RDF + "RDF"},
    RDF + "RDF": {CC + "Work"},
    CC + "Work": {DC + "format", DC + "type", DC + "title", DC + "creator",
                  DC + "description", DC + "date", CC + "license"},
    DC + "creator": {CC + "Agent"},
    CC + "Agent": {DC + "title"},
    SODIPODI + "namedview": {SODIPODI + "guide", INKSCAPE + "grid"},
}
STYLE_PROPERTIES = {
    "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width",
    "stroke-opacity", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit",
    "stroke-dasharray", "stroke-dashoffset", "opacity", "color", "stop-color",
    "stop-opacity", "clip-rule", "clip-path", "mask", "filter", "display",
    "visibility", "font-family", "font-size", "font-style", "font-weight",
    "text-anchor", "letter-spacing", "paint-order", "vector-effect",
    "flood-color", "flood-opacity",
}


def passive_stylesheet(css, identifiers):
    # A deliberately small CSS subset: simple element/class/ID selectors and
    # drawing declarations. No imports, font downloads, custom properties,
    # animation, escaped tokens, comments or nested rules.
    if not css.strip() or re.search(r"[@\\<>]|/\*", css):
        return False
    rule = re.compile(r"\s*([^{}]+)\{([^{}]*)\}")
    selector = re.compile(r"(?:[a-zA-Z][\w-]*|\.[a-zA-Z_][\w-]*|#[a-zA-Z_][\w-]*)(?:[.#][a-zA-Z_][\w-]*)*")
    pos = 0
    while css[pos:].strip():
        match = rule.match(css, pos)
        if not match:
            return False
        if not all(selector.fullmatch(part.strip()) for part in match[1].split(",")):
            return False
        for declaration in match[2].split(";"):
            if not declaration.strip():
                continue
            key, sep, value = declaration.partition(":")
            if not sep or key.strip().lower() not in STYLE_PROPERTIES:
                return False
            value = value.strip()
            def local_url(m):
                target = m[1].strip().strip("'\"")
                return "none" if target.startswith("#") and target[1:] in identifiers else "@invalid"
            value = re.sub(r"url\s*\(\s*([^)]*?)\s*\)", local_url, value, flags=re.I)
            value = re.sub(r"(?:rgb|rgba|hsl|hsla)\([0-9.,%\s+-]+\)", "color", value, flags=re.I)
            if not re.fullmatch(r"[a-zA-Z0-9#.,%+\-_\s'\"!]+", value):
                return False
        pos = match.end()
    return True


def image_error(data, extension):
    if not 0 < len(data) <= MAX_IMAGE:
        return "Image size outside limits"
    if extension == ".png":
        if len(data) < 33 or data[:8] != b"\x89PNG\r\n\x1a\n" or data[12:16] != b"IHDR":
            return "Invalid PNG header"
        width, height = struct.unpack(">II", data[16:24])
        if not (0 < width <= 8192 and 0 < height <= 8192 and width * height <= 32000000):
            return "PNG dimensions outside limits"
        return None
    try:
        document = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return "Unsupported SVG encoding"
    if re.search(r"<!DOCTYPE|<!ENTITY|<\?(?!xml\s)", document, re.I):
        return "SVG declaration requires separate review"
    try:
        root = ET.fromstring(document)
    except ET.ParseError:
        return "Malformed SVG"
    if root.tag != SVG_NS + "svg":
        return "Not an SVG document"
    # Preserve the source bytes. A conservative passive-image gate quarantines
    # complex unsupported vendor SVGs rather than silently rewriting logos.
    allowed = {
        "svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline",
        "polygon", "defs", "linearGradient", "radialGradient", "stop",
        "clipPath", "mask", "filter", "feBlend", "feColorMatrix",
        "feComposite", "feFlood", "feGaussianBlur", "feOffset", "feMerge",
        "feMergeNode", "feComponentTransfer", "feFuncR", "feFuncG",
        "feFuncB", "feFuncA", "title", "desc", "metadata", "use", "symbol",
        "text", "tspan", "pattern", "marker",
    }
    identifiers = {e.get("id") for e in root.iter() if e.get("id")}
    parents = {child: parent for parent in root.iter() for child in parent}
    drawing_tags = {SVG_NS + tag for tag in allowed}
    for e in root.iter():
        parent = parents.get(e)
        parent_tag = parent.tag if parent is not None else None
        if e.tag == SVG_NS + "style":
            if parent_tag not in {SVG_NS + "svg", SVG_NS + "defs"} or len(e) or set(e.attrib) - {"type", "id"} or e.get("type", "text/css") != "text/css":
                return "Unsupported SVG stylesheet structure"
            if not passive_stylesheet(e.text or "", identifiers):
                return "Unsupported SVG stylesheet declarations"
        elif e.tag == SODIPODI + "namedview":
            if parent is not root:
                return "Unexpected editor metadata location"
        elif e.tag not in drawing_tags:
            if e.tag not in METADATA_CHILDREN.get(parent_tag, set()):
                return "Unsupported SVG element: " + e.tag.rsplit("}", 1)[-1]
        elif parent_tag in METADATA_CHILDREN:
            return "Unexpected drawing element inside metadata"
        for key, value in e.attrib.items():
            name = key.rsplit("}", 1)[-1].lower()
            if name.startswith("on") or name == "base" or "javascript:" in value.lower():
                return "Active SVG attribute"
            if name == "href" and not (value.startswith("#") and value[1:] in identifiers):
                return "External SVG reference"
            if name == "style" and re.search(r"@|\\|/\*|expression\s*\(", value, re.I):
                return "Unsupported SVG inline CSS"
            for target in re.findall(r"url\s*\(\s*([^)]*?)\s*\)", value, re.I):
                target = target.strip("'\"")
                if not (target.startswith("#") and target[1:] in identifiers):
                    return "External SVG URL"
    return None


def make_record(pack, source_name, member, source_sha, data, extension):
    identity = digest((source_name + "\0" + member).encode("utf-8"))
    stem = PurePosixPath(member).stem
    slug = re.sub(r"[^a-z0-9]+", "-", stem.lower()).strip("-")[:70] or "asset"
    identifier = pack["id"] + ":" + slug + "-" + identity[:16]
    return {
        "id": identifier,
        "providerPack": pack["id"],
        "nameFromSource": stem,
        "categoryFromSource": str(PurePosixPath(member).parent),
        "purpose": pack["purpose"],
        "kind": "unclassified-architecture-symbol" if pack["purpose"] == "architecture" else "unclassified-brand-mark",
        "sourcePage": pack["source"],
        "termsPage": pack["terms"],
        "usageReview": pack["usage"],
        "sourceFilename": source_name,
        "sourceMember": member,
        "sourceFileSha256": source_sha,
        "sha256": digest(data),
        "mediaType": "image/svg+xml" if extension == ".svg" else "image/png",
        "file": "assets/" + identifier.replace(":", "-") + extension,
        "provenanceStatus": "operator-supplied; verify against official source",
        "technicalStatus": "passive-image candidate",
        "editorialApproval": False,
        "rightsApproval": False,
        "selectionStatus": "HOLD",
    }


def should_consider(pack, member):
    p = PurePosixPath(member)
    if any(part.startswith(".") or part == "__MACOSX" for part in p.parts):
        return False
    if p.suffix.lower() not in EXTENSIONS:
        return False
    if pack["purpose"] == "brand-reference" and not BRAND_WORDS.search(str(p)):
        return False
    # The Anthropic press archive also contains unrelated photographs.
    if pack["id"] == "anthropic" and not re.search(r"logo|wordmark|logomark|spark|symbol|icon", str(p), re.I):
        return False
    return True


def import_pack(pack, folder, target):
    records, blocked, sources = [], [], []
    seen = set()
    total = 0

    def add(source_name, member, source_sha, data, extension):
        nonlocal total
        total += len(data)
        require(total <= MAX_TOTAL, "Pack expanded image budget exceeded")
        error = image_error(data, extension)
        if error:
            blocked.append({"sourceFilename": source_name, "sourceMember": member, "reason": error, "sha256": digest(data)})
            return
        record = make_record(pack, source_name, member, source_sha, data, extension)
        require(record["id"] not in seen, "Duplicate source member identity")
        seen.add(record["id"])
        with (target / record["file"]).open("xb") as stream:
            stream.write(data)
        records.append(record)

    require(not folder.is_symlink(), "Symlink source directory rejected")
    paths = sorted(folder.rglob("*")) if folder.is_dir() else []
    require(len(paths) <= MAX_ENTRIES, "Source tree too large")
    for path in paths:
        relative = path.relative_to(folder).as_posix()
        if any(part.startswith(".") or part == "__MACOSX" for part in PurePosixPath(relative).parts):
            continue
        if path.is_symlink():
            blocked.append({"sourceFilename": relative, "reason": "Symlink rejected"})
            continue
        if not path.is_file():
            continue
        ext = path.suffix.lower()
        if path.name.upper().startswith(("LICENSE", "NOTICE", "README", "SOURCE-REVISION", "TERMS")) and path.stat().st_size <= MAX_IMAGE:
            sources.append({"filename": relative, "sha256": sha(path), "kind": "source-notice"})
            continue
        if ext not in EXTENSIONS | {".zip"}:
            continue
        if path.stat().st_size > (MAX_ARCHIVE if ext == ".zip" else MAX_IMAGE):
            blocked.append({"sourceFilename": relative, "reason": "Source exceeds size limit"})
            continue
        source_sha = sha(path)
        sources.append({"filename": relative, "sha256": source_sha})
        if ext != ".zip":
            if should_consider(pack, relative):
                add(relative, relative, source_sha, path.read_bytes(), ext)
            continue
        try:
            with zipfile.ZipFile(path) as archive:
                members = archive.infolist()
                require(len(members) <= MAX_ENTRIES, "Archive entry budget exceeded")
                require(sum(m.file_size for m in members) <= MAX_TOTAL, "Archive expansion budget exceeded")
                names = set()
                for member in members:
                    if member.is_dir():
                        continue
                    name = member.filename
                    if not safe_member(name) or stat.S_ISLNK(member.external_attr >> 16):
                        blocked.append({"sourceFilename": relative, "sourceMember": name, "reason": "Unsafe archive path or symlink"})
                        continue
                    if name in names:
                        blocked.append({"sourceFilename": relative, "sourceMember": name, "reason": "Duplicate archive member"})
                        continue
                    names.add(name)
                    extension = PurePosixPath(name).suffix.lower()
                    if extension == ".zip":
                        blocked.append({"sourceFilename": relative, "sourceMember": name, "reason": "Nested archive: unpack into source folder manually"})
                        continue
                    if not should_consider(pack, name):
                        continue
                    if member.flag_bits & 1 or member.file_size > MAX_IMAGE:
                        blocked.append({"sourceFilename": relative, "sourceMember": name, "reason": "Encrypted or oversized image"})
                        continue
                    with archive.open(member) as stream:
                        data = stream.read(MAX_IMAGE + 1)
                    add(relative, name, source_sha, data, extension)
        except (zipfile.BadZipFile, NotImplementedError, OSError, RuntimeError) as error:
            # Partial results are not silently called a complete pack.
            blocked.append({"sourceFilename": relative, "reason": "Archive read failed: " + str(error)})
    return records, blocked, sources


def gallery(packs, records, statuses):
    chunks = []
    for pack in packs:
        items = [r for r in records if r["providerPack"] == pack["id"]]
        cards = []
        for record in items:
            title = html.escape(record["nameFromSource"])
            path = html.escape(record["file"], quote=True)
            identifier = html.escape(record["id"])
            cards.append(f'<article><div class="art"><img loading="lazy" src="{path}" alt="{title}"></div><strong>{title}</strong><small>{identifier}</small></article>')
        status = statuses[pack["id"]]
        chunks.append(
            f'<h2>{html.escape(pack["name"])} — {len(items)} candidates</h2>'
            f'<p>{html.escape(status["status"])} · {status["blockedCount"]} quarantined entries</p>'
            f'<section>{"".join(cards)}</section>'
        )
    return """<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline';">
<title>FramePilot official technology asset review</title>
<style>body{margin:0;padding:32px;background:#101b2c;color:#eff4f9;font:16px Arial,sans-serif}
main{max-width:1600px;margin:auto}h2{margin-top:42px}p,small{color:#bdcedb}section{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px}
article{min-width:0;padding:12px;border:1px solid #456078;border-radius:8px;overflow-wrap:anywhere}
.art{display:grid;place-items:center;background:#f4f6f9;height:120px;border-radius:5px;margin-bottom:10px}
img{max-width:90%;max-height:100px;object-fit:contain}small{display:block;font-size:10px;margin-top:6px}</style>
</head><body><main><h1>Official technology asset review</h1><p>All assets remain on HOLD. Source names are not verified semantic mappings or permissions. Missing packs and quarantined images are listed in the manifest. Original files remain unmodified.</p>""" + "\n".join(chunks) + "</main></body></html>"


def prepare(inbox):
    require(inbox.is_dir() and not inbox.is_symlink(), "Missing or symlinked source inbox")
    packs = source_packs()
    target = Path(tempfile.mkdtemp(prefix="fp060-official-assets-", dir=(ROOT / "tmp").resolve(strict=True)))
    (target / "assets").mkdir(mode=0o700)
    records, statuses = [], {}
    for pack in packs:
        items, blocked, sources = import_pack(pack, inbox / pack["id"], target)
        records.extend(items)
        status = "missing" if not sources and not blocked else "partial-review" if blocked or not items else "imported-review-pending"
        statuses[pack["id"]] = {
            "status": status, "candidateCount": len(items), "blockedCount": len(blocked),
            "sourceFiles": sources, "blocked": blocked,
            "sourcePage": pack["source"], "termsPage": pack["terms"],
        }
        print(f'{pack["id"]}: {status}; {len(items)} candidates; {len(blocked)} quarantined', flush=True)
    manifest = {
        "version": 1, "sourceCatalogSha256": sha(SOURCE_FILE),
        "scope": "private review only; not an approved registry",
        "packs": statuses, "assets": records,
        "approvedAssetCount": 0, "networkRequests": 0, "newHostedModelRequests": 0,
    }
    (target / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    (target / "index.html").write_text(gallery(packs, records, statuses), encoding="utf-8")
    print(f"FP-060 OFFICIAL ASSET REVIEW: {target}", flush=True)
    print(f"{len(records)} review candidates; 0 approvals. No selection authorization.", flush=True)
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inbox", required=True, type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    prepare(args.inbox)


if __name__ == "__main__":
    main()
