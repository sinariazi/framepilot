"""Offline contracts for the catalog story compiler; no AI/cloud/browser calls."""
import copy
import io
import json
import unittest
from unittest.mock import Mock

from architecture_patterns import S3_ID, KUBERNETES_ID, pattern_by_id
from catalog_story import (DEMOS, READ_CODE, RESPONSE_CODE, compile_story,
                           composition, proxy_response, request_body, request_body_v2,
                           compile_story_v2, allowed_treatments, context_choices,
                           compile_story_v3, request_body_v3, v3_choices,
                           request_for_schema, compile_for_schema)
from render_adapter import RenderSpec


def fixture(identifier):
    pattern=pattern_by_id(identifier)
    receipts=[{"concept":n["concept"],"id":"fixture:"+n["id"]} for n in pattern["nodes"]]
    edges={e["id"]:e for e in pattern["edges"]}
    shots={}
    for i,slot in enumerate(pattern["slots"]):
        edge=edges[slot["edge"]]
        demo=DEMOS.get((identifier,slot["slot"]))
        shots[slot["slot"]]={
            "lead":f"Example {i} establishes the context of this operation.",
            "detail":f"Example {i} explains the result of the operation.",
            "leadView":"overview" if i%2==0 else "focus",
            "detailView":demo["mode"] if demo else "route",
            "focusNodes":[edge["to"],edge["from"]],
        }
    return {"title":"Catalog technical story","shots":shots},receipts


