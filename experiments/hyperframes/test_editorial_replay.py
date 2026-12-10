"""Short-budget and distinct-composition contracts without inference or rendering."""
import copy
import unittest

from aws_plan_preview import document, route_stage_plan, validate_editorial
from local_ai_architecture import compile_fixed_proposal, REQUIRED
from render_adapter import RenderSpec
from replay_short_proposal import validate_measured_replay
from test_local_ai_architecture import fixed_proposal


class EditorialReplayTests(unittest.TestCase):
    def short_proposal(self):
        raw = fixed_proposal()
        for shot in raw["shots"].values():
            shot["caption"] = "This example shows a small file moving through the configured service."
        return raw

    def test_short_budget_is_opt_in_and_does_not_change_caption(self):
        raw = self.short_proposal()
        with self.assertRaisesRegex(RuntimeError, "Narration word budget outside bounds"):
            compile_fixed_proposal(raw, REQUIRED)
        plan, shots = compile_fixed_proposal(raw, REQUIRED, short_diagnostic=True)
        self.assertEqual(len(plan["beats"]), 8)
        self.assertEqual(plan["beats"][0]["caption"], raw["shots"]["hook"]["caption"])
        self.assertEqual(len(shots), 8)
        with self.assertRaises(RuntimeError):
            compile_fixed_proposal(raw, REQUIRED - {"aws:s3"}, short_diagnostic=True)
        raw["shots"]["hook"]["caption"] = "<script>bad</script>"
        with self.assertRaises(RuntimeError):
            compile_fixed_proposal(raw, REQUIRED, short_diagnostic=True)

    def test_short_budget_still_rejects_empty_filler(self):
        raw = self.short_proposal()
        for shot in raw["shots"].values():
            shot["caption"] = "Too short."
        with self.assertRaisesRegex(RuntimeError, "Narration word budget outside bounds"):
            compile_fixed_proposal(raw, REQUIRED, short_diagnostic=True)

    def test_editorial_mapping_cannot_change_timing_or_edges(self):
        plan, shots = compile_fixed_proposal(self.short_proposal(), REQUIRED, short_diagnostic=True)
        for mutation in (
            lambda s: s.pop(),
            lambda s: s[0].update(edge="read"),
            lambda s: s[0].update(beat=True),
            lambda s: s[2].update(visualMode="unknown"),
            lambda s: s[0].update(visualMode="summary"),
        ):
            edited = copy.deepcopy(shots)
            mutation(edited)
            with self.assertRaises(RuntimeError):
                validate_editorial(plan, edited)

    def test_retained_speech_requires_exact_content_and_sample_timing(self):
        plan, shots = compile_fixed_proposal(self.short_proposal(), REQUIRED, short_diagnostic=True)
        measured = copy.deepcopy(plan)
        offset = 0
        cues = []
        for i, beat in enumerate(measured["beats"]):
            beat["frames"] = 150 + i
            start = offset * 800 + 4800
            end = (offset + beat["frames"]) * 800 - 8400
            cues.append({"beat": i, "edge": beat["edge"], "caption": beat["caption"],
                         "startFrame": offset, "endFrame": offset + beat["frames"],
                         "speechStartSample": start, "speechEndSample": end,
                         "speechSamples": end - start})
            offset += beat["frames"]
        narration = {"frames": offset, "beats": cues}
        validate_measured_replay(plan, measured, shots, shots, narration)
        for mutation in (
            lambda p, e, n: p["beats"][0].update(caption="Different speech."),
            lambda p, e, n: p["beats"][0].update(frames=151),
            lambda p, e, n: e[0].update(visualMode="summary"),
            lambda p, e, n: n["beats"][0].update(speechStartSample=0),
            lambda p, e, n: n["beats"][0].update(speechEndSample=999999),
            lambda p, e, n: n["beats"].pop(),
        ):
            with self.subTest(mutation=mutation), self.assertRaises(RuntimeError):
                edited, modes, speech = copy.deepcopy((measured, shots, narration))
                mutation(edited, modes, speech)
                validate_measured_replay(plan, edited, shots, modes, speech)

    def test_route_closeup_preserves_direction_and_does_not_mutate_graph(self):
        plan, _ = compile_fixed_proposal(self.short_proposal(), REQUIRED, short_diagnostic=True)
        original = copy.deepcopy(plan)
        for beat in plan["beats"]:
            closeup = route_stage_plan(plan, beat)
            edge = next(edge for edge in plan["edges"] if edge["id"] == beat["edge"])
            self.assertEqual(closeup["edges"], [edge])
            self.assertEqual(closeup["beats"], [beat])
            self.assertEqual({node["id"] for node in closeup["nodes"]}, {edge["from"], edge["to"]})
        self.assertEqual(plan, original)

    def test_distinct_modes_use_only_local_assets(self):
        plan, shots = compile_fixed_proposal(self.short_proposal(), REQUIRED, short_diagnostic=True)
        overlays = [f'<svg><path id="route-{i}"/><circle id="packet-{i}"/></svg>' for i in range(8)]
        for spec in (RenderSpec(1920, 1080, 960), RenderSpec(1080, 1920, 960)):
            output = document(plan, spec, overlays, shots)
            for mode in ("overview", "route-flow", "service-focus", "summary"):
                self.assertIn(" mode-" + mode, output)
            self.assertIn('class="focus-panel"', output)
            self.assertIn('class="recap-panel"', output)
            self.assertIn('background-image:url(./icons/aws-s3.svg)', output)
            self.assertNotIn('src="./icons/', output)
            self.assertIn('class="focus-packet"', output)
            self.assertIn('const vertical=' + str(spec.height > spec.width).lower(), output)
            self.assertIn('src="./route-1.svg"', output)
            self.assertIn('src="./stage-0.svg"', output)
            for i, shot in enumerate(shots):
                self.assertEqual(f'id="route-{i}"' in output, shot["visualMode"] == "route-flow")
            self.assertNotIn("https://", output)
            self.assertIn('data-duration="32.0"', output)


if __name__ == "__main__":
    unittest.main()
