"""Offline shared AI director checks, including one-request and rejection paths."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from architecture_patterns import KUBERNETES_ID, S3_ID, authored_proposal, pattern_by_id
from local_ai_architecture import MODEL, DIGEST_PREFIX
from pattern_ai_director import CREATIVE_CANDIDATE, candidate_digest, compile_editorial, pattern_request, propose


def concepts(identifier):
    return {n["concept"] for n in pattern_by_id(identifier)["nodes"]}


class PatternDirectorTests(unittest.TestCase):
    def test_schema_derived_from_each_pattern(self):
        for identifier in (S3_ID, KUBERNETES_ID):
            pattern = pattern_by_id(identifier)
            body = pattern_request(identifier)
            self.assertEqual(body["model"], MODEL)
            self.assertFalse(body["stream"])
            self.assertFalse(body["think"])
            self.assertEqual(set(body["format"]["properties"]), {"title", "shots"})
            slots = body["format"]["properties"]["shots"]["properties"]
            self.assertEqual(set(slots), {slot["slot"] for slot in pattern["slots"]})
            for slot in pattern["slots"]:
                self.assertEqual(slots[slot["slot"]]["properties"]["visualMode"]["enum"], slot["allowedModes"])

    def test_compiles_both_patterns_and_keeps_canonical_topology(self):
        for identifier in (S3_ID, KUBERNETES_ID):
            pattern = pattern_by_id(identifier)
            proposal = authored_proposal(identifier)
            proposal["shots"] = dict(reversed(list(proposal["shots"].items())))
            plan, shots = compile_editorial(identifier, proposal, concepts(identifier))
            self.assertEqual(plan["nodes"], pattern["nodes"])
            self.assertEqual(plan["edges"], pattern["edges"])
            self.assertEqual([s["edge"] for s in shots], [s["edge"] for s in pattern["slots"]])
            self.assertEqual(shots[0]["visualMode"], "overview")

    def test_rejects_repeated_short_or_injected_captions(self):
        for mutation in (
            lambda p: p.update(nodes=[]),
            lambda p: p["shots"]["hook"].update(caption="Too short."),
            lambda p: p["shots"]["request"].update(caption=p["shots"]["hook"]["caption"]),
            lambda p: p["shots"]["hook"].update(caption="<script>alert(1)</script>"),
            lambda p: p["shots"]["hook"].update(visualMode="summary"),
        ):
            proposal = authored_proposal(KUBERNETES_ID)
            mutation(proposal)
            with self.assertRaises(RuntimeError):
                compile_editorial(KUBERNETES_ID, proposal, concepts(KUBERNETES_ID))

    def test_gemma_candidate_is_explicit_local_and_digest_bound(self):
        self.assertEqual(CREATIVE_CANDIDATE, "gemma4:12b")
        digest = "a" * 64
        item = {"name": CREATIVE_CANDIDATE, "digest": digest}
        self.assertEqual(candidate_digest({"models": [item]}, digest), digest)
        for tags, expected in (
            ({"models": [item]}, "b" * 64),
            ({"models": [item]}, "a"),
            ({"models": [item, item]}, digest),
            ({"models": []}, digest),
            ({"models": [{**item, "remote_host": "example.invalid"}]}, digest),
        ):
            with self.assertRaises(RuntimeError):
                candidate_digest(tags, expected)
        with self.assertRaises(RuntimeError):
            pattern_request(KUBERNETES_ID, model=CREATIVE_CANDIDATE)
        with self.assertRaises(RuntimeError):
            pattern_request(KUBERNETES_ID, facts_only=True, model="gemma4:cloud")
        legacy = pattern_request(KUBERNETES_ID, facts_only=True)
        candidate = pattern_request(KUBERNETES_ID, facts_only=True, model=CREATIVE_CANDIDATE)
        self.assertEqual(candidate, {**legacy, "model": CREATIVE_CANDIDATE})

    def test_gemma_generation_uses_selected_model_and_retains_identity(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name).resolve(strict=True)
            (root / "tmp").mkdir()
            source = root / "assets"
            source.mkdir()
            (source / "manifest.json").write_text("{}")
            proposal = authored_proposal(KUBERNETES_ID)
            proposal["shots"]["hook"]["caption"] = "A stable Service address matters because individual Pods can be replaced during normal operation."
            digest = "b" * 64
            tags = {"models": [{"name": CREATIVE_CANDIDATE, "digest": digest}]}
            response = {"model": CREATIVE_CANDIDATE, "done": True, "done_reason": "stop",
                        "response": json.dumps(proposal)}
            calls = []
            def local(path, body=None, timeout=30):
                calls.append(path)
                if path == "/api/generate":
                    self.assertEqual(body["model"], CREATIVE_CANDIDATE)
                    self.assertFalse(body["stream"])
                return {"/api/version": {"version": "test"}, "/api/tags": tags,
                        "/api/generate": response}[path]
            with patch("pattern_ai_director.ROOT", root), \
                 patch("pattern_ai_director.preflight", return_value=(concepts(KUBERNETES_ID), [])), \
                 patch("pattern_ai_director.request_local", side_effect=local), \
                 patch("pattern_ai_director.run", return_value=b"test-commit\n"):
                target = propose(KUBERNETES_ID, source, facts_only=True, model=CREATIVE_CANDIDATE,
                                 expected_model_sha256=digest)
            self.assertEqual(calls.count("/api/generate"), 1)
            self.assertEqual(calls.count("/api/tags"), 2)
            report = json.loads((target / "report.json").read_text())
            self.assertEqual(report["status"], "VALIDATED_PROPOSAL_HOLD")
            self.assertEqual(report["model"], CREATIVE_CANDIDATE)
            self.assertEqual(report["modelDigest"], digest)
            self.assertEqual(report["exactReferenceCaptionCount"], 5)
            self.assertFalse(report["editorialApproval"])

    def test_one_generation_and_retained_rejection(self):
        for valid in (True, False):
            with self.subTest(valid=valid), tempfile.TemporaryDirectory() as name:
                root = Path(name)
                (root / "tmp").mkdir()
                source = root / "assets"
                source.mkdir()
                (source / "manifest.json").write_text("{}")
                proposal = authored_proposal(KUBERNETES_ID)
                if not valid:
                    proposal["shots"].pop("traffic")
                digest = DIGEST_PREFIX + "a" * (64-len(DIGEST_PREFIX))
                tags = {"models": [{"name": MODEL, "digest": digest}]}
                result = {"model": MODEL, "done": True, "done_reason": "stop",
                          "response": json.dumps(proposal)}
                calls = []
                def local(path, body=None, timeout=30):
                    calls.append(path)
                    return {"/api/version": {"version": "test"}, "/api/tags": tags,
                            "/api/generate": result}[path]
                with patch("pattern_ai_director.ROOT", root), \
                     patch("pattern_ai_director.preflight", return_value=(concepts(KUBERNETES_ID), [])), \
                     patch("pattern_ai_director.request_local", side_effect=local), \
                     patch("pattern_ai_director.run", return_value=b"test-commit\n"):
                    if valid:
                        target = propose(KUBERNETES_ID, source)
                    else:
                        with self.assertRaises(RuntimeError):
                            propose(KUBERNETES_ID, source)
                        target = next((root / "tmp").glob("fp060-pattern-ai-plan-*"))
                self.assertEqual(calls.count("/api/generate"), 1)
                report = json.loads((target / "report.json").read_text())
                self.assertEqual(report["status"], "VALIDATED_PROPOSAL_HOLD" if valid else "REJECTED_PROPOSAL")
                self.assertEqual(report["speechRequests"], 0)
                self.assertEqual(report["renderRequests"], 0)
                self.assertFalse(report["editorialApproval"])
                self.assertTrue((target / "response.json").is_file())
                self.assertEqual((target / "plan.json").is_file(), valid)


if __name__ == "__main__":
    unittest.main()