class CatalogStoryTests(unittest.TestCase):
    def test_both_patterns_compile_without_new_topology_or_artwork(self):
        for identifier in (S3_ID,KUBERNETES_ID):
            proposal,receipts=fixture(identifier)
            plan=compile_story(identifier,proposal,receipts)
            pattern=pattern_by_id(identifier)
            edges={e["id"]:e for e in pattern["edges"]}
            self.assertEqual(len(plan["shots"]),len(pattern["slots"]))
            for shot,slot in zip(plan["shots"],pattern["slots"]):
                self.assertEqual(shot["edge"],edges[slot["edge"]])
                self.assertEqual(shot["slot"],slot["slot"])
                self.assertEqual([b["caption"] for b in shot["speechPlan"]["beats"]],
                                 [proposal["shots"][shot["slot"]][k] for k in ("lead","detail")])
                self.assertEqual({n["id"] for n in shot["objects"]},
                                 {shot["edge"]["from"],shot["edge"]["to"]})
                self.assertEqual({n["assetId"] for n in shot["objects"]},
                                 {"fixture:"+shot["edge"]["from"],"fixture:"+shot["edge"]["to"]})
            self.assertFalse(plan["publicationAllowed"])

    def test_invalid_artwork_route_and_demo_selections_fail(self):
        proposal,receipts=fixture(S3_ID)
        for mutation in (
            lambda p:p["shots"]["read"].update(detailView="route"),
            lambda p:p["shots"]["result"].update(detailView="code"),
            lambda p:p["shots"]["request"].update(focusNodes=["client","store"]),
            lambda p:p["shots"]["request"].update(focusNodes=["client","gateway","fake"]),
            lambda p:p["shots"]["request"].update(focusNodes=["client","gateway","gateway"]),
            lambda p:p["shots"]["request"].update(lead="<script>"),
            lambda p:p["shots"]["request"].update(detail=p["shots"]["hook"]["detail"]),
            lambda p:p["shots"]["request"].update(assetUrl="https://invalid.example"),
        ):
            changed=copy.deepcopy(proposal)
            mutation(changed)
            with self.subTest(mutation=mutation),self.assertRaises(RuntimeError):
                compile_story(S3_ID,changed,receipts)
        with self.assertRaises(RuntimeError):
            compile_story(S3_ID,proposal,receipts[:-1])

    def test_prompt_uses_exact_catalog_ids_and_real_demo_options(self):
        proposal,receipts=fixture(S3_ID)
        body=request_body(S3_ID,receipts)
        self.assertEqual(body["model"],"gemma4:12b")
        self.assertFalse(body["stream"])
        slots=body["format"]["properties"]["shots"]["properties"]
        self.assertIn("code",slots["read"]["properties"]["detailView"]["enum"])
        self.assertIn("payload",slots["result"]["properties"]["detailView"]["enum"])
        self.assertNotIn("code",slots["request"]["properties"]["detailView"]["enum"])
        for receipt in receipts:
            self.assertIn(receipt["id"],body["prompt"])

    def test_trusted_boto3_excerpt_runs_against_mock_and_closes_body(self):
        # Only the repository-owned excerpt is executed in this test, never model
        # output. Mock the SDK; no cloud service or credential access.
        namespace={}
        exec(compile(READ_CODE,"<trusted-s3-example>","exec"),namespace)
        body=io.BytesIO(b"example text")
        sdk=Mock()
        sdk.get_object.return_value={"Body":body}
        self.assertEqual(namespace["read_small_text"](sdk,"example-bucket","sample.txt"),"example text")
        sdk.get_object.assert_called_once_with(Bucket="example-bucket",Key="sample.txt")
        self.assertTrue(body.closed)
        namespace={}
        exec(compile(RESPONSE_CODE,"<trusted-proxy-example>","exec"),namespace)
        self.assertEqual(namespace["proxy_response"]("example text"),proxy_response("example text"))

    def test_compiler_renders_local_icons_and_escaped_real_code(self):
        proposal,receipts=fixture(S3_ID)
        plan=compile_story(S3_ID,proposal,receipts)
        cues=[{"startFrame":i*150,"endFrame":(i+1)*150,
               "speechStartSample":i*150*800+4800,"caption":"Narration <example>"} for i in range(2)]
        for shot in plan["shots"]:
            page=composition(RenderSpec(1920,1080,300),plan["title"],shot,cues)
            self.assertIn("Narration &lt;example&gt;",page)
            self.assertIn("./icons/",page)
            self.assertNotIn("https://",page)
            self.assertIn('window.__timelines.main=tl',page)
            self.assertIn('"cue": 5.2',page)
            if shot["slot"]=="read":
                self.assertIn("s3.get_object(Bucket=bucket, Key=key)",page)
                self.assertIn("surrounding error and size handling omitted",page)
            if shot["slot"]=="result":
                self.assertIn("&quot;statusCode&quot;: 200",page)
                self.assertIn("not a captured request",page)

    def test_v2_derives_required_nodes_and_distinct_treatments(self):
        for identifier in (S3_ID,KUBERNETES_ID):
            legacy,receipts=fixture(identifier)
            pattern=pattern_by_id(identifier)
            proposal={"title":legacy["title"],"shots":{}}
            for slot in pattern["slots"]:
                name=slot["slot"]
                value=legacy["shots"][name]
                proposal["shots"][name]={"lead":value["lead"],"detail":value["detail"],
                    "treatment":allowed_treatments(identifier,slot)[0],
                    "context":context_choices(slot)[0]}
            plan=compile_story_v2(identifier,proposal,receipts)
            for shot in plan["shots"]:
                self.assertNotEqual(shot["leadView"],shot["detailView"])
                self.assertTrue({shot["edge"]["from"],shot["edge"]["to"]} <= {n["id"] for n in shot["objects"]})
            self.assertEqual(len(plan["shots"][0]["objects"]),len(pattern["nodes"]))
            self.assertEqual(len(plan["shots"][-1]["objects"]),len(pattern["nodes"]))
            body=request_body_v2(identifier,receipts)
            for slot in body["format"]["properties"]["shots"]["properties"].values():
                self.assertNotIn("focusNodes",slot["properties"])
                self.assertNotIn("leadView",slot["properties"])
                self.assertNotIn("detailView",slot["properties"])
            for mutation in (
                lambda p:p["shots"]["hook"].update(treatment="overview-overview"),
                lambda p:p["shots"]["recap"].update(context="edge"),
                lambda p:p["shots"]["hook"].update(focusNodes=["client","store"]),
            ):
                changed=copy.deepcopy(proposal)
                mutation(changed)
                with self.assertRaises(RuntimeError):
                    compile_story_v2(identifier,changed,receipts)


    def test_v3_preserves_historical_contract_and_rejects_repeated_views(self):
        for identifier in (S3_ID, KUBERNETES_ID):
            legacy, receipts = fixture(identifier)
            pattern = pattern_by_id(identifier)
            proposal = {"title": legacy["title"], "shots": {}}
            for slot in pattern["slots"]:
                name = slot["slot"]
                value = legacy["shots"][name]
                treatments, contexts = v3_choices(identifier, slot)
                treatment = treatments[0]
                if name in ("invoke", "traffic", "object", "response"):
                    treatment = "overview-route"
                if name == "object":
                    treatment = "focus-overview"
                proposal["shots"][name] = {
                    "lead": value["lead"], "detail": value["detail"],
                    "treatment": treatment, "context": contexts[0],
                }
            # Kubernetes has two adjacent focused slots; vary one.
            if identifier == KUBERNETES_ID:
                proposal["shots"]["select"]["treatment"] = "focus-overview"
            plan = compile_story_v3(identifier, proposal, receipts)
            self.assertEqual(plan, compile_for_schema(identifier, proposal, receipts, 3))
            self.assertEqual(request_for_schema(identifier, receipts, 2), request_body_v2(identifier, receipts))
            self.assertEqual(request_for_schema(identifier, receipts, 3), request_body_v3(identifier, receipts))
            body = request_body_v3(identifier, receipts)
            self.assertEqual(body["format"], json.loads(body["prompt"].rsplit("\nSchema:\n", 1)[-1]))
            for slot in pattern["slots"]:
                name = slot["slot"]
                fields = body["format"]["properties"]["shots"]["properties"][name]["properties"]
                self.assertEqual(fields["context"]["enum"], v3_choices(identifier, slot)[1])
                self.assertEqual(fields["treatment"]["enum"], v3_choices(identifier, slot)[0])
            repetitive = copy.deepcopy(proposal)
            for slot in pattern["slots"]:
                name = slot["slot"]
                repetitive["shots"][name]["context"] = "architecture"
                repetitive["shots"][name]["treatment"] = allowed_treatments(identifier, slot)[0]
            # Previously accepted v2 direction remains readable, but new v3 rejects it.
            compile_story_v2(identifier, repetitive, receipts)
            with self.assertRaises(RuntimeError):
                compile_story_v3(identifier, repetitive, receipts)
            short = copy.deepcopy(proposal)
            short["shots"]["request"]["lead"] = "This clause has five words."
            with self.assertRaisesRegex(RuntimeError, "Invalid v3 narration length"):
                compile_story_v3(identifier, short, receipts)



if __name__=="__main__":
    unittest.main()
