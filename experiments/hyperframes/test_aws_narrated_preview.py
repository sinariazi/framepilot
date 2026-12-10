"""Measured speech contracts, using synthetic PCM; no model calls in unit tests."""
import copy
from pathlib import Path
import tempfile
import unittest
import wave

from aws_narrated_preview import FIXTURE, LEAD, TAIL, SAMPLES_PER_FRAME, assemble, beat_timing, pcm_from_wav, timestamp
from aws_plan_preview import validate_plan, d2_source, document
from render_adapter import RenderSpec, read_json


def write_wav(path, count, rate=24000, sample=b"\x01\x00"):
    with wave.open(str(path), "wb") as stream:
        stream.setnchannels(1)
        stream.setsampwidth(2)
        stream.setframerate(rate)
        stream.writeframes(sample * count)


class NarratedPreviewTests(unittest.TestCase):
    def setUp(self):
        self.plan = read_json(FIXTURE)

    def test_authored_full_request_response(self):
        validate_plan(self.plan)
        self.assertEqual(len(self.plan["beats"]), 10)
        pairs = {(e["from"], e["to"]) for e in self.plan["edges"]}
        for a, b in (("client", "gateway"), ("gateway", "function"), ("function", "store")):
            self.assertIn((a, b), pairs)
            self.assertIn((b, a), pairs)
        self.assertIn('n1 -> n0: "HTTP response"', d2_source(self.plan, "right", "response"))

    def test_frame_quantization_never_truncates(self):
        for count in (1, 12345, 100000, 240000):
            frames, tail = beat_timing(count)
            self.assertGreaterEqual(tail, TAIL)
            self.assertEqual(frames * SAMPLES_PER_FRAME, count + LEAD + tail)
            self.assertGreaterEqual(frames, 75)
        with self.assertRaises(RuntimeError):
            beat_timing(360 * SAMPLES_PER_FRAME)
        with self.assertRaises(RuntimeError):
            beat_timing(0)

    def test_version_two_duration_and_caption_bounds(self):
        changed = copy.deepcopy(self.plan)
        changed["beats"][0]["frames"] = 361
        with self.assertRaises(RuntimeError):
            validate_plan(changed)
        changed = copy.deepcopy(self.plan)
        for beat in changed["beats"]:
            beat["frames"] = 300
        with self.assertRaises(RuntimeError):
            validate_plan(changed)
        changed = copy.deepcopy(self.plan)
        changed["beats"][0]["caption"] = "a" * 181
        with self.assertRaises(RuntimeError):
            validate_plan(changed)

    def test_actual_pcm_assembly_and_exact_cue_boundaries(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            counts = [100000 + i * 937 for i in range(10)]
            wavs = []
            for i, count in enumerate(counts):
                path = root / f"beat-{i}.wav"
                write_wav(path, count)
                wavs.append(path)
            measured, output, cues = assemble(self.plan, wavs, root)
            frames = sum(b["frames"] for b in measured["beats"])
            with wave.open(str(output), "rb") as stream:
                count = stream.getnframes()
                pcm = stream.readframes(count)
            self.assertEqual(count, frames * SAMPLES_PER_FRAME)
            self.assertEqual(cues[0]["startFrame"], 0)
            self.assertEqual(cues[-1]["endFrame"], frames)
            for i, cue in enumerate(cues):
                self.assertEqual(cue["speechEndSample"] - cue["speechStartSample"], counts[i])
                self.assertEqual(pcm[cue["speechStartSample"]*2:cue["speechEndSample"]*2], b"\x01\x00" * counts[i])
                self.assertEqual(pcm[(cue["startFrame"]*SAMPLES_PER_FRAME)*2:cue["speechStartSample"]*2], b"\0" * (LEAD*2))
                if i:
                    self.assertEqual(cue["startFrame"], cues[i-1]["endFrame"])
            self.assertIn(timestamp(frames), (root / "captions.srt").read_text())
            self.assertEqual(self.plan["beats"][0]["frames"], 120)
            self.assertIn('data-duration="' + str(frames / 30) + '"', document(measured, RenderSpec(1080, 1920, frames)))

    def test_invalid_speech_is_rejected(self):
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / "bad.wav"
            write_wav(path, 800, rate=16000)
            with self.assertRaises(RuntimeError):
                pcm_from_wav(path)
            write_wav(path, 800, sample=b"\0\0")
            with self.assertRaises(RuntimeError):
                pcm_from_wav(path)
            with self.assertRaises(RuntimeError):
                assemble(self.plan, [], Path(name))


if __name__ == "__main__":
    unittest.main()
