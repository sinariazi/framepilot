"""Offline contracts for the full documentary chapter compiler."""
import unittest

from full_documentary_preview import CHAPTERS, SCENES, chapter_speech, composition, illustration
from render_adapter import RenderSpec


def fixture():
    shots=[{} for _ in range(3)]
    for index,scene in enumerate(SCENES):
        shots.append({"id":f"shot-{index+4:02d}","chapter":CHAPTERS[index//3],"sceneType":scene[0],
                      "narration":"A client sends a request. Now the address changes.",
                      "cue":"Now the address"})
    return {"shots":shots}


class FullDocumentaryTests(unittest.TestCase):
    def test_all_chapters_have_exact_narration_splits(self):
        plan=fixture()
        for chapter in CHAPTERS:
            speech,mapping=chapter_speech(plan,chapter)
            self.assertEqual(len(speech["beats"]),6)
            self.assertEqual(len(mapping),6)
            for i in range(3):
                self.assertEqual(" ".join(b["caption"] for b in speech["beats"][2*i:2*i+2]),
                                 "A client sends a request. Now the address changes.")
                self.assertEqual(mapping[2*i+1],{"shot":i,"action":True})
        plan["shots"][3]["cue"]="absent cue"
        with self.assertRaises(RuntimeError):
            chapter_speech(plan,"problem")

    def test_retained_documentary_punctuation_survives_speech_and_html(self):
        plan=fixture()
        shot=plan["shots"][14]
        shot["narration"]="That is the practical value of this abstraction. You're no longer chasing individual Pods; you're managing a more stable destination for your application's requests."
        shot["cue"]="a more stable destination"
        speech,mapping=chapter_speech(plan,"takeaway")
        self.assertIn("Pods;",speech["beats"][4]["caption"])
        self.assertEqual(" ".join(b["caption"] for b in speech["beats"][4:]),shot["narration"])
        self.assertEqual(mapping[5],{"shot":2,"action":True})
        shots=[{"start":i*10,"end":(i+1)*10,"cue":i*10+5} for i in range(3)]
        cues=[{"startFrame":i*150,"endFrame":(i+1)*150,"caption":b["caption"]} for i,b in enumerate(speech["beats"])]
        output=composition(RenderSpec(1920,1080,900),"takeaway",shots,cues)
        self.assertIn("Pods;",output)
        for invalid in ("<script>", "{code}", "`command`"):
            shot["narration"]="A client sends "+invalid+". Now the address changes."
            shot["cue"]="Now the address"
            with self.assertRaises(RuntimeError):
                chapter_speech(plan,"takeaway")

    def test_all_chapter_compositions_use_local_trusted_assets(self):
        shots=[{"start":i*10,"end":(i+1)*10,"cue":i*10+5} for i in range(3)]
        cues=[{"startFrame":i*150,"endFrame":(i+1)*150,"caption":"A request"} for i in range(6)]
        for chapter in CHAPTERS:
            document=composition(RenderSpec(1920,1080,900),chapter,shots,cues)
            self.assertIn('data-duration="30.0"',document)
            self.assertEqual(document.count('<section class="scene"'),3)
            self.assertEqual(document.count('class="subtitle"'),6)
            self.assertIn('window.__timelines.main=tl',document)
            self.assertNotIn('https://',document)
            if chapter!="takeaway":
                self.assertIn("url(#arrow-0)",document)
        self.assertIn("ready: false",illustration(4))
        self.assertIn("A FAILED",illustration(7))
        self.assertIn("B: NEW REQUEST",illustration(7))
        self.assertIn("failed-packet",illustration(7))
        self.assertIn("retry-packet",illustration(7))
        self.assertIn("Guaranteed availability",illustration(10))
        self.assertEqual(illustration(11).count('class="rack"'),5)

if __name__=="__main__":
    unittest.main()
