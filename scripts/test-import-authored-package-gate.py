"""No database/API or inference: exercise the canonical import preflight boundary."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).with_name("import-authored-storyboard.py")
SPEC = importlib.util.spec_from_file_location("import_authored_storyboard", SCRIPT)
IMPORTER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(IMPORTER)


class ImportGateTest(unittest.TestCase):
    def test_legacy_receipt_does_not_invoke_node(self):
        with tempfile.TemporaryDirectory() as directory:
            p = Path(directory) / "storyboard.json"
            (p.parent / "authoring-receipt.json").write_text(json.dumps({}))
            with patch.object(IMPORTER.subprocess, "run") as run:
                IMPORTER.validate_sealed_package(p)
                run.assert_not_called()

    def test_sealed_gate_failure_prevents_any_api_call(self):
        with tempfile.TemporaryDirectory() as directory:
            p = Path(directory) / "storyboard.json"
            p.write_text("{}")
            (p.parent / "authoring-receipt.json").write_text(json.dumps({"authoringGateVersion": 1}))
            with patch.object(
                IMPORTER.subprocess, "run",
                side_effect=IMPORTER.subprocess.CalledProcessError(1, ["node"]),
            ) as run, patch.object(IMPORTER, "api") as api:
                with self.assertRaises(IMPORTER.subprocess.CalledProcessError):
                    IMPORTER.create(p)
                run.assert_called_once()
                api.assert_not_called()

    def test_unknown_version_fails_closed(self):
        with tempfile.TemporaryDirectory() as directory:
            p = Path(directory) / "storyboard.json"
            (p.parent / "authoring-receipt.json").write_text(json.dumps({"authoringGateVersion": 2}))
            with patch.object(IMPORTER.subprocess, "run") as run:
                with self.assertRaises(RuntimeError):
                    IMPORTER.validate_sealed_package(p)
                run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
