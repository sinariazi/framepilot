"""Offline documentary director contracts; no real inference or rendering."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from documentary_director import (
    BRIEF, CHAPTERS, FACTS, MODES, MODEL_DIGEST, generate, request_body, validate_proposal,
)
from pattern_ai_director import CREATIVE_CANDIDATE


def fixture():
    chapters = {}
    index = 0
    for chapter in CHAPTERS:
        shots = []
        for _ in range(3):
            index += 1
            shots.append({
                "narration": f"Example shot {index} follows a fictional client request and explains the changing backend information without promising that every connection will survive.",
                "sceneType": MODES[(index-1) % len(MODES)],
                "visual": "Show a client beside a simplified backend.",
                "action": "Highlight the relevant connection.",
                "cue": "fictional client request",
                "sound": "A restrained transition.",
                "facts": [list(FACTS)[(index-1) % len(FACTS)]],
            })
        chapters[chapter] = shots
    # Use longer, distinct synthetic narration to meet the overall word budget.
    for shots in chapters.values():
        for shot in shots:
            shot["narration"] += " The example illustrates one possible outcome, not a universal result."
    return {"title": "A fictional backend change", "chapters": chapters}


class DocumentaryDirectorTests(unittest.TestCase):
    def test_request_has_ordered_story_and_real_mode_choices(self):
        body = request_body()
        self.assertEqual(body["model"], CREATIVE_CANDIDATE)
        self.assertFalse(body["stream"])
        self.assertFalse(body["think"])
        self.assertEqual(body["options"]["num_ctx"], 8192)
        chapters = body["format"]["properties"]["chapters"]
        self.assertEqual(chapters["required"], list(CHAPTERS))
        for chapter in CHAPTERS:
            self.assertEqual(chapters["properties"][chapter]["items"]["properties"]["sceneType"]["enum"], list(MODES))
        self.assertIn("hypothetical application", body["prompt"])
        self.assertIn(BRIEF["topic"], body["prompt"])

    def test_valid_plan_retains_narration_and_canonical_chapter_order(self):
        proposal = fixture()
        proposal["chapters"] = dict(reversed(list(proposal["chapters"].items())))
        compiled = validate_proposal(proposal)
        self.assertEqual(len(compiled["shots"]), 15)
        self.assertEqual([s["chapter"] for s in compiled["shots"]], [c for c in CHAPTERS for _ in range(3)])
        self.assertEqual([s["narration"] for s in compiled["shots"]],
                         [s["narration"] for c in CHAPTERS for s in proposal["chapters"][c]])
        self.assertEqual(compiled["factIds"], sorted(FACTS))
        self.assertFalse(compiled["renderabilityQualified"])
        self.assertFalse(compiled["durationMeasured"])
        self.assertFalse(compiled["editorialApproval"])

    def test_rejects_bad_cues_unknown_modes_injection_and_duplication(self):
        for mutation in (
            lambda p: p.update(extra="bad"),
            lambda p: p["chapters"]["coldOpen"][0].update(cue="missing phrase"),
            lambda p: p["chapters"]["coldOpen"][0].update(cue="request"),
            lambda p: p["chapters"]["coldOpen"][0].update(sceneType="arbitrary"),
            lambda p: p["chapters"]["coldOpen"][0].update(visual="<script>"),
            lambda p: p["chapters"]["coldOpen"][0].update(action="https://example.invalid"),
            lambda p: p["chapters"]["coldOpen"][0].update(sound="hidden\u200btext"),
            lambda p: p["chapters"]["coldOpen"][0].update(facts=["F1", "F1"]),
            lambda p: p["chapters"]["coldOpen"][0].update(facts=["invented"]),
            lambda p: p["chapters"]["coldOpen"][0].update(narration=p["chapters"]["coldOpen"][1]["narration"]),
        ):
            proposal = fixture()
            mutation(proposal)
            with self.subTest(mutation=mutation), self.assertRaises(RuntimeError):
                validate_proposal(proposal)

    def test_rejects_insufficient_diversity_or_fact_coverage(self):
        for key, value in (("sceneType", "architecture"), ("facts", ["F1"])):
            proposal = fixture()
            for items in proposal["chapters"].values():
                for shot in items:
                    shot[key] = value
            with self.assertRaises(RuntimeError):
                validate_proposal(proposal)

    def test_one_local_request_and_retained_rejection(self):
        for valid in (True, False):
            with self.subTest(valid=valid), tempfile.TemporaryDirectory() as name:
                root = Path(name).resolve(strict=True)
                (root / "tmp").mkdir()
                proposal = fixture()
                if not valid:
                    proposal["chapters"]["coldOpen"][0]["cue"] = "missing phrase"
                response = {"model": CREATIVE_CANDIDATE, "done": True, "done_reason": "stop",
                            "response": json.dumps(proposal)}
                tags = {"models": [{"name": CREATIVE_CANDIDATE, "digest": MODEL_DIGEST}]}
                calls = []
                def local(path, body=None, timeout=30):
                    calls.append(path)
                    return {"/api/version": {"version": "test"}, "/api/tags": tags,
                            "/api/generate": response}[path]
                with patch("documentary_director.ROOT", root), \
                     patch("documentary_director.request_local", side_effect=local), \
                     patch("documentary_director.run", return_value=b"test-commit\n"):
                    if valid:
                        target = generate()
                    else:
                        with self.assertRaises(RuntimeError):
                            generate()
                        target = next((root / "tmp").glob("fp060-documentary-proposal-*"))
                self.assertEqual(calls.count("/api/generate"), 1)
                report = json.loads((target / "report.json").read_text())
                self.assertEqual(report["status"], "VALIDATED_PROPOSAL_HOLD" if valid else "REJECTED_PROPOSAL")
                self.assertEqual(report["speechRequests"], 0)
                self.assertEqual(report["renderRequests"], 0)
                self.assertFalse(report["publicationAllowed"])
                self.assertTrue((target / "raw-proposal.json").is_file())
                self.assertEqual((target / "documentary-plan.json").is_file(), valid)


if __name__ == "__main__":
    unittest.main()
