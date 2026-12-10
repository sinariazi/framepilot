"""Offline regression for literal Manim positions in the reference scene."""
import ast
from pathlib import Path
import unittest


class ManimReferenceCoordinatesTest(unittest.TestCase):
    def test_literal_move_to_positions_are_three_dimensional(self):
        source = Path(__file__).with_name("manim_reference_scene.py")
        tree = ast.parse(source.read_text(encoding="utf-8"))
        positions = [
            node
            for node in ast.walk(tree)
            if isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr == "move_to"
            and node.args
            and isinstance(node.args[0], (ast.List, ast.Tuple))
        ]
        self.assertGreaterEqual(len(positions), 6)
        for node in positions:
            with self.subTest(line=node.lineno):
                self.assertEqual(len(node.args[0].elts), 3)


    def test_exact_frozen_wait_and_animated_duration(self):
        # Exercise the actual method without installing the optional renderer.
        from unittest.mock import Mock
        source = Path(__file__).with_name("manim_reference_scene.py")
        tree = ast.parse(source.read_text(encoding="utf-8"))
        method = next(n for n in ast.walk(tree)
                      if isinstance(n, ast.FunctionDef) and n.name == "play_frames")
        namespace = {"smooth": object()}
        exec(compile(ast.Module(body=[method], type_ignores=[]), str(source), "exec"), namespace)
        scene = Mock()
        scene.clock_frames = 0
        namespace["play_frames"](scene, 6)
        duration = scene.wait.call_args.args[0]
        self.assertEqual(int(duration * 30), 6)
        self.assertTrue(scene.wait.call_args.kwargs["frozen_frame"])
        namespace["play_frames"](scene, 35, object())
        duration = scene.play.call_args.kwargs["run_time"]
        import math
        self.assertEqual(math.ceil(duration * 30), 35)
        self.assertEqual(scene.clock_frames, 41)

    def test_independent_phase_roster(self):
        from manim_motion_benchmark import expected_segment_frames
        boundaries = (0, 173, 306, 401, 645, 870, 951)
        cues = [{"startFrame": a, "endFrame": b, "speechStartSample": (a + 6) * 800}
                for a, b in zip(boundaries, boundaries[1:])]
        expected = [35, 35, 35, 34, 34, 6, 43, 42, 42,
                    32, 32, 31, 6, 80, 79, 79,
                    57, 56, 56, 56, 6, 13, 13, 13, 12, 12, 12]
        self.assertEqual(expected_segment_frames(cues), expected)
        self.assertEqual(sum(expected), 951)

if __name__ == "__main__":
    unittest.main()
