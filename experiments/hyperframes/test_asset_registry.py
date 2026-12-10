"""Actual bundled assets and fail-closed private selection contracts."""

import copy
from dataclasses import replace
import unittest

from asset_registry import (
    SelectionHold,
    approved_catalog,
    approved_ids,
    gallery,
    load_registry,
    registry_digest,
    resolve_asset,
    review_template,
)


class AssetRegistryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.assets = load_registry()

    def setUp(self):
        self.review = review_template(self.assets)

    def set_decision(self, identifier, decision):
        entry = next(item for item in self.review["decisions"] if item["id"] == identifier)
        entry["decision"] = decision

    def resolve_database(self):
        return resolve_asset(
            self.assets, self.review, asset_id="tabler:database",
            concept="database", purpose="architecture", style="tabler-outline",
        )

    def test_exact_roster_and_deterministic_digest(self):
        self.assertEqual(len(self.assets), 30)
        self.assertEqual(registry_digest(self.assets), registry_digest(load_registry()))
        for purpose in ("architecture", "conceptual-insert"):
            self.assertEqual(sum(a.purpose == purpose for a in self.assets.values()), 15)
        self.assertTrue(all(a.metadata()["license"] == "MIT" for a in self.assets.values()))

    def test_default_and_rejected_assets_are_not_selectable(self):
        self.assertEqual(approved_ids(self.assets, self.review), frozenset())
        self.assertEqual(approved_catalog(self.assets, self.review, "architecture", "tabler-outline"), [])
        with self.assertRaises(SelectionHold):
            self.resolve_database()
        self.set_decision("tabler:database", "rejected")
        with self.assertRaises(SelectionHold):
            self.resolve_database()

    def test_exact_explicit_approval_exposes_only_metadata(self):
        self.set_decision("tabler:database", "approved")
        self.set_decision("fluent:brain", "approved")
        self.assertEqual(self.resolve_database().id, "tabler:database")
        catalog = approved_catalog(self.assets, self.review, "architecture", "tabler-outline")
        self.assertEqual([a["id"] for a in catalog], ["tabler:database"])
        self.assertEqual(set(catalog[0]), {"id", "category", "concept", "purpose", "style", "sha256"})

    def test_semantic_and_style_mismatch_hold(self):
        self.set_decision("tabler:list", "approved")
        self.set_decision("fluent:brain", "approved")
        for identifier, concept, purpose, style in (
            ("tabler:list", "message-broker", "architecture", "tabler-outline"),
            ("fluent:brain", "brain", "architecture", "tabler-outline"),
            ("fluent:brain", "brain", "conceptual-insert", "tabler-outline"),
            ("aws:ec2", "server", "architecture", "tabler-outline"),
            ("https://example.com/image.svg", "brain", "conceptual-insert", "fluent-color"),
            ("../assets/server.svg", "server", "architecture", "tabler-outline"),
        ):
            with self.subTest(identifier=identifier, concept=concept), self.assertRaises(SelectionHold):
                resolve_asset(self.assets, self.review, asset_id=identifier, concept=concept, purpose=purpose, style=style)

    def test_changed_bytes_or_license_invalidate_review(self):
        self.set_decision("tabler:database", "approved")
        for changed in (
            replace(self.assets["tabler:database"], content=b"changed"),
            replace(self.assets["tabler:database"], license_notice=b"changed"),
            replace(self.assets["tabler:database"], concept="different"),
        ):
            assets = dict(self.assets, **{"tabler:database": changed})
            with self.assertRaisesRegex(RuntimeError, "Stale asset review"):
                approved_ids(assets, self.review)

    def test_invalid_reviews_fail_closed(self):
        for mutation in (
            lambda value: value["decisions"].pop(),
            lambda value: value["decisions"].append(value["decisions"][0]),
            lambda value: value["decisions"][0].update(sha256="0" * 64),
            lambda value: value["decisions"][0].update(purpose="invalid"),
            lambda value: value["decisions"][0].update(decision="yes"),
            lambda value: value.update(version=True),
        ):
            review = copy.deepcopy(self.review)
            mutation(review)
            with self.assertRaises(RuntimeError):
                approved_ids(self.assets, review)

    def test_gallery_has_all_assets_without_executable_code(self):
        document = gallery(self.assets)
        self.assertEqual(document.count("<article>"), 30)
        self.assertNotIn("<script", document)
        for identifier in self.assets:
            self.assertIn('src="assets/' + identifier.replace(":", "-") + '.svg"', document)


if __name__ == "__main__":
    unittest.main()
