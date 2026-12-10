"""Provider-independent authored pattern contracts, no live tool or model calls."""
import copy
import unittest

from architecture_patterns import (
    KUBERNETES_ID, S3_ID, authored_proposal, compile_pattern, pattern_by_id,
)
from aws_plan_preview import d2_source, document, route_stage_plan
from index_official_assets import group_records, reference_shortlist
from local_ai_architecture import fixed_pattern
from render_adapter import RenderSpec
from test_official_index import record


class ArchitecturePatternTests(unittest.TestCase):
    def test_existing_s3_pattern_is_preserved(self):
        self.assertEqual(pattern_by_id(S3_ID), fixed_pattern())
        pattern = pattern_by_id(S3_ID)
        plan, editorial = compile_pattern(S3_ID, authored_proposal(S3_ID),
                                          {n["concept"] for n in pattern["nodes"]})
        self.assertEqual(plan["nodes"], pattern["nodes"])
        self.assertEqual(plan["edges"], pattern["edges"])
        self.assertEqual(len(editorial), 8)
        self.assertNotIn("securely", " ".join(b["caption"] for b in plan["beats"]))

    def test_kubernetes_uses_same_graph_and_scene_compiler(self):
        pattern = pattern_by_id(KUBERNETES_ID)
        plan, editorial = compile_pattern(KUBERNETES_ID, authored_proposal(KUBERNETES_ID),
                                           {n["concept"] for n in pattern["nodes"]})
        self.assertEqual(len(plan["nodes"]), 3)
        self.assertEqual(len(plan["edges"]), 2)
        self.assertEqual(len(plan["beats"]), 6)
        self.assertEqual({s["visualMode"] for s in editorial},
                         {"overview", "route-flow", "service-focus", "summary"})
        for direction in ("right", "down"):
            full = d2_source(plan, direction, "traffic")
            closeup = d2_source(route_stage_plan(plan, plan["beats"][3]), direction, "traffic")
            self.assertIn("icon: ./icons/kubernetes-service.svg", full)
            self.assertIn("icon: ./icons/kubernetes-pod.svg", full)
            self.assertNotIn("aws-", full)
            self.assertNotIn("generic-client", closeup)
            self.assertIn('n0 -> n1: "Backend traffic"', closeup)
        for w, h in ((1920, 1080), (1080, 1920)):
            output = document(plan, RenderSpec(w, h, 720), editorial=editorial)
            self.assertIn("background-image:url(./icons/kubernetes-service.svg)", output)
            self.assertIn("background-image:url(./icons/kubernetes-pod.svg)", output)
            self.assertIn('src="./route-3.svg"', output)

    def test_pattern_owns_graph_and_slot_order(self):
        pattern = pattern_by_id(KUBERNETES_ID)
        available = {n["concept"] for n in pattern["nodes"]}
        proposal = authored_proposal(KUBERNETES_ID)
        proposal["shots"] = dict(reversed(list(proposal["shots"].items())))
        plan, shots = compile_pattern(KUBERNETES_ID, proposal, available)
        self.assertEqual(plan["edges"], pattern["edges"])
        self.assertEqual([s["edge"] for s in shots], [s["edge"] for s in pattern["slots"]])
        for mutation in (
            lambda p: p.update(nodes=[]),
            lambda p: p["shots"].pop("traffic"),
            lambda p: p["shots"]["traffic"].update(edge="request"),
            lambda p: p["shots"]["request"].update(visualMode="summary"),
            lambda p: p["shots"]["request"].update(caption="<script>alert(1)</script>"),
            lambda p: p["shots"]["request"].update(caption=" "),
        ):
            edited = copy.deepcopy(proposal)
            mutation(edited)
            with self.assertRaises(RuntimeError):
                compile_pattern(KUBERNETES_ID, edited, available)
        with self.assertRaises(RuntimeError):
            compile_pattern(KUBERNETES_ID, proposal, available - {"kubernetes:pod"})
        with self.assertRaises(RuntimeError):
            pattern_by_id("untrusted/path")

    def test_exact_resource_icon_resolution_ignores_brand_and_labeled_variants(self):
        records = [
            record("a", "svg/resources/unlabeled/svc.svg", pack="kubernetes"),
            record("b", "svg/resources/unlabeled/pod.svg", pack="kubernetes"),
            record("c", "svg/resources/labeled/svc.svg", pack="kubernetes"),
            record("d", "svg/resources/unlabeled/pod.svg", pack="kubernetes-brand"),
            record("e", "svg/resources/unlabeled/svc.png", media="image/png", pack="kubernetes"),
        ]
        for item in records:
            item["sha256"] = "a" * 64
        result = reference_shortlist(group_records(records), records)
        self.assertEqual(result["kubernetes:service"]["candidates"][0]["assetId"], "a")
        self.assertEqual(result["kubernetes:pod"]["candidates"][0]["assetId"], "b")
        self.assertEqual(result["kubernetes:pod"]["selectionStatus"], "HOLD")
        records.append(dict(records[0], id="duplicate", sourceFilename="other.zip"))
        result = reference_shortlist(group_records(records), records)
        self.assertEqual(result["kubernetes:service"]["matchStatus"], "ambiguous")


if __name__ == "__main__":
    unittest.main()
