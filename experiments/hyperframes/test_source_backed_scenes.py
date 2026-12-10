"""Offline source-artwork scene contracts; no model, browser or render."""
import copy
import unittest

from source_backed_scenes import SCENES, CONCEPTS, composition, graph, validate_scene
from render_adapter import RenderSpec
from source_backed_documentary import ASSET_SHA, verify_cues


class SourceBackedSceneTests(unittest.TestCase):
    def test_exact_pilot_roster_resolves_existing_asset_concepts(self):
        self.assertEqual(len(SCENES),15)
        self.assertEqual(set(ASSET_SHA),CONCEPTS)
        self.assertEqual({n["concept"] for s in SCENES for n in s["nodes"]},CONCEPTS)
        for value in SCENES:
            validate_scene(value,CONCEPTS)
        with self.assertRaisesRegex(RuntimeError,"Missing source-backed object"):
            validate_scene(SCENES[0],{"generic:client"})

    def test_rejects_unregistered_artwork_and_invalid_graph(self):
        mutations=(
            lambda s:s["nodes"][0].update(concept="generated:client"),
            lambda s:s["nodes"][0].update(concept="https://example.invalid/icon.svg"),
            lambda s:s["nodes"][0].update(position="invented"),
            lambda s:s["nodes"][0].update(id="bad id"),
            lambda s:s.update(initialRoute=["old","client"]),
            lambda s:s.update(after=[("client","missing")]),
            lambda s:s.update(show=["old"]),
        )
        for mutation in mutations:
            value=copy.deepcopy(SCENES[0])
            mutation(value)
            with self.subTest(mutation=mutation),self.assertRaises(RuntimeError):
                validate_scene(value,CONCEPTS)

    def test_every_chapter_uses_source_icons_and_escaped_data(self):
        shots=[{"start":i*10,"end":(i+1)*10,"cue":i*10+5} for i in range(3)]
        cues=[{"startFrame":i*150,"endFrame":(i+1)*150,"caption":"A request <example>"} for i in range(6)]
        for i in range(5):
            output=composition(RenderSpec(1920,1080,900),SCENES[i*3:i*3+3],shots,cues,CONCEPTS)
            self.assertEqual(output.count('<section class="scene"'),3)
            self.assertEqual(output.count('class="subtitle"'),6)
            self.assertIn("./icons/kubernetes-pod.svg",output)
            self.assertIn("Illustrative architecture and addresses",output)
            self.assertIn("A request &lt;example&gt;",output)
            self.assertNotIn("https://",output)
            self.assertNotIn("serverroom",output)
            self.assertNotIn("NORTH / SHOP",output)
        self.assertIn("failed-edge",graph(SCENES[0],0))
        self.assertIn("packet-a",graph(SCENES[10],0))
        self.assertIn("packet-b",graph(SCENES[10],0))
        mechanism=composition(RenderSpec(1920,1080,900),SCENES[6:9],shots,cues,CONCEPTS)
        self.assertIn("conditions.ready",mechanism)
        self.assertIn("Simplified example of EndpointSlice data",mechanism)
        self.assertIn('textContent:value',mechanism)

    def test_retained_cue_boundaries_and_caption_identity(self):
        speech={"beats":[{"caption":f"Chunk {i}","edge":"request"} for i in range(6)]}
        cues=[{"beat":i,"edge":"request","caption":b["caption"],"startFrame":i*150,
               "endFrame":(i+1)*150,"speechStartSample":i*150*800+4800,
               "speechEndSample":i*150*800+4800+24000,"speechSamples":24000}
              for i,b in enumerate(speech["beats"])]
        mapping=[{"shot":i//2,"action":i%2==1} for i in range(6)]
        report={"frames":900,"beats":cues}
        shots=verify_cues(speech,report,mapping)
        self.assertEqual(shots[0],{"start":0.0,"end":10.0,"cue":5.2})
        for field,value in (("caption","changed"),("startFrame",1),("speechEndSample",99)):
            changed=copy.deepcopy(report)
            changed["beats"][0][field]=value
            with self.assertRaises(RuntimeError):
                verify_cues(speech,changed,mapping)


if __name__=="__main__":
    unittest.main()
