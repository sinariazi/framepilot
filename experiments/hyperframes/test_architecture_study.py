"""Contract checks for the curated third-party architecture symbols."""

import copy
import json
from pathlib import Path
import tempfile
import unittest

from architecture_study import PACK, SPECS, diagram, load_pack


class ArchitecturePackTests(unittest.TestCase):
    def test_pinned_artwork_and_license(self):
        pack, assets = load_pack()
        self.assertEqual(len(assets), 15)
        self.assertEqual(pack["license"], "MIT")
        self.assertEqual(pack["ref"], "v3.34.1")
        self.assertIn("load-balancer", assets)
        self.assertIn("database", assets)

    def test_tampered_asset_is_rejected(self):
        pack, _ = load_pack()
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / "pack.json"
            changed = copy.deepcopy(pack)
            changed["assets"][0]["svg"] += " "
            path.write_text(json.dumps(changed), encoding="utf-8")
            with self.assertRaisesRegex(RuntimeError, "Upstream blob mismatch"):
                load_pack(path)

    def test_authored_diagrams_keep_same_topology_and_different_layouts(self):
        _, assets = load_pack(PACK)
        landscape = diagram("landscape", assets)
        portrait = diagram("portrait", assets)
        self.assertNotEqual(landscape, portrait)
        for markup in (landscape, portrait):
            for identifier in ("client", "balancer", "api-a", "api-b", "database"):
                self.assertEqual(markup.count(f'id="{identifier}"'), 1)
            for route in ("entry", "a", "b", "db-a", "db-b"):
                self.assertEqual(markup.count(f'id="flow-{route}"'), 1)
            self.assertIn("Application system", markup)
            self.assertIn("HTTPS", markup)
        self.assertTrue(all(spec.frames == 360 for spec in SPECS.values()))


if __name__ == "__main__":
    unittest.main()
