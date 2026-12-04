"""Regression tests for the FP-038 source-only evidence acceptance gate."""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "binding", Path(__file__).with_name("fp038-brand-binding.py"))
binding = importlib.util.module_from_spec(spec)
spec.loader.exec_module(binding)


class SourceEvidenceTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.directory = Path(self.temp.name)
        self.outcome = {
            "task": "FP-038", "slice": "2a",
            "commit": "f43e555bcdbc5af5d752ff37b8653c8df3b151db",
            "databaseEvidence": "/private/fixture",
            "databaseManifestSha256": "0" * 64,
        }
        for key in ("passed", "formatPassed", "focusedTestsPassed",
                    "fullRegressionPassed", "visualComparatorTestsPassed",
                    "lintPassed", "typecheckPassed", "freshMigrationVerified",
                    "upgradeMigrationVerified", "immutableVersionHistoryVerified",
                    "concurrentAppendVerified", "productionUnchanged"):
            self.outcome[key] = True
        for key in ("productionMigrationPerformed", "productionDeploymentPerformed",
                    "additionalInference", "draftIntegrationImplemented",
                    "studioIntegrationImplemented", "rendererIntegrationImplemented"):
            self.outcome[key] = False
        for name in binding.SOURCE_FILES - {"outcome.json"}:
            (self.directory / name).write_text("fixture\n")
        self.seal()

    def seal(self):
        (self.directory / "outcome.json").write_text(json.dumps(self.outcome))
        (self.directory / "SHA256SUMS").write_text("".join(
            binding.r.digest(self.directory / name) + "  " + name + "\n"
            for name in sorted(binding.SOURCE_FILES)))

    def test_source_only_accepted(self):
        self.assertEqual(binding.verify_source_evidence(self.directory), self.outcome)

    def test_tampering_rejected(self):
        (self.directory / "lint.log").write_text("changed")
        with self.assertRaises(RuntimeError):
            binding.verify_source_evidence(self.directory)

    def test_missing_entry_rejected(self):
        manifest = self.directory / "SHA256SUMS"
        manifest.write_text("\n".join(line for line in manifest.read_text().splitlines()
                                       if not line.endswith("lint.log")) + "\n")
        with self.assertRaises(RuntimeError):
            binding.verify_source_evidence(self.directory)

    def test_failed_outcome_rejected_even_when_resealed(self):
        self.outcome["fullRegressionPassed"] = False
        self.seal()
        with self.assertRaises(RuntimeError):
            binding.verify_source_evidence(self.directory)

    def test_duplicate_entry_rejected(self):
        manifest = self.directory / "SHA256SUMS"
        manifest.write_text(manifest.read_text() + manifest.read_text().splitlines()[0] + "\n")
        with self.assertRaises(RuntimeError):
            binding.verify_source_evidence(self.directory)


if __name__ == "__main__":
    unittest.main()
