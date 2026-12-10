"""Trusted optional Manim scene for internally compiled graph motion.

The runner stages this source, exact artwork and compiler output in a fresh
private directory. Never point Manim at model-authored Python.
"""
import json
from pathlib import Path
import textwrap

import numpy as np
from manim import (Arrow, Dot, FadeIn, FadeOut, Group, GrowArrow, ImageMobject,
                   Line, MoveAlongPath, RoundedRectangle, Scene, Text, VMobject,
                   DOWN, smooth, linear)


def native_duration(frames, *, frozen):
    """Pinned Manim frame quantization for exclusive play and truncated waits."""
    if type(frames) is not int or frames < 1 or type(frozen) is not bool:
        raise RuntimeError("Invalid native frame duration")
    return (frames + (1e-7 if frozen else -1e-7)) / 30


class GraphMotion(Scene):
    def construct(self):
        plan = json.loads(Path("compiled-motion.json").read_text(encoding="utf-8"))
        self.camera.background_color = "#0D1D30"
        self.nodes = {n["id"]: self.card(n) for n in plan["nodes"]}
        self.edges = {}
        self.inactive = set()
        self.status = self.label(plan["initialStatus"], -2.05, 29, "#44D3C3")
        self.add(self.label("ILLUSTRATIVE ARCHITECTURE", 3.64, 18),
                 self.label(plan["title"], 2.95, 39), self.status)
        caption = None
        previous = None
        clock = plan["startFrame"]
        for action in plan["actions"]:
            if action["startFrame"] != clock:
                raise RuntimeError("Discontinuous motion clock")
            cue = next(c for c in plan["captions"]
                       if c["startFrame"] <= clock < c["endFrame"])
            if action["endFrame"] > cue["endFrame"]:
                raise RuntimeError("Action crosses caption boundary")
            if caption is None or cue["text"] != previous:
                if caption is not None:
                    self.remove(caption)
                previous = cue["text"]
                caption = self.label(previous, -3.25, 32, max_height=1.0, wrap=64)
                self.add(caption)
            frames = action["endFrame"] - clock
            animations, cleanup = self.action(action)
            if animations:
                self.play(*animations, run_time=native_duration(frames, frozen=False),
                          rate_func=linear if action["kind"] == "packetRoute" else smooth)
            else:
                self.wait(native_duration(frames, frozen=True), frozen_frame=True)
            self.remove(*cleanup)
            clock = action["endFrame"]
        if clock != plan["endFrame"]:
            raise RuntimeError("Incomplete graph motion timeline")

    def label(self, value, y, size, color="#F5F8FC", max_height=.65, wrap=80):
        lines = [Text(line, font="Arial", font_size=size, color=color)
                 for line in textwrap.wrap(value, width=wrap)]
        group = Group(*lines).arrange(DOWN, buff=.11)
        if group.width > 12.6:
            group.scale_to_fit_width(12.6)
        if group.height > max_height:
            group.scale_to_fit_height(max_height)
        return group.move_to([0, y, 0])

    def card(self, node):
        x = (node["x"] - 960) / 135
        y = (500 - node["y"]) / 135
        box = RoundedRectangle(width=2.20, height=1.58, corner_radius=.12,
                               fill_color="#F5F8FC", fill_opacity=1,
                               stroke_color="#7299B6", stroke_width=2)
        icon = ImageMobject(str(Path("artwork") / (node["concept"].replace(":", "-") + ".png")))
        icon.scale_to_fit_height(.70)
        icon.move_to([0, .30, 0])
        title = Text(node["label"], font="Arial", font_size=25, color="#14324B", weight="BOLD")
        detail = Text(node["detail"], font="Arial", font_size=20, color="#14324B")
        for text, yy in ((title, -.24), (detail, -.53)):
            if text.width > 1.99:
                text.scale_to_fit_width(1.99)
            text.move_to([0, yy, 0])
        return Group(box, icon, title, detail).move_to([x, y, 0])

    def arrow(self, edge):
        a, b = [self.nodes[key].get_center() for key in edge]
        direction = b - a
        distance = min(1.10 / abs(direction[0]) if direction[0] else float("inf"),
                       .79 / abs(direction[1]) if direction[1] else float("inf"))
        return Arrow(a + direction * distance, b - direction * distance,
                     buff=.06, color="#FF777B" if set(edge) & self.inactive else "#44D3C3",
                     stroke_width=4, max_tip_length_to_length_ratio=.12)

    def action(self, action):
        kind = action["kind"]
        if kind == "hold":
            return [], []
        if kind == "revealObjects":
            return [FadeIn(self.nodes[key]) for key in action["ids"]], []
        if kind == "revealEdges":
            for edge in action["edges"]:
                self.edges[tuple(edge)] = self.arrow(edge)
            return [GrowArrow(arrow) for arrow in self.edges.values()], []
        if kind == "packetRoute":
            points = []
            for a, b in zip(action["path"], action["path"][1:]):
                arrow = self.edges[(a, b)]
                points.extend([arrow.get_start(), arrow.get_end()])
            path = VMobject().set_points_as_corners(points)
            packet = Dot(points[0], radius=.09, color="#F9C477")
            self.add(packet)
            return [MoveAlongPath(packet, path)], [packet]
        if kind == "transitionState":
            animations = []
            self.inactive.update(action["inactiveIds"])
            desired = {tuple(edge) for edge in action["edges"]}
            for edge in list(self.edges):
                if edge not in desired:
                    animations.append(FadeOut(self.edges.pop(edge)))
                elif set(edge) & self.inactive:
                    animations.append(self.edges[edge].animate.set_color("#FF777B"))
            for key in action["revealIds"]:
                animations.append(FadeIn(self.nodes[key]))
            for key in action["inactiveIds"]:
                node = self.nodes[key]
                mark = Line(node.get_corner(np.array([-1, -1, 0])), node.get_corner(np.array([1, 1, 0])),
                            color="#FF777B", stroke_width=5)
                animations.append(FadeIn(mark))
            for edge in sorted(desired - self.edges.keys()):
                self.edges[edge] = self.arrow(edge)
                animations.append(GrowArrow(self.edges[edge]))
            old = self.status
            self.status = self.label(action["status"], -2.05, 29, "#44D3C3")
            animations.extend([FadeOut(old), FadeIn(self.status)])
            return animations, []
        raise RuntimeError("Unsupported compiled graph action")
