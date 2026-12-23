"""Domain-neutral speech timing and measured narration cue contracts."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
import wave

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from framepilot_video import narration


def wav(path, samples):
    with wave.open(str(path),"wb") as stream:
        stream.setnchannels(1)
        stream.setsampwidth(2)
        stream.setframerate(24000)
        stream.writeframes(b"\x01\x00"*samples)


class DocumentaryNarrationTests(unittest.TestCase):
    def test_domain_neutral_exact_cues_and_pcm(self):
        with tempfile.TemporaryDirectory() as name:
            root=Path(name)
            sources=[root/"a.wav",root/"b.wav"]
            for path,samples in zip(sources,(48000,72000)):
                wav(path,samples)
            beats=[{"caption":"First sentence."},{"caption":"Second sentence."}]
            measured, output, cues=narration.assemble_timed_cues(beats,sources,root)
            self.assertEqual(beats,[{"caption":"First sentence."},{"caption":"Second sentence."}])
            self.assertNotIn("edge",cues[0])
            self.assertEqual(cues[0]["speechStartSample"],4800)
            self.assertEqual(cues[1]["startFrame"],measured[0]["frames"])
            self.assertEqual(cues[1]["speechEndSample"]-cues[1]["speechStartSample"],72000)
            self.assertEqual(narration.pcm_from_wav(output)[1],cues[-1]["endFrame"]*800)
            self.assertEqual(json.loads((root/"timing.json").read_text()),cues)
            self.assertIn("Second sentence.",(root/"captions.srt").read_text())

    def test_legacy_edge_and_validation_precede_writes(self):
        with tempfile.TemporaryDirectory() as name:
            root=Path(name)
            path=root/"speech.wav"
            wav(path,48000)
            beats=[{"edge":"route","frames":100,"caption":"One sentence."}]
            def reject(measured):
                self.assertEqual(measured[0]["edge"],"route")
                raise RuntimeError("Reject measured plan")
            with self.assertRaises(RuntimeError):
                narration.assemble_timed_cues(beats,[path],root,validate_measured=reject)
            self.assertFalse((root/"narration.wav").exists())
            _,_,cues=narration.assemble_timed_cues(beats,[path],root)
            self.assertEqual(cues[0]["edge"],"route")

    def test_shared_multi_scene_exact_cue_roster(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            beats = [
                {"caption": f"Measured narration sentence {i + 1}."}
                for i in range(16)
            ]
            sources = []
            sample_counts = []

            for i in range(16):
                source = root / f"speech-{i}.wav"
                samples = 24000 + i * 800
                wav(source, samples)
                sources.append(source)
                sample_counts.append(samples)

            original = [dict(beat) for beat in beats]

            measured, output, cues = narration.assemble_timed_cues(
                beats, sources, root
            )

            self.assertEqual(beats, original)
            self.assertEqual(len(measured), 16)
            self.assertEqual(len(cues), 16)
            self.assertEqual(
                [cue["caption"] for cue in cues],
                [beat["caption"] for beat in beats],
            )

            for i, cue in enumerate(cues):
                self.assertEqual(
                    cue["speechEndSample"] - cue["speechStartSample"],
                    sample_counts[i],
                )
                self.assertGreater(
                    cue["endFrame"], cue["startFrame"]
                )
                if i:
                    self.assertEqual(
                        cue["startFrame"], cues[i - 1]["endFrame"]
                    )

            with wave.open(str(output), "rb") as stream:
                self.assertEqual(stream.getframerate(), 24000)
                self.assertEqual(stream.getnchannels(), 1)
                self.assertEqual(stream.getsampwidth(), 2)
                self.assertEqual(
                    stream.getnframes(),
                    cues[-1]["endFrame"] * 800,
                )
            self.assertEqual(
                json.loads((root / "timing.json").read_text()),
                cues,
            )
            self.assertIn(
                beats[-1]["caption"],
                (root / "captions.srt").read_text(),
            )
