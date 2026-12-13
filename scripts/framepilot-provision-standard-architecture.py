#!/usr/bin/env python3
"""Provision the exact retained standard architecture catalog for local rendering.

No network, artwork substitution, Git publication, or editorial/rights approval.
Only the pinned manifest and its validated asset files are copied.
"""
import json
import os
from pathlib import Path
import shutil
import stat
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "packages/video/python"))
from framepilot_video.official_index import (
    STANDARD_CATALOG, STANDARD_CATALOG_SHA, validate_import,
    validate_standard_catalog, _validate_catalog_records,
)
from framepilot_video.runtime import require, sha
from framepilot_video.official_import import MAX_IMAGE

ORIGINAL = ROOT / "tmp" / "fp060-official-assets-3ck8o2xe"


def provision():
    os.umask(0o077)
    parent = STANDARD_CATALOG.parent
    parent.mkdir(mode=0o700, exist_ok=True)
    require(parent.resolve() == parent and parent.is_dir() and not parent.is_symlink(),
            "Invalid private catalog parent")
    if STANDARD_CATALOG.exists() or STANDARD_CATALOG.is_symlink():
        manifest = validate_standard_catalog()
        reused = True
    else:
        require(ORIGINAL.is_dir() and ORIGINAL.resolve() == ORIGINAL and not ORIGINAL.is_symlink(),
                "Original retained artwork import missing")
        source_manifest = ORIGINAL / "manifest.json"
        require(source_manifest.is_file() and not source_manifest.is_symlink()
                and sha(source_manifest) == STANDARD_CATALOG_SHA,
                "Original retained artwork manifest mismatch")
        manifest = validate_import(ORIGINAL)
        stage = Path(tempfile.mkdtemp(prefix=".standard-catalog-", dir=parent))
        try:
            (stage / "assets").mkdir(mode=0o700)
            shutil.copyfile(source_manifest, stage / "manifest.json")
            require(sha(stage / "manifest.json") == STANDARD_CATALOG_SHA,
                    "Copied manifest differs")
            for record in manifest["assets"]:
                source = ORIGINAL / record["file"]
                info = source.lstat()
                require(stat.S_ISREG(info.st_mode) and not source.is_symlink()
                        and 0 < info.st_size <= MAX_IMAGE,
                        "Unsafe catalog asset")
                dest = stage / record["file"]
                shutil.copyfile(source, dest)
                require(sha(dest) == record["sha256"], "Copied artwork differs")
            require(_validate_catalog_records(stage) == manifest,
                    "Copied catalog validation failed")
            require(not STANDARD_CATALOG.exists() and not STANDARD_CATALOG.is_symlink(),
                    "Catalog appeared during provisioning")
            stage.rename(STANDARD_CATALOG)
        finally:
            if stage.exists():
                shutil.rmtree(stage)
        require(validate_standard_catalog() == manifest, "Provisioned catalog differs")
        reused = False
    return {
        "passed": True, "catalog": str(STANDARD_CATALOG),
        "catalogSha256": STANDARD_CATALOG_SHA, "assetCount": len(manifest["assets"]),
        "reused": reused, "editorialApproval": False, "rightsApproval": False,
        "publicationAllowed": False, "newInferenceRequests": 0,
    }


if __name__ == "__main__":
    require(sys.argv[1:] == ["--provision-private"], "Explicit private provisioning option required")
    print(json.dumps(provision(), indent=2))
