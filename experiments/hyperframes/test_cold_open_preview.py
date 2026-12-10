"""Offline cold-open composition and cue tests; no local model or render."""
from pathlib import Path
import tempfile
import unittest
import wave

from cold_open_preview import composition, sound_effects, speech_plan, timings
from render_adapter import RenderSpec
from revise_documentary import EDITS


def opening():
    return {"shots": [
        {"chapter":"coldOpen","sceneType":"environment",
         "narration":EDITS[("coldOpen",0)]["narration"],"cue":"vanishes into a void"},
        {"chapter":"coldOpen","sceneType":"conceptual",
         "narration":EDITS[("coldOpen",1)]["narration"],"cue":"ephemeral nature of Pods"},
        {"chapter":"coldOpen","sceneType":"typography",
         "narration":"Today, we're going to look under the hood at how Kubernetes handles this chaos. We'll explore how Services provide a steady hand in a shifting landscape.",
         "cue":"steady hand"},
    ]}


class ColdOpenTests(unittest.TestCase):
    def test_speech_split_preserves_words_and_cue_onsets(self):
        plan = opening()
        speech, mapping = speech_plan(plan)
        self.assertEqual(len(speech["beats"]),6)
        for i, shot in enumerate(plan["shots"]):
            first, second = speech["beats"][2*i:2*i+2]
            self.assertEqual(first["caption"]+" "+second["caption"],shot["narration"])
            self.assertTrue(second["caption"].startswith(shot["cue"]))
            self.assertEqual(mapping[2*i+1],{"shot":i,"action":True})
        plan["shots"][0]["cue"]="absent cue"
        with self.assertRaises(RuntimeError):
            speech_plan(plan)

    def test_measured_timing_and_html(self):
        speech, mapping = speech_plan(opening())
        beats = [{"startFrame":i*180,"endFrame":(i+1)*180,
                  "speechStartSample":i*180*800+4800,"caption":b["caption"]}
                 for i,b in enumerate(speech["beats"])]
        shots = timings({"beats":beats},mapping)
        self.assertAlmostEqual(shots[0]["cue"],6.2)
        self.assertEqual(shots[-1]["end"],36)
        output = composition(RenderSpec(1920,1080,1080),shots,beats)
        self.assertIn('data-duration="36.0"',output)
        self.assertIn("Connection lost",output)
        self.assertIn("10.0.0.12",output)
        self.assertIn("10.0.0.27",output)
        self.assertIn("window.__timelines.main=tl",output)
        self.assertNotIn("https://",output)
        self.assertNotIn("Buy Now",output)

    def test_original_effects_have_exact_duration_and_bounded_peak(self):
        shots = [{"cue":2.0},{"cue":4.0},{"cue":6.0}]
        with tempfile.TemporaryDirectory() as name:
            path=Path(name)/"effects.wav"
            sound_effects(path,shots,240)
            with wave.open(str(path),"rb") as wav:
                self.assertEqual(wav.getnframes(),240*800)
                self.assertEqual(wav.getframerate(),24000)
                self.assertEqual(wav.getnchannels(),1)
                data=wav.readframes(wav.getnframes())
            self.assertEqual(data[:2*24000*2],b"\0"*(2*24000*2))
            self.assertTrue(any(data))
            import struct
            self.assertLessEqual(max(abs(v[0]) for v in struct.iter_unpack("<h",data)),1200)


if __name__ == "__main__":
    unittest.main()
