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

    def test_passive_class_styles_and_local_gradients(self):
        svg = b'''<svg xmlns="http://www.w3.org/2000/svg">
        <defs><linearGradient id="paint"><stop offset="0" stop-color="#fff"/></linearGradient>
        <style type="text/css">.cls-1{fill:#fff}.cls-2{fill:url(#paint);stroke:rgb(0,0,0);stroke-width:2}</style></defs>
        <path class="cls-2" d="M0 0L24 24"/></svg>'''
        self.assertIsNone(image_error(svg, ".svg"))

    def test_stylesheet_rejects_external_or_active_features(self):
        for css in (
            '@import "https://example.com/a.css";',
            '.a{fill:url(https://example.com/a.svg)}',
            '.a{fill:url(#missing)}',
            '.a{fill:u\\72l(https://example.com/a.svg)}',
            '.a{fill:u/**/rl(https://example.com/a.svg)}',
            '.a{background-image:url(https://example.com/a.svg)}',
            '.a{animation:move 1s}',
            '@font-face{font-family:a;src:url(https://example.com/a)}',
            '.a{--x:red}',
        ):
            with self.subTest(css=css):
                svg = ('<svg xmlns="http://www.w3.org/2000/svg"><style>' + css + '</style></svg>').encode()
                self.assertIsNotNone(image_error(svg, ".svg"))

    def test_scoped_inkscape_and_rdf_metadata(self):
        svg = b'''<?xml version="1.0" encoding="UTF-8" standalone="no"?>
        <svg xmlns="http://www.w3.org/2000/svg"
          xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"
          xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
          xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
          xmlns:cc="http://creativecommons.org/ns#"
          xmlns:dc="http://purl.org/dc/elements/1.1/">
          <sodipodi:namedview id="base" inkscape:zoom="8"/>
          <metadata><rdf:RDF><cc:Work rdf:about=""><dc:format>image/svg+xml</dc:format>
          <dc:type rdf:resource="http://purl.org/dc/dcmitype/StillImage"/><dc:title/></cc:Work></rdf:RDF></metadata>
          <path style="fill:#326ce5;stroke:none" d="M0 0L24 24"/>
        </svg>'''
        self.assertIsNone(image_error(svg, ".svg"))
        for mutated in (
            svg.replace(b'<sodipodi:namedview id="base" inkscape:zoom="8"/>', b'<sodipodi:namedview><script>1</script></sodipodi:namedview>'),
            svg.replace(b'<sodipodi:namedview id="base" inkscape:zoom="8"/>', b'<g><sodipodi:namedview/></g>'),
            svg.replace(b'<dc:title/>', b'<dc:title><foreignObject/></dc:title>'),
            svg.replace(b'<dc:title/>', b'<dc:title onload="bad"/>'),
            svg.replace(b'<dc:title/>', b'<dc:title href="https://example.com"/>'),
        ):
            self.assertIsNotNone(image_error(mutated, ".svg"))

    def test_declaration_and_encoding_cannot_bypass_validation(self):
        self.assertIsNotNone(image_error(b'<?xml-stylesheet href="https://example.com/a.css"?>' + SVG, ".svg"))
        self.assertIsNotNone(image_error(b'<?other instruction?>' + SVG, ".svg"))
        self.assertIsNotNone(image_error(SVG.decode().encode("utf-16"), ".svg"))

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
