"""Trusted alternative-renderer reference. Run only with validated local inputs.

No AI code execution. Technology images are rasterized from the exact retained
source SVGs by the benchmark runner; all other shapes are diagram structure.
"""
import json
from pathlib import Path
import textwrap

from manim import (
    Arrow, Circle, Create, Dot, DOWN, FadeIn, FadeOut, Group,
    GrowArrow, ImageMobject, LEFT, Line, MovingCameraScene, RIGHT,
    RoundedRectangle, Text, UP, Write, smooth,
)
import numpy as np

BG = "#0D1D30"
WHITE = "#F5F8FC"
MUTED = "#AAC2D4"
INK = "#14324B"
TEAL = "#44D3C3"
RED = "#FF777B"
AMBER = "#F9C477"
FONT = "Arial"


class MotionReference(MovingCameraScene):
    """Three source-backed, measured opening shots with meaningful camera moves."""

    def construct(self):
        plan = json.loads(Path("motion-plan.json").read_text(encoding="utf-8"))
        self.camera.background_color = BG
        self.original_width = self.camera.frame.width
        self.clock_frames = 0
        self.add_hud("SYSTEMS OF TOMORROW  /  KUBERNETES  /  ILLUSTRATIVE IP ADDRESSES",
                     0.0, 3.64, 19, MUTED)
        for i, shot in enumerate(plan["shots"]):
            self.shot(i, shot, plan["cues"][i*2:i*2+2])
        if self.clock_frames != plan["frames"]:
            raise RuntimeError("Reference timeline frame mismatch")

    def add_hud(self, text, x, y, size, color=WHITE, max_width=13.0, *, max_height=None, weight="NORMAL"):
        """Keep labels/captions within the moving camera viewport."""
        lines = [Text(line, font=FONT, font_size=size, color=color, weight=weight)
                 for line in text.split("\n")]
        m = Group(*lines).arrange(DOWN, buff=.11)
        if m.width > max_width:
            m.scale_to_fit_width(max_width)
        if max_height is not None and m.height > max_height:
            m.scale_to_fit_height(max_height)
        base_width = m.width
        def anchor(obj):
            ratio = self.camera.frame.width / self.original_width
            obj.scale_to_fit_width(base_width * ratio)
            obj.move_to(self.camera.frame.get_center() + np.array([x*ratio,y*ratio,0]))
        anchor(m)
        m.add_updater(anchor)
        self.add_foreground_mobjects(m)
        return m

    def drop_hud(self, m):
        self.remove_foreground_mobjects(m)
        m.clear_updaters()
        self.remove(m)

    def caption(self, value):
        return self.add_hud("\n".join(textwrap.wrap(value, width=64)),
                            0,-3.28,33,WHITE,12.6,max_height=1.0)

    def card(self, concept, title, detail, x, y):
        icon = ImageMobject(str(Path("artwork") / (concept + ".png")))
        icon.scale_to_fit_height(1.02)
        icon.move_to([x,y+.37,0])
        box = RoundedRectangle(width=2.95,height=2.35,corner_radius=.15,
                               stroke_color="#7299B6",stroke_width=2,
                               fill_color=WHITE,fill_opacity=1).move_to([x,y,0])
        label = Text(title,font=FONT,font_size=29,color=INK,weight="BOLD").move_to([x,y-.45,0])
        sub = Text(detail,font=FONT,font_size=23,color=INK).move_to([x,y-.85,0])
        for obj in (label,sub):
            if obj.width > 2.65:
                obj.scale_to_fit_width(2.65)
        return Group(box,icon,label,sub)

    def route(self, a, b, color=TEAL):
        # Arrows connect card boundaries; no invented service artwork.
        return Arrow(a.get_right(), b.get_left(), buff=.12, color=color,
                     stroke_width=5, max_tip_length_to_length_ratio=.12)

    def play_frames(self, frames, *animations):
        if type(frames) is not int or frames < 1:
            raise RuntimeError("Invalid reference animation duration")
        # Animated intervals use an exclusive sampling endpoint. Frozen
        # waits instead truncate the duration to a whole frame count in the
        # pinned renderer; a negative epsilon loses a frame per wait.
        if animations:
            self.play(*animations, run_time=(frames - 1e-7) / 30, rate_func=smooth)
        else:
            self.wait((frames + 1e-7) / 30, frozen_frame=True)
        self.clock_frames += frames

    def phase(self, frames, *actions):
        """Distribute measured clause frames across purposeful visible actions."""
        if frames < len(actions)*6:
            raise RuntimeError("Clause too short for reference choreography")
        widths = [frames//len(actions)]*len(actions)
        for j in range(frames%len(actions)):
            widths[j] += 1
        for n,action in zip(widths,actions):
            self.play_frames(n,*action)

    def camera_to(self,x=0,y=0,scale=1.0):
        return self.camera.frame.animate.set(width=self.original_width*scale).move_to([x,y,0])

    def shot(self,index,timing,cues):
        # Captions use exact historical frame boundaries. The story event is
        # triggered at the first frame at/after the second clause speech onset.
        import math
        first,second=cues
        if self.clock_frames != first["startFrame"]:
            raise RuntimeError("Shot boundary mismatch")
        start,mid,end=first["startFrame"],first["endFrame"],second["endFrame"]
        action=math.ceil(second["speechStartSample"]/800)
        if mid!=second["startFrame"] or action<mid or end<=action:
            raise RuntimeError("Invalid measured shot")
        self.camera.frame.set(width=self.original_width).move_to([0,0,0])
        titles=("One request. One fragile address.",
                "Pods are replaceable.",
                "A stable destination changes everything.")
        title=self.add_hud(titles[index],0,2.95,41,weight="BOLD")
        caption=self.caption(first["caption"])
        client=self.card("generic-client","Client","Stock check",-4.65,.3)
        old=self.card("kubernetes-pod","Pod A","10.0.0.12",3.9,.3)
        new=self.card("kubernetes-pod","Pod B","10.0.0.27",3.9,.3)
        service=self.card("kubernetes-service","Service","10.96.0.10",0,.3)
        objects=[]
        if index==0:
            route=self.route(client,old)
            packet=Dot(route.get_start(),radius=.15,color=AMBER)
            fail=Text("×",font_size=85,color=RED).move_to([.05,.34,0])
            objects=[client,old,route,packet,fail]
            self.phase(mid-start,
                       (FadeIn(client,shift=RIGHT*.25),FadeIn(old,shift=LEFT*.25)),
                       (GrowArrow(route),),
                       (FadeIn(packet),),
                       (packet.animate.move_to(route.get_center()),),
                       (self.camera_to(-.35,0,.96),packet.animate.move_to(route.get_end())))
            self.drop_hud(caption);caption=self.caption(second["caption"])
            self.play_frames(action-mid) if action>mid else None
            self.phase(end-action,
                       (route.animate.set_color(RED),FadeOut(packet),FadeIn(fail)),
                       (self.camera_to(-.25,0,.94),),
                       (self.camera_to(0,0,1.0),))
        elif index==1:
            old.move_to([-3.5,.3,0]);new.move_to([3.5,.3,0])
            divider=Line([0,-1.05,0],[0,1.65,0],color=MUTED,stroke_width=2)
            tag=Text("Different IP",font=FONT,font_size=34,color=AMBER,weight="BOLD").move_to([0,-1.65,0])
            objects=[old,new,divider,tag]
            self.phase(mid-start,(FadeIn(old,shift=RIGHT*.25),),
                       (self.camera_to(-1.5,0,.83),),
                       (self.camera_to(-.5,0,.95),))
            self.drop_hud(caption);caption=self.caption(second["caption"])
            self.play_frames(action-mid) if action>mid else None
            self.phase(end-action,(Create(divider),FadeIn(new,shift=LEFT*.3)),
                       (FadeOut(old,shift=UP*.2),self.camera_to(.45,0,.94)),
                       (Write(tag),self.camera_to(0,0,1.0)))
        else:
            old.move_to([4.25,1.16,0]);new.move_to([4.25,-1.30,0])
            client.move_to([-4.25,.15,0]);service.move_to([0,.15,0])
            one=self.route(client,service)
            two=self.route(service,old)
            three=self.route(service,new)
            packet=Dot(one.get_start(),radius=.15,color=AMBER)
            ring=Circle(radius=1.65,color=TEAL,stroke_width=5).move_to(service.get_center())
            objects=[client,service,old,new,one,two,three,packet,ring]
            self.phase(mid-start,(FadeIn(client),FadeIn(old)),
                       (FadeIn(service),GrowArrow(one)),
                       (GrowArrow(two),self.camera_to(0,0,.95)),
                       (Create(ring),self.camera_to(0,0,1.0)))
            self.drop_hud(caption);caption=self.caption(second["caption"])
            self.play_frames(action-mid) if action>mid else None
            self.phase(end-action,(FadeOut(two),FadeOut(old),FadeIn(new),GrowArrow(three)),
                       (FadeIn(packet),),
                       (packet.animate.move_to(one.get_end()),),
                       (packet.animate.move_to(three.get_start()),),
                       (packet.animate.move_to(three.get_end()),self.camera_to(0,0,.96)),
                       (FadeOut(packet),self.camera_to(0,0,1.0)))
        self.remove(*objects)
        self.drop_hud(caption);self.drop_hud(title)
