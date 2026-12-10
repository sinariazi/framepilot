"""Offline structured plan contracts; real D2 and HyperFrames execution is separate."""
import copy
from pathlib import Path
import tempfile
import unittest

from aws_plan_preview import FIXTURE, d2_source, document, route_overlay, validate_plan
from render_adapter import RenderSpec, read_json


class AwsPlanTests(unittest.TestCase):
    def setUp(self):
        self.plan = read_json(FIXTURE)

    def test_reference_plan_and_duration(self):
        self.assertEqual(validate_plan(self.plan), self.plan)
        self.assertEqual(sum(b["frames"] for b in self.plan["beats"]), 480)

    def test_reject_injection_and_unavailable_concepts(self):
        for mutation in (
            lambda p: p.update(extra="arbitrary"),
            lambda p: p.update(version=True),
            lambda p: p["nodes"][0].update(id="a; import: evil"),
            lambda p: p["nodes"][0].update(concept="https://example.com/image.svg"),
            lambda p: p["nodes"][0].update(concept="azure:aks"),
            lambda p: p["edges"][0].update(relation='x"; import: evil'),
            lambda p: p["beats"][0].update(caption="<script>alert(1)</script>"),
            lambda p: p["beats"][0].update(frames=True),
        ):
            with self.subTest(mutation=mutation), self.assertRaises(RuntimeError):
                plan = copy.deepcopy(self.plan)
                mutation(plan)
                validate_plan(plan)

    def test_reject_invalid_graph_and_timing(self):
        for mutation in (
            lambda p: p["edges"][0].update(to="missing"),
            lambda p: p["edges"][0].update(to="client"),
            lambda p: p["edges"].append(dict(p["edges"][0], id="duplicate")),
            lambda p: p["nodes"].append({"id": "isolated", "concept": "aws:s3"}),
            lambda p: p["beats"].pop(),
            lambda p: p["beats"][0].update(edge="unknown"),
            lambda p: p["beats"][0].update(frames=241),
            lambda p: p["beats"][0].update(frames=74),
        ):
            with self.subTest(mutation=mutation), self.assertRaises(RuntimeError):
                plan = copy.deepcopy(self.plan)
                mutation(plan)
                validate_plan(plan)

    def test_layout_and_highlight_are_data_driven(self):
        first = d2_source(self.plan, "right", "request")
        second = d2_source(self.plan, "right", "query")
        portrait = d2_source(self.plan, "down", "request")
        self.assertEqual(first.replace("direction: right", "direction: down", 1), portrait)
        self.assertNotEqual(first, second)
        self.assertEqual(first.count('style.stroke: "#007E87"'), 1)
        self.assertEqual(second.count('style.stroke: "#007E87"'), 1)
        for text in (first, second, portrait):
            self.assertIn("icon: ./icons/aws-lambda.svg", text)
            self.assertIn("n0 -> n1:", text)
            self.assertIn("n2 -> n3:", text)
            self.assertNotIn("https://", text)
        self.assertEqual(first.replace("#007E87", "#A8B6C5"), second.replace("#007E87", "#A8B6C5"))

    def test_alternate_topology_uses_same_compiler(self):
        plan = copy.deepcopy(self.plan)
        plan["nodes"][3]["concept"] = "aws:s3"
        plan["edges"][2]["relation"] = "Read object"
        plan["beats"][2]["caption"] = "Lambda reads an object from Amazon S3."
        self.assertIn("icon: ./icons/aws-s3.svg", d2_source(plan, "right", "query"))
        self.assertNotIn("aws-dynamodb.svg", d2_source(plan, "right", "query"))

    def test_overlay_follows_exact_highlighted_path_and_viewport(self):
        svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1245 441">
        <svg x="10" y="20" width="1000" height="400" viewBox="-20 -10 1000 400">
        <g transform="translate(4 5)"><path class="connection" stroke="#007E87"
        d="M 20 30 C 40 30 40 80 100 80" marker-end="url(#arrow)"/>
        <path class="connection" stroke="#A8B6C5" d="M 0 0 L 10 10"/></g>
        </svg></svg>"""
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / "stage.svg"
            path.write_text(svg, encoding="utf-8")
            overlay = route_overlay(path, 2)
            self.assertIn('viewBox="0 0 1245 441"', overlay)
            self.assertIn('viewBox="-20 -10 1000 400"', overlay)
            self.assertIn('transform="translate(4 5)"', overlay)
            self.assertIn('id="route-2" d="M 20 30 C 40 30 40 80 100 80"', overlay)
            self.assertIn('id="packet-2"', overlay)
            self.assertNotIn("marker-end", overlay)
            self.assertNotIn("M 0 0 L 10 10", overlay)
            for changed in (
                svg.replace("#007E87", "#A8B6C5"),
                svg.replace("#A8B6C5", "#007E87"),
                svg.replace("M 20 30 C 40 30 40 80 100 80", "invalid"),
            ):
                path.write_text(changed, encoding="utf-8")
                with self.assertRaises(RuntimeError):
                    route_overlay(path, 2)

    def test_motion_template_uses_route_geometry_not_hardcoded_positions(self):
        overlays = [f'<svg><path id="route-{i}"/><circle id="packet-{i}"/></svg>' for i in range(4)]
        output = document(self.plan, RenderSpec(1080, 1920, 480), overlays)
        self.assertIn("getTotalLength()", output)
        self.assertIn("getPointAtLength(cursor.distance)", output)
        self.assertIn('marker.setAttribute("cx",p.x)', output)
        self.assertIn('marker.setAttribute("cy",p.y)', output)
        self.assertIn('id="packet-3"', output)
        with self.assertRaises(RuntimeError):
            document(self.plan, RenderSpec(1080, 1920, 480), overlays[:1])

    def test_progress_has_empty_initial_width_and_no_transform_conflict(self):
        for spec in (RenderSpec(1920, 1080, 480), RenderSpec(1080, 1920, 480)):
            with self.subTest(spec=spec):
                output = document(self.plan, spec)
                self.assertIn("#progress{width:0%;height:100%;background:#007E87}", output)
                self.assertIn(
                    'timeline.fromTo("#progress",{width:"0%"},{width:"100%",duration:16.0,ease:"none"},0);',
                    output,
                )
                self.assertNotIn("transform:scaleX", output)
                self.assertNotIn("scaleX:", output)

    def test_html_uses_local_stages_and_frame_durations(self):
        output = document(self.plan, RenderSpec(1080, 1920, 480))
        self.assertIn('data-duration="16.0"', output)
        self.assertIn("const frames=[120, 120, 120, 120]", output)
        self.assertEqual(output.count('class="stage hidden-stage"'), 3)
        self.assertIn('id="stage-0"', output)
        self.assertIn('src="./stage-3.svg"', output)
        self.assertIn("window.__timelines.main=timeline", output)
        self.assertNotIn("https://", output)


if __name__ == "__main__":
    unittest.main()
