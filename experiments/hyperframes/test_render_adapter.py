"""Offline contract tests; the real browser render remains a separate gate."""

import copy
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import render_adapter as adapter


class RenderAdapterTests(unittest.TestCase):
    def setUp(self):
        self.spec = adapter.RenderSpec(1920, 1080, 708)
        self.media = {
            "streams": [
                {
                    "codec_type": "video", "codec_name": "h264",
                    "width": 1920, "height": 1080, "avg_frame_rate": "30/1",
                    "nb_read_frames": "708", "duration": "23.6",
                    "start_time": "0",
                },
                {
                    "codec_type": "audio", "codec_name": "aac",
                    "sample_rate": "24000", "channels": 1,
                    "duration": "23.6", "start_time": "0",
                },
            ],
            "format": {"duration": "23.6"},
        }

    def test_supported_scene_bounds(self):
        self.assertEqual(self.spec.seconds, 23.6)
        self.assertEqual(adapter.RenderSpec(1080, 1920, 3600).seconds, 120)
        for args in [
            (720, 1280, 708), (1920, 1080, 0), (1920, 1080, 3601),
            (1920, 1080, True), (1920, 1080, 708, 24),
        ]:
            with self.subTest(args=args), self.assertRaises(RuntimeError):
                adapter.RenderSpec(*args)

    def test_exact_media_contract(self):
        with patch.object(adapter, "probe", return_value=self.media):
            self.assertEqual(adapter.verify_video(Path("fixture"), self.spec, True), self.media)
        for index, key, value in [
            (0, "width", 1080), (0, "nb_read_frames", "707"),
            (0, "avg_frame_rate", "25/1"), (0, "duration", "23.1"),
            (0, "start_time", "0.5"), (1, "channels", 2),
            (1, "sample_rate", "48000"), (1, "duration", "24.0"),
        ]:
            changed = copy.deepcopy(self.media)
            changed["streams"][index][key] = value
            with self.subTest(key=key), patch.object(adapter, "probe", return_value=changed):
                with self.assertRaises(RuntimeError):
                    adapter.verify_video(Path("fixture"), self.spec, True)
        silent = copy.deepcopy(self.media)
        silent["streams"].pop()
        with patch.object(adapter, "probe", return_value=silent):
            adapter.verify_video(Path("fixture"), self.spec, False)
            with self.assertRaises(RuntimeError):
                adapter.verify_video(Path("fixture"), self.spec, True)

    def test_reject_workspace_and_existing_render(self):
        with self.assertRaisesRegex(RuntimeError, "External staging"):
            adapter.render_reviewed_silent(adapter.ROOT, Path("cli"), self.spec)
        with tempfile.TemporaryDirectory() as name:
            path = Path(name)
            (path / "index.html").write_text("<html></html>")
            (path / "silent.mp4").touch()
            with self.assertRaisesRegex(RuntimeError, "already exists"):
                adapter.render_reviewed_silent(path, Path("cli"), self.spec)

    def test_audit_failure_retained_without_approval(self):
        with tempfile.TemporaryDirectory() as name:
            path = Path(name)
            (path / "index.html").write_text("<html></html>")
            with patch.object(
                adapter, "run",
                side_effect=[None, subprocess.CalledProcessError(2, ["check"], output=b"issues"), None],
            ) as execute, patch.object(adapter, "verify_video") as verify:
                result = adapter.render_reviewed_silent(path, Path("cli"), self.spec)
            self.assertEqual(result["browserCheckExitCode"], 2)
            self.assertEqual((path / "browser-check.log").read_bytes(), b"issues")
            self.assertEqual(execute.call_count, 3)
            verify.assert_called_once_with(path.resolve() / "silent.mp4", self.spec, False)

    def test_strict_browser_gate_stops_before_render_and_retains_audit(self):
        with tempfile.TemporaryDirectory() as name:
            path = Path(name)
            (path / "index.html").write_text("<html></html>")
            with patch.object(
                adapter, "run",
                side_effect=[None, subprocess.CalledProcessError(1, ["check"], output=b"issues")],
            ) as execute, patch.object(adapter, "verify_video") as verify:
                with self.assertRaisesRegex(RuntimeError, "Browser validation failed"):
                    adapter.render_reviewed_silent(path, Path("cli"), self.spec, require_browser_pass=True)
            self.assertEqual((path / "browser-check.log").read_bytes(), b"issues")
            self.assertEqual(execute.call_count, 2)
            verify.assert_not_called()
            self.assertFalse((path / "silent.mp4").exists())

    def test_narration_mismatch_blocks_result(self):
        with tempfile.TemporaryDirectory() as name:
            path = Path(name)
            with patch.object(adapter, "verify_video"), patch.object(adapter, "run"):
                with patch.object(adapter, "decoded_audio_sha", side_effect=["original", "changed"]):
                    with self.assertRaisesRegex(RuntimeError, "Decoded narration changed"):
                        adapter.attach_original_narration(
                            path / "silent", path / "original", path / "final", self.spec
                        )

    def test_environment_filter_and_timeout(self):
        with patch.dict(os.environ, {"AI_GATEWAY_API_KEY": "test-not-a-real-key"}):
            result = adapter.run(
                [sys.executable, "-c", "import os; print('AI_GATEWAY_API_KEY' in os.environ)"],
                capture=True,
            )
        self.assertEqual(result.strip(), b"False")
        with self.assertRaises(subprocess.TimeoutExpired):
            adapter.run([sys.executable, "-c", "import time; time.sleep(10)"], timeout=0.1)


if __name__ == "__main__":
    unittest.main()
