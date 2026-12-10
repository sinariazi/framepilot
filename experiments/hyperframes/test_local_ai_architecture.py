"""Local proposal validation contracts, with no live model calls in tests."""
import copy
import unittest
from unittest.mock import patch

from local_ai_architecture import (
    ALLOWED, DIGEST_PREFIX, MODEL, REQUIRED, compile_proposal, model_digest,
    request_body, request_local, strict_json,
)


def valid_proposal():
    nodes = [{"id": a, "concept": b} for a, b in (
        ("client", "generic:client"), ("gateway", "aws:api-gateway"),
        ("function", "aws:lambda"), ("store", "aws:s3"),
    )]
    edges = [{"id": a, "from": b, "to": c, "relation": d} for a,b,c,d in (
        ("request", "client", "gateway", "HTTPS request"),
        ("invoke", "gateway", "function", "Invoke"),
        ("read", "function", "store", "Read object"),
        ("object", "store", "function", "Object result"),
        ("result", "function", "gateway", "Function result"),
        ("response", "gateway", "client", "HTTP response"),
    )]
    beats = [{"edge": a, "visualMode": b, "caption": c} for a,b,c in (
        ("request", "overview", "Consider a small text file stored in Amazon S3. Our application needs to retrieve that file through a serverless API."),
        ("request", "route-flow", "The client sends an HTTPS request to the configured API Gateway endpoint. The object itself remains in private storage."),
        ("invoke", "service-focus", "API Gateway invokes a Lambda function, which handles the request and identifies the object the application is authorized to retrieve."),
        ("read", "route-flow", "Lambda uses its configured access permissions to issue an object retrieval request to S3. Access can fail if permissions are missing."),
        ("object", "route-flow", "S3 returns the object content when the request succeeds. The function can then process the content or handle an error."),
        ("result", "service-focus", "Lambda prepares a response containing the small file content in the format expected by the configured API Gateway integration."),
        ("response", "route-flow", "API Gateway sends the resulting HTTP response back to the original client, which can display the retrieved text content."),
        ("response", "summary", "This example separates the client from storage and uses managed services to handle the API, compute and object retrieval."),
    )]
    return {"title": "Retrieve a small file from S3", "nodes": nodes, "edges": edges, "beats": beats}


from local_ai_architecture import FIXED_SLOTS, compile_fixed_proposal, fixed_pattern, fixed_request_body


def fixed_proposal():
    original = valid_proposal()
    return {
        "title": original["title"],
        "shots": {
            slot[0]: {"caption": beat["caption"], "visualMode": beat["visualMode"]}
            for slot, beat in zip(FIXED_SLOTS, original["beats"])
        },
    }


class FixedPatternTests(unittest.TestCase):
    def test_graph_is_compiler_owned_and_order_is_canonical(self):
        raw = fixed_proposal()
        raw["shots"] = dict(reversed(list(raw["shots"].items())))
        plan, shots = compile_fixed_proposal(raw, REQUIRED)
        pattern = fixed_pattern()
        self.assertEqual(plan["nodes"], pattern["nodes"])
        self.assertEqual(plan["edges"], pattern["edges"])
        self.assertEqual([beat["edge"] for beat in plan["beats"]],
                         [slot["edge"] for slot in pattern["slots"]])
        self.assertEqual(shots[0]["visualMode"], "overview")
        self.assertEqual(shots[-1]["visualMode"], "summary")

    def test_topology_injection_missing_slots_and_wrong_modes_fail(self):
        for mutation in (
            lambda p: p.update(nodes=[]),
            lambda p: p.update(edges=[]),
            lambda p: p["shots"].pop("read"),
            lambda p: p["shots"].update(extra=p["shots"]["hook"]),
            lambda p: p["shots"]["read"].update(edge="response"),
            lambda p: p["shots"]["invoke"].update(visualMode="summary"),
            lambda p: p["shots"]["hook"].update(caption="<script>bad</script>"),
        ):
            with self.subTest(mutation=mutation), self.assertRaises(RuntimeError):
                raw = fixed_proposal()
                mutation(raw)
                compile_fixed_proposal(raw, REQUIRED)

    def test_fixed_schema_has_no_model_topology_fields(self):
        body = fixed_request_body(REQUIRED)
        self.assertEqual(set(body["format"]["properties"]), {"title", "shots"})
        properties = body["format"]["properties"]["shots"]["properties"]
        self.assertEqual(set(properties), {slot[0] for slot in FIXED_SLOTS})
        for slot, _, modes, _ in FIXED_SLOTS:
            self.assertEqual(properties[slot]["properties"]["visualMode"]["enum"], list(modes))
        self.assertFalse(body["stream"])
        self.assertEqual(body["model"], MODEL)
        with self.assertRaises(RuntimeError):
            fixed_request_body(REQUIRED - {"aws:s3"})

    def test_word_budget_and_asset_gate_still_apply(self):
        with self.assertRaises(RuntimeError):
            compile_fixed_proposal(fixed_proposal(), REQUIRED - {"aws:s3"})
        raw = fixed_proposal()
        for shot in raw["shots"].values():
            shot["caption"] = "Too short."
        with self.assertRaises(RuntimeError):
            compile_fixed_proposal(raw, REQUIRED)


