#!/usr/bin/env python3
"""Offline resource readiness/protocol checks; no subprocess or inference."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "host_resources", Path(__file__).with_name("host-resource-manager.py")
)
manager = importlib.util.module_from_spec(spec)
spec.loader.exec_module(manager)


class HostResourcesTest(unittest.TestCase):
    def test_swap_occupancy_is_not_a_standalone_blocker(self):
        self.assertEqual(manager.readiness({
            "diskFreeGiB": 41, "memoryFreePercent": 45, "swapUsedMiB": 8775,
        }), [])

    def test_low_disk_or_pressure_blocks(self):
        self.assertEqual(len(manager.readiness({
            "diskFreeGiB": 21, "memoryFreePercent": 12, "swapUsedMiB": 0,
        })), 2)

    def test_normal_unload_and_resident_model_hold(self):
        sample = {"diskFreeGiB": 41, "memoryFreePercent": 45, "swapUsedMiB": 0}
        with patch.object(manager, "measure", return_value=sample), \
                patch.object(manager.time, "sleep"):
            with patch.object(manager, "loaded_models", side_effect=[1, 0]):
                self.assertEqual(manager.prepare(), (sample, []))
            with patch.object(manager, "loaded_models", return_value=1):
                self.assertIn("Ollama", manager.prepare()[1][0])

    def test_unavailable_ollama_preserves_metrics_and_blocks(self):
        sample = {"diskFreeGiB": 41, "memoryFreePercent": 45, "swapUsedMiB": 8775}
        with patch.object(manager, "measure", return_value=sample), \
                patch.object(manager, "loaded_models", side_effect=ConnectionRefusedError):
            measured, reasons = manager.prepare()
        self.assertEqual(measured, sample)
        self.assertIn("Native Ollama inventory unavailable", reasons[0])

    def test_protocol_rejects_mismatch_and_symlink(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            value = {"version": 1, "kind": "generate-storyboard",
                     "jobId": "f8d321d6-9b83-418f-82d5-7b39bbc432e1",
                     "nonce": "a1b321d6-9b83-418f-82d5-7b39bbc432e1"}
            path = directory / (value["jobId"] + "." + value["nonce"] + ".request.json")
            path.write_text(json.dumps(value))
            self.assertEqual(manager.read_request(path), value)
            path.write_text(json.dumps({**value, "kind": "unknown"}))
            self.assertIsNone(manager.read_request(path))
            target = directory / "other.json"
            target.write_text(json.dumps(value))
            path.unlink()
            path.symlink_to(target)
            self.assertIsNone(manager.read_request(path))


if __name__ == "__main__":
    unittest.main()
