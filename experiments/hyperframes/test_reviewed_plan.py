"""Offline reviewed handoff contracts and facts-only prompt regression."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from architecture_patterns import KUBERNETES_ID, S3_ID, authored_proposal, pattern_by_id
from local_ai_architecture import MODEL, DIGEST_PREFIX, write_json
from pattern_ai_director import CREATIVE_CANDIDATE, compile_editorial, pattern_request
from render_adapter import sha
from reviewed_plan import FILES, load_proposal, prepare


def fixture(root):
    directory = root / "fp060-pattern-ai-plan-test"
    directory.mkdir()
    source = root / "assets"
    source.mkdir()
    (source / "manifest.json").write_text("{}")
    pattern = pattern_by_id(KUBERNETES_ID)
    proposal = authored_proposal(KUBERNETES_ID)
    concepts = {node["concept"] for node in pattern["nodes"]}
    plan, shots = compile_editorial(KUBERNETES_ID, proposal, concepts)
    assets = [{"concept": c, "selectionStatus": "HOLD"} for c in sorted(concepts)]
    values = {
        "architecture-pattern.json": pattern, "request.json": pattern_request(KUBERNETES_ID),
        "response.json": {"model": MODEL, "done": True, "done_reason": "stop",
                          "response": json.dumps(proposal)},
        "editorial-proposal.json": proposal, "plan.json": plan, "editorial-plan.json": shots,
    }
    for name, value in values.items():
        write_json(directory / name, value)
    report = {
        "scope": "private proposal only", "patternId": KUBERNETES_ID, "model": MODEL,
        "modelDigest": DIGEST_PREFIX + "a" * (64-len(DIGEST_PREFIX)),
        "status": "VALIDATED_PROPOSAL_HOLD", "selectionStatus": "HOLD",
        "editorialApproval": False, "rightsApproval": False, "localGenerationAttempts": 1,
        "hostedModelRequests": 0, "speechRequests": 0, "renderRequests": 0,
        "sourceManifestSha256": sha(source / "manifest.json"), "sourceAssets": assets,
        "wordCount": sum(len(beat["caption"].split()) for beat in plan["beats"]),
        "visualModes": sorted({shot["visualMode"] for shot in shots}),
        **{key: sha(directory / name) for name, key in FILES.items()},
    }
    write_json(directory / "report.json", report)
    return directory, source, concepts, assets, report


class ReviewedPlanTests(unittest.TestCase):
    def test_facts_only_prompt_omits_complete_reference_but_retains_schema(self):
        for identifier in (KUBERNETES_ID, S3_ID):
            legacy = pattern_request(identifier)
            new = pattern_request(identifier, facts_only=True)
            self.assertEqual(legacy["format"], new["format"])
            self.assertNotIn("Factual narration reference:", new["prompt"])
            for shot in authored_proposal(identifier)["shots"].values():
                self.assertIn(shot["caption"], legacy["prompt"])
                self.assertNotIn(shot["caption"], new["prompt"])

    def test_exact_report_and_compiled_plan(self):
        with tempfile.TemporaryDirectory() as name:
            directory, _, _, _, report = fixture(Path(name))
            report_sha = sha(directory / "report.json")
            actual, plan, shots, raw, copied = load_proposal(directory, report_sha)
            self.assertEqual(actual, report)
            self.assertEqual(copied, 6)
            self.assertEqual(len(plan["beats"]), 6)
            self.assertEqual(len(shots), 6)
            self.assertEqual(set(raw), set(FILES) | {"report.json"})
            with self.assertRaises(RuntimeError):
                load_proposal(directory, "0" * 64)
            (directory / "plan.json").write_text("{}")
            with self.assertRaisesRegex(RuntimeError, "Evidence digest mismatch"):
                load_proposal(directory, report_sha)

    def test_gemma_handoff_preserves_model_specific_request(self):
        with tempfile.TemporaryDirectory() as name:
            directory, _, concepts, _, report = fixture(Path(name))
            proposal = authored_proposal(KUBERNETES_ID)
            proposal["shots"]["hook"]["caption"] = "Individual Pods can disappear, so a client needs a stable Service address."
            plan, shots = compile_editorial(KUBERNETES_ID, proposal, concepts)
            for filename, value in {
                "request.json": pattern_request(KUBERNETES_ID, facts_only=True, model=CREATIVE_CANDIDATE),
                "response.json": {"model": CREATIVE_CANDIDATE, "done": True, "done_reason": "stop",
                                  "response": json.dumps(proposal)},
                "editorial-proposal.json": proposal, "plan.json": plan, "editorial-plan.json": shots,
            }.items():
                # Replace only the synthetic files created by fixture() in this temporary directory.
                (directory / filename).write_text(json.dumps(value), encoding="utf-8")
            report.update(model=CREATIVE_CANDIDATE, modelDigest="b" * 64, promptMode="facts-only-v1",
                          wordCount=sum(len(beat["caption"].split()) for beat in plan["beats"]),
                          **{key: sha(directory / filename) for filename, key in FILES.items()})
            (directory / "report.json").write_text(json.dumps(report), encoding="utf-8")
            self.assertEqual(load_proposal(directory, sha(directory / "report.json"))[-1], 5)
            report["model"] = "gemma4:cloud"
            (directory / "report.json").write_text(json.dumps(report), encoding="utf-8")
            with self.assertRaisesRegex(RuntimeError, "Unexpected model identity"):
                load_proposal(directory, sha(directory / "report.json"))

    def test_rehashed_but_inconsistent_plan_is_rejected(self):
        with tempfile.TemporaryDirectory() as name:
            directory, _, _, _, report = fixture(Path(name))
            path = directory / "plan.json"
            plan = json.loads(path.read_text())
            plan["beats"][0]["frames"] = 121
            path.write_text(json.dumps(plan))
            report["planSha256"] = sha(path)
            (directory / "report.json").write_text(json.dumps(report))
            with self.assertRaisesRegex(RuntimeError, "Compiled plan differs"):
                load_proposal(directory, sha(directory / "report.json"))

    def test_handoff_preserves_exact_bytes_and_holds_publication(self):
        with tempfile.TemporaryDirectory() as name:
            # Match the CLI boundary, which resolves both paths before prepare().
            # On macOS TMPDIR may be under /var, an alias of /private/var.
            root = Path(name).resolve(strict=True)
            tmp = root / "tmp"
            tmp.mkdir()
            directory, source, concepts, assets, _ = fixture(tmp)
            report_sha = sha(directory / "report.json")
            with patch("reviewed_plan.ROOT", root), \
                 patch("reviewed_plan.preflight", return_value=(concepts, assets)):
                output = prepare(directory, source, report_sha)
            receipt = json.loads((output / "handoff-receipt.json").read_text())
            self.assertEqual(receipt["sourceReportSha256"], report_sha)
            self.assertTrue(receipt["identicalToAuthoredReference"])
            self.assertFalse(receipt["publicationAllowed"])
            self.assertFalse(receipt["editorialApproval"])
            self.assertFalse(receipt["rightsApproval"])
            self.assertFalse(receipt["durationMeasured"])
            self.assertEqual(receipt["selectionStatus"], "HOLD")
            for key in ("localLLMRequests", "hostedModelRequests", "speechRequests", "renderRequests"):
                self.assertEqual(receipt[key], 0)
            for filename in FILES:
                self.assertEqual((output / "proposal" / filename).read_bytes(), (directory / filename).read_bytes())
            with patch("reviewed_plan.ROOT", root), \
                 patch("reviewed_plan.preflight", return_value=(concepts, [])):
                with self.assertRaisesRegex(RuntimeError, "Source asset receipts changed"):
                    prepare(directory, source, report_sha)


if __name__ == "__main__":
    unittest.main()
