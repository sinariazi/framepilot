#!/usr/bin/env python3
"""Provision exact private version-2 artwork for the existing Studio Player.

Reuse the export stager; never publish vendor artwork to Git or image layers.
"""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "packages/video/python"))
from framepilot_video.artwork import LABELS
from framepilot_video.runtime import require
from framepilot_video.official_index import STANDARD_CATALOG_SHA

TARGET = ROOT / "local-assets" / "standard-architecture-preview"
CONCEPTS = sorted(set(LABELS) - {"generic:client"})


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify(directory, receipt):
    require(directory.is_dir() and not directory.is_symlink()
            and directory.resolve() == directory, "Invalid preview directory")
    icons = directory / "icons"
    require(icons.is_dir() and not icons.is_symlink(), "Invalid preview icons")
    require(receipt["catalogSha256"] == STANDARD_CATALOG_SHA
            and receipt["editorialApproval"] is False
            and receipt["rightsApproval"] is False
            and receipt["publicationAllowed"] is False, "Invalid artwork receipt")
    assets = receipt["assets"]
    require(sorted(a["concept"] for a in assets) == CONCEPTS,
            "Unexpected preview concept roster")
    names = {a["concept"].replace(":", "-") + ".svg" for a in assets}
    require({p.name for p in icons.iterdir()} == names, "Unexpected preview icon files")
    for asset in assets:
        path = icons / (asset["concept"].replace(":", "-") + ".svg")
        require(path.is_file() and not path.is_symlink()
                and sha(path) == asset["sha256"]
                and asset["selectionStatus"] == "HOLD"
                and asset["editorialApproval"] is False
                and asset["rightsApproval"] is False, "Preview artwork differs")
    return receipt


def provision():
    os.umask(0o077)
    parent = TARGET.parent
    require(parent.is_dir() and not parent.is_symlink()
            and parent.resolve() == parent, "Missing private catalog parent")
    with tempfile.TemporaryDirectory(prefix=".preview-stage-", dir=parent) as tmp:
        stage = Path(tmp) / "output"
        stage.mkdir(mode=0o700)
        proc = subprocess.run(
            [sys.executable, "-B", str(ROOT / "scripts/framepilot-stage-architecture.py"),
             str(stage), json.dumps(CONCEPTS)],
            cwd=ROOT, capture_output=True, text=True, timeout=180, check=True)
        receipt = verify(stage, json.loads(proc.stdout))
        if TARGET.exists() or TARGET.is_symlink():
            require(TARGET.is_dir() and not TARGET.is_symlink() and TARGET.resolve() == TARGET,
                    "Invalid existing private preview directory")
            record = TARGET / "receipt.json"
            require(record.is_file() and not record.is_symlink()
                    and json.loads(record.read_text()) == receipt,
                    "Existing preview receipt differs; preserve for investigation")
            verify(TARGET, receipt)
        else:
            (stage / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
            # Only the icons directory is mounted, not the private receipt/catalog.
            for path in (stage / "icons").iterdir():
                path.chmod(0o644)
            (stage / "icons").chmod(0o755)
            require(not TARGET.exists() and not TARGET.is_symlink(),
                    "Preview target appeared during provisioning")
            stage.rename(TARGET)
            verify(TARGET, receipt)
    return receipt


if __name__ == "__main__":
    require(sys.argv[1:] == ["--provision-private"], "Explicit private provisioning required")
    print(json.dumps(provision()))
