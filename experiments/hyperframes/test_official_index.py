"""Offline contract checks for review grouping; not semantic asset approval."""
import tempfile
from pathlib import Path
import unittest

from index_official_assets import family_key, group_records, gallery, reference_shortlist
from import_official_assets import source_packs


def record(identifier, member, media="image/svg+xml", pack="aws", source="official.zip"):
    path = Path(member)
    return {
        "id": identifier, "providerPack": pack, "sourceMember": member,
        "sourceFilename": source, "nameFromSource": path.stem,
        "categoryFromSource": str(path.parent), "mediaType": media,
        "file": "assets/" + identifier.replace(":", "-") + path.suffix,
    }


class OfficialIndexTests(unittest.TestCase):
    def test_aws_size_and_format_variants_group_with_svg_preferred(self):
        items = [
            record("a", "Compute/32/Arch_Amazon-EC2_32.svg"),
            record("b", "Compute/64/Arch_Amazon-EC2_64.png", "image/png"),
            record("c", "Compute/48/Arch_Amazon-EC2_48.svg"),
        ]
        groups = group_records(items)
        self.assertEqual(len(groups), 1)
        self.assertEqual(groups[0]["previewAssetId"], "c")
        self.assertEqual(set(groups[0]["variantIds"]), {"a", "b", "c"})
        self.assertEqual(groups[0]["selectionStatus"], "HOLD")
        self.assertEqual(groups, group_records(list(reversed(items))))

    def test_distinct_source_contexts_are_never_collapsed(self):
        items = [
            record("a", "Compute/32/Arch_Amazon-EC2_32.svg"),
            record("b", "Compute/32/Arch_Amazon-EC2_Dark_32.svg"),
            record("c", "Storage/32/Arch_Amazon-EC2_32.svg"),
            record("d", "Compute/32/Arch_Amazon-EC2_32.svg", source="other.zip"),
        ]
        self.assertEqual(len(group_records(items)), 4)

    def test_non_aws_marks_remain_separate(self):
        a = record("git:a", "Git_32.svg", pack="git")
        b = record("git:b", "Git_64.svg", pack="git")
        self.assertNotEqual(family_key(a), family_key(b))
        self.assertEqual(len(group_records([a, b])), 2)

    def test_reference_shortlist_does_not_guess_or_approve(self):
        items = [
            record("a", "Compute/64/Arch_AWS-Lambda_64.svg"),
            record("b", "Compute/64/Arch_Amazon-EC2_64.svg"),
            record("c", "Other/64/Arch_Amazon-EC2_64.svg"),
            record("d", "Storage/64/Res_Amazon-Simple-Storage-Service_Bucket_64.svg"),
        ]
        for item in items:
            item["sha256"] = "a" * 64
        result = reference_shortlist(group_records(items), items)
        self.assertEqual(result["aws:lambda"]["matchStatus"], "exact-name-candidate")
        self.assertEqual(result["aws:lambda"]["candidates"][0]["assetId"], "a")
        self.assertEqual(result["aws:ec2"]["matchStatus"], "ambiguous")
        self.assertEqual(result["aws:s3"]["matchStatus"], "missing")
        self.assertTrue(all(entry["selectionStatus"] == "HOLD" for entry in result.values()))

    def test_gallery_escapes_source_names_and_shows_quarantine(self):
        with tempfile.TemporaryDirectory() as name:
            records = [record("a", "Compute/<script>_32.svg")]
            manifest = {
                "assets": records,
                "packs": {p["id"]: {"candidateCount": 1 if p["id"] == "aws" else 0,
                                    "blockedCount": 1 if p["id"] == "aws" else 0,
                                    "status": "partial-review" if p["id"] == "aws" else "missing",
                                    "blocked": [{"reason": "Unsupported SVG element: style"}] if p["id"] == "aws" else []}
                          for p in source_packs()},
            }
            output = gallery(Path(name), manifest, group_records(records))
            self.assertIn("&lt;script&gt;", output)
            self.assertEqual(output.count("<script>"), 1)
            self.assertIn("Unsupported SVG element: style: 1", output)
            self.assertIn("0 approvals", output)
            self.assertIn("script-src 'sha256-", output)


if __name__ == "__main__":
    unittest.main()
