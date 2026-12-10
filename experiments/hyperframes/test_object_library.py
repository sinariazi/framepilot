"""Offline contract checks for pinned art preparation and D2 inputs."""

import unittest

from prepare_object_library import (
    catalog_html,
    get_pinned,
    git_blob,
    load_bundles,
    read_manifest,
    verify_svg,
)
from prepare_d2_diagrams import diagram_source


def svg(body):
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">'
        + body + "</svg>"
    ).encode()


class ObjectLibraryTests(unittest.TestCase):
    def test_exact_pinned_roster(self):
        manifest = read_manifest()
        self.assertEqual(len(manifest["assets"]), 15)
        self.assertEqual(manifest["license"], "MIT")
        self.assertEqual(manifest["status"], "review-candidate")
        self.assertIn("fluent:brain", {a["id"] for a in manifest["assets"]})
        for item in manifest["assets"]:
            self.assertRegex(item["gitBlobSha"], r"^[0-9a-f]{40}$")

    def test_git_blob_hash(self):
        self.assertEqual(git_blob(b"hello\n"), "ce013625030ba8dba906f756967f9e9ca394464a")

    def test_unapproved_source_path_rejected(self):
        for path, digest in (
            ("https://example.com/image.svg", "a" * 40),
            ("assets/../../Color/x_color.svg", "a" * 40),
            ("LICENSE", "bad"),
        ):
            with self.subTest(path=path), self.assertRaises(RuntimeError):
                get_pinned(path, digest, {})

    def test_actual_bundled_artwork_and_license(self):
        manifest = read_manifest()
        sources = load_bundles()
        self.assertEqual(len(sources), 16)
        license_file = manifest["licenseFile"]
        notice = get_pinned(license_file["path"], license_file["gitBlobSha"], sources)
        self.assertIn(b"Microsoft Corporation", notice)
        for item in manifest["assets"]:
            with self.subTest(asset=item["id"]):
                verify_svg(get_pinned(item["path"], item["gitBlobSha"], sources))

    def test_missing_or_changed_bundled_source_rejected(self):
        manifest = read_manifest()
        item = manifest["assets"][0]
        with self.assertRaisesRegex(RuntimeError, "Missing bundled artwork"):
            get_pinned(item["path"], item["gitBlobSha"], {})
        sources = load_bundles()
        sources[item["path"]] += " "
        with self.assertRaisesRegex(RuntimeError, "Upstream blob mismatch"):
            get_pinned(item["path"], item["gitBlobSha"], sources)

    def test_gradients_and_local_filters_are_allowed(self):
        verify_svg(svg(
            '<defs><linearGradient id="color"><stop offset="0" stop-color="#fff"/>'
            '</linearGradient><filter id="shadow"><feGaussianBlur stdDeviation="1"/>'
            '</filter></defs><rect width="32" height="32" '
            'fill="url(#color)" filter="url(#shadow)"/>'
        ))

    def test_reject_active_or_external_svg(self):
        for body in (
            "<script>1</script>",
            "<foreignObject/>",
            '<image href="https://example.com/image.svg"/>',
            '<path d="M0 0" onload="alert(1)"/>',
            '<path d="M0 0" fill="url(https://example.com/x)"/>',
            '<path d="M0 0" fill="url(#missing)"/>',
            '<use href="file:///tmp/x.svg"/>',
        ):
            with self.subTest(body=body), self.assertRaises(RuntimeError):
                verify_svg(svg(body))

    def test_catalog_escapes_text(self):
        output = catalog_html([{
            "id": "fluent:laptop",
            "category": "<script>alert(1)</script>",
            "file": "objects/laptop.svg",
        }])
        self.assertIn('src="objects/laptop.svg"', output)
        self.assertIn("&lt;script&gt;", output)
        self.assertNotIn("<script>", output)


class D2SourceTests(unittest.TestCase):
    def test_same_topology_with_auto_layout_direction(self):
        horizontal = diagram_source("right")
        vertical = diagram_source("down")
        self.assertEqual(horizontal.replace("direction: right", "direction: down", 1), vertical)
        for connection in (
            "client -> application.balancer: HTTPS",
            "balancer -> api_a: route",
            "balancer -> api_b: route",
            "api_a -> database: query",
            "api_b -> database: query",
        ):
            self.assertIn(connection, horizontal)
        self.assertIn("shape: cylinder", horizontal)
        self.assertNotIn("https://", horizontal)
        with self.assertRaises(RuntimeError):
            diagram_source("untrusted")


if __name__ == "__main__":
    unittest.main()
