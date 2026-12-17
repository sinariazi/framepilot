"""Shared loudness parsing and policy, without model or rendering dependencies."""
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from framepilot_video import audio_mastering as audio


class AudioMasteringTests(unittest.TestCase):
    def stats(self, loudness="-24.07", peak="-6.08"):
        return dict(input_i=loudness, input_tp=peak, input_lra="1.50",
                    input_thresh="-34.28", target_offset="0.18")

    def test_measurement_parser_and_shared_legacy_filter(self):
        stats = self.stats()
        self.assertEqual(audio.parse_loudness("FFmpeg\n" + json.dumps(stats)), stats)
        self.assertTrue(audio.measured_filter((-14,-1.5,7), stats).startswith(
            "loudnorm=I=-14:TP=-1.5:LRA=7:linear=true"))
        self.assertIn("measured_I=-24.07", audio.measured_filter(audio.TARGET, stats))

    def test_rejects_nonfinite_or_incomplete_measurement(self):
        for value in ("", "{}", json.dumps(self.stats("-inf")), json.dumps(self.stats("nan"))):
            with self.assertRaises((ValueError, KeyError)):
                audio.parse_loudness(value)

    def test_loudness_gate(self):
        self.assertTrue(audio.mastering_pass(self.stats("-16.03","-1.90")))
        self.assertFalse(audio.mastering_pass(self.stats("-24.07","-6.08")))
        self.assertFalse(audio.mastering_pass(self.stats("-16","-0.8")))
        self.assertFalse(audio.mastering_pass(self.stats("nan","-2")))

    def test_invalid_timeline_fails_before_touching_media(self):
        with self.assertRaises(ValueError):
            audio.master("missing.mp4", "missing-output.mp4", 0, 30, 1920, 1080)
