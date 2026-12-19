#!/usr/bin/env python3
"""Verify canonical shared artwork metadata against the existing source packs."""
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "packages/video/python"))
from framepilot_video.registry import load_registry, registry_digest  # noqa: E402

registry = load_registry()
expected = {
    "version": 1,
    "registrySha256": registry_digest(registry),
    "assets": [
        registry[identifier].metadata()
        for identifier in sorted(registry)
        if identifier not in {"fluent:magnifying-glass", "fluent:light-bulb"}
    ],
}
actual = json.loads((ROOT / "packages/schemas/src/bundled-artwork-v1.json").read_text())
if actual != expected:
    raise SystemExit("Pinned artwork metadata differs from canonical source packs")
print(f"Verified {len(expected['assets'])} exact bundled artwork identities and MIT notices.")
