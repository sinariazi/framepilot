#!/usr/bin/env python3
"""Stage version-2 Remotion artwork using the maintained verified catalog."""
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "packages/video/python"))
from framepilot_video.artwork import LABELS, stage_assets
from framepilot_video.official_index import validate_import
from framepilot_video.runtime import require, sha

EXPECTED = "bfa787e8cad9f5605057e331b387044dc29e2c5654776e5b7ca589a6ecd767cd"


def main():
    require(len(sys.argv) == 3, "Expected staging directory and concept array")
    directory = Path(sys.argv[1])
    concepts = json.loads(sys.argv[2])
    require(type(concepts) is list and 0 < len(concepts) <= len(LABELS)
            and all(type(value) is str and value in LABELS and value != "generic:client" for value in concepts)
            and len(set(concepts)) == len(concepts), "Invalid standard artwork concepts")
    require(directory.is_absolute() and directory.is_dir() and not directory.is_symlink(),
            "Invalid private staging directory")
    source = ROOT / "tmp" / "fp060-official-assets-3ck8o2xe"
    require(sha(source / "manifest.json") == EXPECTED, "Standard artwork catalog HOLD: retained manifest mismatch")
    manifest = validate_import(source)
    receipts = stage_assets({"nodes": [{"concept": concept} for concept in concepts]},
                            directory, source, manifest)
    print(json.dumps({"catalogSha256": EXPECTED, "assets": receipts,
                      "editorialApproval": False, "rightsApproval": False, "publicationAllowed": False}))


if __name__ == "__main__":
    main()
