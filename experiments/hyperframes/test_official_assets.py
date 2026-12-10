"""Offline official-archive importer contract tests; no vendor network calls."""
import tempfile
from pathlib import Path
import unittest
import zipfile

from import_official_assets import image_error, import_pack, source_packs, safe_member, should_consider
from fetch_official_assets import fetch
from unittest.mock import patch

SVG = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0L24 24"/></svg>'


class OfficialAssetsTests(unittest.TestCase):
    def setUp(self):
        self.packs = {pack["id"]: pack for pack in source_packs()}

    def test_requested_source_coverage(self):
        for name in ("aws", "azure", "gcp", "kubernetes", "kubernetes-brand", "docker", "git", "openai", "anthropic", "kafka", "aws-brand", "microsoft-brand", "google-brand"):
            self.assertIn(name, self.packs)
        self.assertEqual(self.packs["azure"]["downloads"], [])
        self.assertEqual(self.packs["openai"]["downloads"], [])
        self.assertTrue(all(pack["source"].startswith("https://") for pack in self.packs.values()))

    def test_passive_svg_validation(self):
        self.assertIsNone(image_error(SVG, ".svg"))
        for content in (
            b'<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>',
            b'<svg xmlns="http://www.w3.org/2000/svg"><use href="https://example.com"/></svg>',
            b'<svg xmlns="http://www.w3.org/2000/svg"><path onload="x"/></svg>',
            b'<svg xmlns="http://www.w3.org/2000/svg"><path fill="url(https://example.com)"/></svg>',
            b'<!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg"/>',
        ):
            self.assertIsNotNone(image_error(content, ".svg"))

    def test_unsafe_paths(self):
        for name in ("../escape.svg", "/absolute.svg", "C:/file.svg", "a\\b.svg", "a//b.svg"):
            self.assertFalse(safe_member(name))
        self.assertTrue(safe_member("Compute/EC2.svg"))

    def test_import_preserves_exact_bytes_and_holds_unsafe(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            folder = root / "inbox"
            folder.mkdir()
            target = root / "target"
            (target / "assets").mkdir(parents=True)
            with zipfile.ZipFile(folder / "official.zip", "w") as archive:
                archive.writestr("Compute/EC2.svg", SVG)
                archive.writestr("Storage/S3.svg", SVG)
                archive.writestr("../escape.svg", SVG)
                archive.writestr("unsafe.svg", b"<script>bad</script>")
            items, blocked, sources = import_pack(self.packs["aws"], folder, target)
            self.assertEqual(len(items), 2)
            self.assertEqual(len(blocked), 2)
            self.assertEqual(len(sources), 1)
            self.assertEqual(len({item["id"] for item in items}), 2)
            for item in items:
                self.assertEqual((target / item["file"]).read_bytes(), SVG)
                self.assertFalse(item["editorialApproval"])
                self.assertFalse(item["rightsApproval"])
                self.assertEqual(item["selectionStatus"], "HOLD")
            self.assertFalse((root / "escape.svg").exists())

    def test_missing_pack_is_not_imported(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            self.assertEqual(import_pack(self.packs["azure"], root / "missing", root), ([], [], []))

    def test_press_kit_excludes_unrelated_photos_and_fonts(self):
        pack = self.packs["anthropic"]
        self.assertTrue(should_consider(pack, "Claude logos/Claude-Spark.svg"))
        self.assertFalse(should_consider(pack, "Anthropic/headshots/CEO.png"))
        self.assertFalse(should_consider(pack, "Anthropic/fonts/font.ttf"))

    def test_existing_download_is_not_overwritten(self):
        with tempfile.TemporaryDirectory() as name:
            destination = Path(name) / "pack.zip"
            destination.write_bytes(b"existing")
            with patch("fetch_official_assets.subprocess.run") as run:
                fetch("https://example.com/pack.zip", destination)
            run.assert_not_called()
            self.assertEqual(destination.read_bytes(), b"existing")


if __name__ == "__main__":
    unittest.main()
