"""Offline regression for topic-independent graph choreography."""
import copy
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from framepilot_video.motion import allocate_frames, compile_graph_motion
from framepilot_video.technical_scenes import item, scene


def cue(start, end, onset, caption):
    return {"startFrame": start, "endFrame": end,
            "speechStartSample": onset * 800, "speechEndSample": end * 800 - 1,
            "caption": caption}


def fixture():
    value = scene("A stable destination", [
        item("client", "generic:client", "left", "Client", "Request"),
        item("service", "kubernetes:service", "center", "Service", "Stable IP"),
        item("old", "kubernetes:pod", "upper", "Pod A", "Old IP"),
        item("new", "kubernetes:pod", "lower", "Pod B", "New IP"),
    ], [("client", "service"), ("service", "old")],
       [("client", "service"), ("service", "new")],
       "Initial route", "New request", initial_route=["client", "service", "old"],
       final_route=["client", "service", "new"], inactive=["old"], show=["new"])
    return value, [cue(60, 180, 66, "Initial route"), cue(180, 300, 186, "New request")]


class GraphMotionTest(unittest.TestCase):
    def compile(self, value, cues):
        return compile_graph_motion(value, cues, {n["concept"] for n in value["nodes"]})

    def test_exact_absolute_frame_budget_and_state_transition(self):
        value, cues = fixture()
        result = self.compile(value, cues)
        actions = result["actions"]
        self.assertEqual(actions[0]["startFrame"], 60)
        self.assertEqual(actions[-1]["endFrame"], 300)
        self.assertTrue(all(a["endFrame"] == b["startFrame"] for a, b in zip(actions, actions[1:])))
        self.assertEqual(result["transitionFrame"], 186)
        transition = next(a for a in actions if a["kind"] == "transitionState")
        self.assertEqual(transition["startFrame"], 186)
        self.assertEqual(transition["inactiveIds"], ["old"])
        self.assertEqual(transition["revealIds"], ["new"])
        self.assertFalse(result["publicationAllowed"])
        self.assertFalse(next(n for n in result["nodes"] if n["id"] == "new")["initiallyVisible"])
        self.assertEqual([a["path"] for a in actions if a["kind"] == "packetRoute"],
                         [["client", "service", "old"], ["client", "service", "new"]])
        self.assertEqual(result, self.compile(value, cues))

    def test_independent_aws_graph(self):
        value = scene("Queue processing", [
            item("producer", "generic:client", "left", "Producer", "Send job"),
            item("queue", "aws:sqs", "center", "Queue", "Message"),
            item("consumer", "aws:lambda", "right", "Consumer", "Process"),
        ], [("producer", "queue")], [("producer", "queue"), ("queue", "consumer")],
            "Queued", "Processing", initial_route=["producer", "queue"],
            final_route=["queue", "consumer"], show=["consumer"])
        result = self.compile(value, [cue(0, 120, 6, "Queued"), cue(120, 240, 126, "Processing")])
        self.assertEqual(result["endFrame"], 240)
        self.assertIn("aws:sqs", [n["concept"] for n in result["nodes"]])
        self.assertEqual(result["actions"][-2]["path"], ["queue", "consumer"])

    def test_rejects_bad_graph_and_timing(self):
        value, cues = fixture()
        for change, message in [
            (lambda v: v.update(finalRoute=["client", "service", "old"],
                                after=[["client", "service"], ["service", "old"]]), "inactive"),
            (lambda v: v.update(before=[["client", "service"], ["service", "new"]],
                                initialRoute=["client", "service", "new"]), "hidden"),
            (lambda v: v["nodes"][2].update(position="right"), "Overlapping"),
        ]:
            candidate = copy.deepcopy(value)
            change(candidate)
            with self.subTest(message=message), self.assertRaisesRegex(RuntimeError, message):
                self.compile(candidate, cues)
        invalid = copy.deepcopy(cues)
        invalid[1]["speechStartSample"] = 299 * 800
        with self.assertRaisesRegex(RuntimeError, "Insufficient measured time"):
            self.compile(value, invalid)
        invalid = copy.deepcopy(cues)
        invalid[1]["startFrame"] += 1
        with self.assertRaisesRegex(RuntimeError, "Noncontiguous"):
            self.compile(value, invalid)
        with self.assertRaisesRegex(RuntimeError, "Missing source-backed object"):
            compile_graph_motion(value, cues, {"generic:client"})

    def test_weighted_allocation(self):
        operations = [({}, 2), ({}, 3), ({}, 1)]
        for frames in range(36, 200):
            result = allocate_frames(frames, operations)
            self.assertEqual(sum(result), frames)
            self.assertGreaterEqual(min(result), 12)
        with self.assertRaisesRegex(RuntimeError, "Insufficient"):
            allocate_frames(35, operations)


    def test_packet_budget_and_explicit_private_cli(self):
        actions = [({"kind": "packetRoute", "path": ["a", "b", "c"]}, 2), ({"kind": "hold"}, 1)]
        with self.assertRaisesRegex(RuntimeError, "Insufficient measured time"):
            allocate_frames(35, actions)
        self.assertEqual(allocate_frames(36, actions), [24, 12])
        from framepilot_video.cli import parser
        args = ["render-graph-motion", "--import-dir", "tmp",
                "--manifest-sha256", "a" * 64, "--scene", "scene.json",
                "--scene-sha256", "b" * 64, "--cues", "cues.json",
                "--cues-sha256", "c" * 64]
        with self.assertRaises(SystemExit):
            parser().parse_args(args)
        result = parser().parse_args(args + ["--private-review-preview"])
        self.assertTrue(result.private_review_preview)
        self.assertEqual(result.action, "render-graph-motion")


    def test_native_frame_quantization_and_coordinates(self):
        # The staged scene is standalone and optional; no Manim import needed.
        import ast
        import math
        source = Path(__file__).resolve().parents[1] / "framepilot_video" / "manim_graph_scene.py"
        tree = ast.parse(source.read_text(encoding="utf-8"))
        helper = next(n for n in tree.body if isinstance(n, ast.FunctionDef)
                      and n.name == "native_duration")
        namespace = {}
        exec(compile(ast.Module(body=[helper], type_ignores=[]), str(source), "exec"), namespace)
        duration = namespace["native_duration"]
        for frames in range(1, 3601):
            self.assertEqual(int(duration(frames, frozen=True) * 30), frames)
            self.assertEqual(math.ceil(duration(frames, frozen=False) * 30), frames)
        for node in ast.walk(tree):
            if (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
                    and node.func.attr == "move_to" and node.args
                    and isinstance(node.args[0], (ast.List, ast.Tuple))):
                self.assertEqual(len(node.args[0].elts), 3)
        for frames in (0, -1, 1.5, True):
            with self.assertRaises(RuntimeError):
                duration(frames, frozen=True)



if __name__ == "__main__":
    unittest.main()
