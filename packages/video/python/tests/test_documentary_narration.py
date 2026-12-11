"""Domain-neutral speech timing and authored psychology cue contract."""
import json
from pathlib import Path
import runpy
import sys
import tempfile
import unittest
import wave

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from framepilot_video import narration, runtime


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

    def test_psychology_plan_and_exact_cue_roster(self):
        module=runpy.run_path(str(runtime.ROOT/"scripts/fp060-psychology-atelier.py"))
        plan=module["story"]()
        captions=[c for scene in plan["scenes"] for c in scene["captions"]]
        self.assertEqual(len(captions),16)
        cues=[{"beat":i,"caption":caption,"startFrame":i*135,"endFrame":(i+1)*135,
               "speechStartSample":i*135*800+4800,"speechSamples":94000,
               "speechEndSample":i*135*800+4800+94000}
              for i,caption in enumerate(captions)]
        self.assertEqual(module["validate_cues"](cues,plan),2160)
        cues[1]["startFrame"]+=1
        with self.assertRaises(RuntimeError):
            module["validate_cues"](cues,plan)
