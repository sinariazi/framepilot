#!/usr/bin/env python3
"""Stage version-2 Remotion artwork using the maintained verified catalog."""
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "packages/video/python"))
from framepilot_video.artwork import LABELS, stage_assets
from framepilot_video.official_index import (
    STANDARD_CATALOG, STANDARD_CATALOG_SHA, validate_standard_catalog,
)
from framepilot_video.runtime import require


def main():
    require(len(sys.argv) == 3, "Expected staging directory and concept array")
    directory = Path(sys.argv[1])
    concepts = json.loads(sys.argv[2])
    require(type(concepts) is list and 0 < len(concepts) <= len(LABELS)
            and all(type(value) is str and value in LABELS and value != "generic:client" for value in concepts)
            and len(set(concepts)) == len(concepts), "Invalid standard artwork concepts")
    require(directory.is_absolute() and directory.is_dir() and not directory.is_symlink(),
            "Invalid private staging directory")
    source = STANDARD_CATALOG
    manifest = validate_standard_catalog()
    receipts = stage_assets({"nodes": [{"concept": concept} for concept in concepts]},
                            directory, source, manifest)
    print(json.dumps({"catalogSha256": STANDARD_CATALOG_SHA, "assets": receipts,
                      "editorialApproval": False, "rightsApproval": False, "publicationAllowed": False}))


if __name__ == "__main__":
    main()