class LocalArchitectureTests(unittest.TestCase):
    def test_valid_plan_and_visual_modes(self):
        plan, shots = compile_proposal(valid_proposal(), REQUIRED)
        self.assertEqual(plan["version"], 2)
        self.assertEqual(len(plan["beats"]), 8)
        self.assertTrue(all(b["frames"] == 120 for b in plan["beats"]))
        self.assertEqual(shots[0]["visualMode"], "overview")
        self.assertEqual(shots[-1]["visualMode"], "summary")

    def test_wrong_semantics_and_causal_order_rejected(self):
        for mutation in (
            lambda p: p["edges"][2].update(relation="Read item"),
            lambda p: p["edges"][3].update(relation="Write object"),
            lambda p: p["nodes"][3].update(concept="aws:dynamodb"),
            lambda p: p["beats"].reverse(),
            lambda p: p["beats"][2].update(edge="read"),
            lambda p: p["beats"][0].update(visualMode="route-flow"),
            lambda p: p["beats"][2].update(visualMode="arbitrary-code"),
            lambda p: p["beats"][0].update(caption="<script>alert(1)</script>"),
            lambda p: p["beats"][0].update(extra="not allowed"),
        ):
            with self.subTest(mutation=mutation), self.assertRaises(RuntimeError):
                proposal = copy.deepcopy(valid_proposal())
                mutation(proposal)
                compile_proposal(proposal, REQUIRED)

    def test_missing_asset_and_word_budget(self):
        with self.assertRaises(RuntimeError):
            compile_proposal(valid_proposal(), REQUIRED - {"aws:s3"})
        proposal = valid_proposal()
        for beat in proposal["beats"]:
            beat["caption"] = "Too short."
        with self.assertRaises(RuntimeError):
            compile_proposal(proposal, REQUIRED)

    def test_exact_local_inventory_and_remote_rejection(self):
        digest = DIGEST_PREFIX + "a" * (64 - len(DIGEST_PREFIX))
        good = {"name": MODEL, "digest": digest}
        self.assertEqual(model_digest({"models": [good]}), digest)
        for items in ([], [good, good], [{**good, "name": "qwen3:4b-cloud"}],
                      [{**good, "digest": "b" * 64}], [{**good, "remote_host": "example.com"}]):
            with self.assertRaises(RuntimeError):
                model_digest({"models": items})

    def test_request_has_schema_and_bounded_local_options(self):
        body = request_body(REQUIRED)
        self.assertEqual(body["model"], MODEL)
        self.assertFalse(body["stream"])
        self.assertFalse(body["think"])
        self.assertEqual(body["keep_alive"], 0)
        self.assertLessEqual(body["options"]["num_predict"], 3072)
        self.assertNotIn("aws:cloudwatch", body["format"]["properties"]["nodes"]["items"]["properties"]["concept"]["enum"])
        self.assertIn("aws:cloudwatch", request_body(ALLOWED)["format"]["properties"]["nodes"]["items"]["properties"]["concept"]["enum"])

    def test_duplicate_keys_and_invalid_json_numbers(self):
        for data in ('{"title":"a","title":"b"}', '{"x":NaN}'):
            with self.assertRaises(RuntimeError):
                strict_json(data)

    def test_legacy_generation_is_blocked_before_network_access(self):
        with patch("local_ai_architecture.http.client.HTTPConnection") as constructor:
            for name in (MODEL, "other:latest", None):
                with self.assertRaisesRegex(RuntimeError, "only active local generation model"):
                    request_local("/api/generate", {"model": name})
            constructor.assert_not_called()

    def test_endpoint_is_fixed_and_redirects_are_rejected(self):
        with patch("local_ai_architecture.http.client.HTTPConnection") as constructor:
            response = constructor.return_value.getresponse.return_value
            response.status = 302
            response.read.return_value = b"{}"
            with self.assertRaises(RuntimeError):
                request_local("/api/tags")
            constructor.assert_called_once_with("127.0.0.1", 11434, timeout=30)
            constructor.return_value.close.assert_called_once()
            with self.assertRaises(RuntimeError):
                request_local("https://example.com/api/generate")
            self.assertEqual(constructor.call_count, 1)


if __name__ == "__main__":
    unittest.main()
