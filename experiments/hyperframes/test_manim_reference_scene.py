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


if __name__ == "__main__":
    unittest.main()
