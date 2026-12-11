"""Offline native catalog bridge contracts; no inference or render."""
import copy
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from framepilot_video.catalog_motion import focused_graph
from framepilot_video.cli import parser
from framepilot_video.motion import compile_graph_motion


def fixture():
    edge = {"id":"invoke","from":"gateway","to":"function","relation":"Invoke"}
    objects = [
        {"id":"gateway","concept":"aws:api-gateway","assetId":"gateway-icon","label":"Amazon API Gateway"},
        {"id":"function","concept":"aws:lambda","assetId":"lambda-icon","label":"AWS Lambda"},
        {"id":"client","concept":"generic:client","assetId":"client-icon","label":"Client"},
    ]
    captions = ["The Gateway receives the request and triggers the associated Lambda function.",
                "The system passes the integration event to the function for processing."]
    shot = {"slot":"invoke","fact":"Gateway invokes Lambda with the configured integration event.",
            "edge":edge,"objects":objects,"leadView":"focus","detailView":"overview","demo":None,
            "speechPlan":{"edges":[edge],"beats":[{"caption":c,"edge":"invoke","frames":120} for c in captions]}}
    cues = [{"caption":c,"edge":"invoke","startFrame":i*150,"endFrame":(i+1)*150,
             "speechStartSample":i*150*800+4800,"speechEndSample":(i+1)*150*800-800}
            for i,c in enumerate(captions)]
    receipts = [{"concept":n["concept"],"id":n["assetId"],"selectionStatus":"HOLD",
                 "editorialApproval":False,"rightsApproval":False} for n in objects]
    return shot,cues,receipts


class CatalogMotionTest(unittest.TestCase):
    def test_exact_focused_edge_and_single_transfer(self):
        shot,cues,receipts=fixture()
        value,selected=focused_graph(shot,cues,receipts)
        self.assertEqual(value["before"],[["gateway","function"]])
        self.assertEqual(value["after"],value["before"])
        self.assertEqual(value["initialRoute"],[])
        self.assertEqual(value["finalRoute"],["gateway","function"])
        self.assertEqual([r["id"] for r in selected],["gateway-icon","lambda-icon"])
        result=compile_graph_motion(value,cues,{r["concept"] for r in selected})
        self.assertEqual(result["endFrame"],300)
        self.assertEqual(result["transitionFrame"],156)
        self.assertEqual([c["text"] for c in result["captions"]],[c["caption"] for c in cues])
        self.assertEqual(sum(a["kind"]=="packetRoute" for a in result["actions"]),1)
        self.assertFalse(result["publicationAllowed"])

    def test_rejects_demo_changed_caption_asset_and_approval(self):
        for mutate in (
            lambda s,c,r:s.update(demo={"mode":"code"}),
            lambda s,c,r:c[1].update(caption="Invented narration"),
            lambda s,c,r:s["objects"][0].update(assetId="different"),
            lambda s,c,r:r[0].update(rightsApproval=True),
            lambda s,c,r:c[0].update(startFrame=1),
            lambda s,c,r:s["edge"].update(to="missing"),
        ):
            shot,cues,receipts=copy.deepcopy(fixture())
            mutate(shot,cues,receipts)
            with self.subTest(mutation=mutate),self.assertRaises(RuntimeError):
                focused_graph(shot,cues,receipts)

    def test_cli_requires_explicit_private_review(self):
        args=["render-catalog-graph","--import-dir","tmp","--manifest-sha256","a"*64,
              "--render-dir","tmp","--summary-sha256","b"*64,"--shot","3",
              "--shot-report-sha256","c"*64,"--speech-report-sha256","d"*64,
              "--browser-report-sha256","e"*64]
        with self.assertRaises(SystemExit):
            parser().parse_args(args)
        result=parser().parse_args(args+["--private-review-preview"])
        self.assertEqual(result.shot,3)
        self.assertTrue(result.private_review_preview)
