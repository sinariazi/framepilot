"""Author the first actual seated Snow performance in the retained workspace.

This is editable shot blocking, not a finished animation. No embedded scripts,
external assets, model calls or original-scene writes. Render four representative
poses with EEVEE and one optional native Cycles hero, retaining the animation.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import sys
import time
import subprocess
from array import array

import bpy
from mathutils import Matrix, Vector

SCENE_SHA = "feb38bf46dd6b389d53e3c40145fb57364570492f728cf1215673801c408b42e"
LAYOUT_SHA = "8947ea5e65b953b8c5f4d09b6dc2ba864079d822d0706b33a0ab55ff2d1adbd1"
INVENTORY_SHA = "3e6c959508156ff8739cee7b352480aa41050575dcd4cb8204c71ecdbde2ff70"
CREDIT = "Snow Rig (CC) Blender Foundation | studio.blender.org"


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def write(path, data):
    with path.open("x", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
        f.write("\n")


def vec(v):
    return [round(float(x), 6) for x in v]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--cycles-hero", action="store_true")
    parser.add_argument("--motion-preview", action="store_true")
    parser.add_argument("--face-review", action="store_true")
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    out = args.out.resolve(strict=True)
    require(not any(out.iterdir()), "Output must be an empty directory")
    source = Path(bpy.data.filepath).resolve(strict=True)
    require(sha(source) == SCENE_SHA, "Unexpected retained workspace")
    layout_path, inventory_path = source.parent/"stage-layout.json", source.parent/"rig-inventory.json"
    require(sha(layout_path)==LAYOUT_SHA and sha(inventory_path)==INVENTORY_SHA,
            "Retained control inventory or layout changed")
    layout = json.loads(layout_path.read_text())
    inv = json.loads(inventory_path.read_text())
    require(inv["boneCount"]==1494 and inv["rig"]=="RIG-Snow", "Wrong rig")
    rig = bpy.data.objects["RIG-Snow"]
    bones = rig.pose.bones
    require(len(bones)==1494, "Rig changed")
    # Verify all 33 retained external files, including UDIM tiles.
    original = source.parents[2]/"assets/snow/Snow"
    for t in inv["textures"]:
        p = (original/t["file"]).resolve(strict=True)
        require(p.is_relative_to(original.resolve()) and sha(p)==t["sha256"],
                "Texture mismatch: "+t["file"])
    scene = bpy.context.scene
    bpy.context.view_layer.update()
    origin, right, forward = (Vector(layout[k]) for k in ("origin","right","forward"))
    scale = layout["scale"]
    up = Vector((0,0,1))
    def point(x,y,z):
        return origin+scale*(right*x+forward*y+up*z)

    # Work with the existing generated CloudRig controls, not deformation bones.
    props = bones["Properties"]
    active_names = ["TORSO-Spine","FK-OS-Chest","FK-Neck","FK-Head","TGT-Eyes"]
    for s in ("L","R"):
        active_names += [f"{n}.{s}" for n in ("IK-Wrist","IK-Foot","POLE-UpperArm","POLE-Thigh",
            "MSTR-Eyebrow","MSTR-Eyelid_Upper","MSTR-Eyelid_Lower","ACT-Lips_Corner")]
    fingers = ("Index","Middle","Ring","Pinky")
    for s in ("L","R"):
        active_names += [f"FK-Finger_{digit}{joint}.{s}" for digit in fingers
                         for joint in range(1,4)]
    for n in active_names:
        require(bones.get(n) is not None and not bones[n].bone.use_deform, "Missing control "+n)
    if rig.animation_data:
        rig.animation_data.action = None
        for track in rig.animation_data.nla_tracks:
            track.mute = True
    for side in ("left","right"):
        for limb in ("upperarm","thigh"):
            require(float(props[f"ik_{side}_{limb}"])==1.0, "IK expected")
            props[f"ik_stretch_{side}_{limb}"]=0.0
            props[f"ik_pole_follow_{side}_{limb}"]=0.0
    rig.update_tag()
    bpy.context.view_layer.update()
    base = {n:bones[n].matrix_basis.copy() for n in active_names}
    def world(n):
        return rig.matrix_world @ bones[n].matrix
    def assign(n,m):
        bones[n].matrix = rig.matrix_world.inverted() @ m
        bpy.context.view_layer.update()
    def position(n,target):
        # Compensate for constrained parent evaluation, never edit constraints.
        for _ in range(3):
            m=world(n)
            m.translation=target
            assign(n,m)
            if (world(n).translation-target).length < .001:
                break
        return (world(n).translation-target).length
    def turn(n,axis,degrees):
        m=world(n)
        p=m.translation.copy()
        m=Matrix.Rotation(math.radians(degrees),4,axis) @ m
        m.translation=p
        assign(n,m)
    wrist_base = {s:world("IK-Wrist."+s).copy() for s in ("L","R")}
    foot_base = {s:world("IK-Foot."+s).copy() for s in ("L","R")}
    torso_base=world("TORSO-Spine").translation.copy()
    arm_length={s:sum((rig.matrix_world @ bones[n+"."+s].tail -
                       rig.matrix_world @ bones[n+"."+s].head).length
                      for n in ("UpperArm","Forearm")) for s in ("L","R")}
    def wrist_target(s, target):
        shoulder=rig.matrix_world @ bones["UpperArm."+s].head
        delta=target-shoulder
        limit=arm_length[s]*.88
        if delta.length>limit:
            target=shoulder+delta.normalized()*limit
        position("IK-Wrist."+s,target)
    def tip(s, digit="Index"):
        return rig.matrix_world @ bones[f"Finger_{digit}3.{s}"].tail
    def align_tip(s,target):
        # Correct the wrist from the evaluated fingertip, not from an
        # unreachable assumed wrist offset. Keep elbow flexion and limb length.
        for _ in range(8):
            error=target-tip(s)
            if error.length<.002:
                break
            wrist_target(s,world("IK-Wrist."+s).translation+error*.85)
        return (tip(s)-target).length

    # Move the actual desk and all of its props toward the actor. Preserve
    # their relative placement, the original workspace, and fixed phone.
    desk_shift=-.20
    desk_prefixes=("desk", "report", "phone", "pencil")
    stage=bpy.data.collections["FP | The unfinished report"]
    for obj in stage.objects:
        label=obj.name.removeprefix("FP | ")
        if label.startswith(desk_prefixes):
            obj.location += forward*(desk_shift*scale)
        elif label.startswith("chair"):
            obj.location += forward*(.13*scale)
    bpy.context.view_layer.update()

    # Build an original readable phone feed, no external artwork. Generated
    # coordinates are valid for the retained procedural display mesh (no UV map).
    phone=bpy.data.objects["FP | phone display"]
    # Bring the phone slightly closer still; keep it flat and stationary.
    for obj in stage.objects:
        if obj.name.startswith(("FP | phone body","FP | phone display")):
            obj.location += forward*(-.025*scale)
    bpy.context.view_layer.update()
    screen_z=max((phone.matrix_world@Vector(v)).z for v in phone.bound_box)
    tabletop=bpy.data.objects["FP | desk top"]
    desk_z=max((tabletop.matrix_world@Vector(v)).z for v in tabletop.bound_box)
    desk_wood=tabletop.data.materials[0]
    wood_bsdf=desk_wood.node_tree.nodes.get("Principled BSDF")
    wood_bsdf.inputs["Roughness"].default_value=.60
    phone_center=phone.matrix_world.translation.copy()
    report=bpy.data.objects["FP | report page"].matrix_world.translation.copy()
    image=bpy.data.images.new("FP | original feed",width=144,height=288,alpha=False)
    pixels=array("f")
    palette=[(.13,.25,.23),(.31,.18,.12),(.18,.28,.38),(.34,.28,.16)]
    for y in range(288):
        for x in range(144):
            row=y%72
            col=(y//72)%4
            rgb=(.78,.80,.75)
            if 8<x<136 and 6<row<65:
                rgb=(.53,.59,.56)
                if 15<x<57 and 15<row<56:
                    rgb=palette[col]
                elif 66<x<124 and (18<row<22 or 30<row<34 or 44<row<48):
                    rgb=(.13,.18,.18)
            pixels.extend((*rgb,1))
    image.pixels.foreach_set(pixels)
    image.update()
    image.pack()
    mat=phone.data.materials[0]
    nodes,links=mat.node_tree.nodes,mat.node_tree.links
    bsdf=nodes.get("Principled BSDF")
    coords=nodes.new("ShaderNodeTexCoord")
    mapping=nodes.new("ShaderNodeMapping")
    tex=nodes.new("ShaderNodeTexImage")
    tex.image=image
    tex.extension="REPEAT"
    mix=nodes.new("ShaderNodeMixRGB")
    mix.inputs[1].default_value=(.009,.018,.023,1)
    links.new(coords.outputs["Generated"],mapping.inputs["Vector"])
    links.new(mapping.outputs["Vector"],tex.inputs["Vector"])
    links.new(tex.outputs["Color"],mix.inputs[2])
    links.new(mix.outputs[0],bsdf.inputs["Base Color"])
    links.new(mix.outputs[0],bsdf.inputs["Emission Color"])

    # A more directional look: retain the warm window edge, restrain frontal
    # fill, deepen the room and let the desk practical illuminate the report.
    bpy.data.lights["FP | warm window key"].energy *= .54
    bpy.data.lights["FP | cool bounce"].energy *= .38
    bpy.data.lights["FP | window edge"].energy *= 1.35
    bpy.data.lights["FP | desk lamp practical"].energy *= .9
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value=.18
    try:
        scene.view_settings.look="AgX - Medium High Contrast"
    except (TypeError, ValueError):
        pass
    # A softly luminous exterior, visible through the existing window aperture.
    stage=bpy.data.collections["FP | The unfinished report"]
    mesh=bpy.data.meshes.new("FP | exterior sky")
    mesh.from_pydata([point(-4,-2.8,-1),point(4,-2.8,-1),point(4,-2.8,5),point(-4,-2.8,5)],[],[(0,1,2,3)])
    mesh.update()
    sky=bpy.data.objects.new(mesh.name,mesh)
    stage.objects.link(sky)
    sm=bpy.data.materials.new("FP | dusk gradient")
    sm.use_nodes=True
    nd,lk=sm.node_tree.nodes,sm.node_tree.links
    nd.clear()
    tc=nd.new("ShaderNodeTexCoord")
    sep=nd.new("ShaderNodeSeparateXYZ")
    ramp=nd.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color=(.58,.34,.19,1)
    ramp.color_ramp.elements[1].color=(.075,.18,.30,1)
    em=nd.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value=.65
    output=nd.new("ShaderNodeOutputMaterial")
    lk.new(tc.outputs["Generated"],sep.inputs[0])
    lk.new(sep.outputs["Z"],ramp.inputs[0])
    lk.new(ramp.outputs[0],em.inputs["Color"])
    lk.new(em.outputs[0],output.inputs["Surface"])
    mesh.materials.append(sm)

    def camera(name,location,aim,lens,fstop,focus):
        d=bpy.data.cameras.new("FP | "+name)
        o=bpy.data.objects.new(d.name,d)
        stage.objects.link(o)
        o.location=point(*location)
        o.rotation_euler=(point(*aim)-o.location).to_track_quat("-Z","Y").to_euler()
        d.lens=lens
        d.sensor_width=36
        d.dof.use_dof=True
        d.dof.focus_distance=(point(*focus)-o.location).length
        d.dof.aperture_fstop=fstop
        d.dof.aperture_blades=8
        return o

    wide=camera("01 | seated at report",(1.20,2.35,1.48),(0,.14,1.02),43,4.0,(0,.12,1.22))
    close=camera("02 | distraction",(.92,2.12,1.43),(.05,.13,1.13),43,4.0,(.02,.12,1.22))
    insert=camera("03 | phone and unfinished report",(.30,.73,1.83),(.07,.38,.81),44,5.6,(.27,.35,.82))
    scene.timeline_markers.clear()
    for f,cam in ((1,wide),(115,close),(181,insert)):
        marker=scene.timeline_markers.new(cam.name,frame=f)
        marker.camera=cam

    # Authored blocking: original cue 1 is frames 0..113; cue 2 starts
    # at 114. Blender frames 1..239 correspond exactly to that clock.
    # Start already settling into the chair; a full sit-down and a picked-up
    # handset are not implied. The phone stays on the desk in this blocking.
    beats=[
        # frame, settle, eye attention, head attention, reach, blink,
        # screen on, scroll offset, swipe progress, contact (0 hover, 1 touch)
        (1,.0,0,0,0,0,0,0,0,0),
        (16,.75,0,0,0,0,0,0,0,0),
        (24,1,0,0,0,0,0,0,0,0),
        (37,1,0,0,0,0,0,0,0,0),
        (40,1,0,0,0,1,0,0,0,0),
        (44,1,0,0,0,0,0,0,0,0),
        (60,1,0,0,0,0,0,0,0,0),
        (64,1,0,0,0,0,1,0,0,0),
        (70,1,1,0,0,0,1,0,0,0),
        (80,1,1,.65,0,0,1,0,0,0),
        (91,1,1,1,.15,0,1,0,0,0),
        (114,1,1,1,.70,0,1,0,0,0),
        (126,1,1,1,1,0,1,0,0,0),
        (133,1,1,1,1,0,1,0,0,1),
        (140,1,1,1,1,0,1,0,0,1),
        (155,1,1,1,1,0,1,.18,1,1),
        (161,1,1,1,1,0,1,.18,1,0),
        (174,1,1,1,1,0,1,.18,0,0),
        (186,1,1,1,1,0,1,.18,0,1),
        (191,1,1,1,1,0,1,.18,0,1),
        (209,1,1,1,1,0,1,.38,1,1),
        (216,1,1,1,1,0,1,.38,1,0),
        (228,1,1,.87,.62,0,1,.38,0,0),
        (239,1,1,.87,.62,0,1,.38,0,0),
    ]
    records=[]
    for f,settle,attention,head_attention,reach,blink,awake,scroll,swipe,contact in beats:
        scene.frame_set(f)
        for n,m in base.items():
            bones[n].matrix_basis=m.copy()
        bpy.context.view_layer.update()
        # Torso closer to the desk, with asymmetric weight and small lean.
        position("TORSO-Spine",torso_base+scale*(forward*(.035+.035*reach)-up*(.245+.045*settle)))
        turn("FK-OS-Chest",right,6+3*settle+3*reach)
        turn("FK-OS-Chest",forward,-2*reach)
        turn("FK-Neck",right,5+2*head_attention)
        # Let the head carry the downward look instead of demanding a
        # large ocular rotation. Small asymmetrical changes preserve acting.
        turn("FK-Head",right,15+5*head_attention+2*reach)
        turn("FK-Head",up,9*head_attention-6*(1-head_attention))
        # Two separate near-surface targets; the idle hand no longer mirrors
        # the active arm. These are bone-tip targets, not skin-contact claims.
        right_target=report-forward*(.165*scale)+right*(.035*scale)
        right_target.z=desk_z+.012
        left_rest=phone_center-forward*(.085*scale)+right*(.025*scale)
        left_rest.z=desk_z+.016
        left_touch=phone_center+forward*((-.038+.076*swipe)*scale)
        left_touch.z=screen_z+.009+(.038 if not contact else 0)
        left_target=left_rest.lerp(left_touch,reach)
        for s,sign in (("L",1),("R",-1)):
            n="IK-Foot."+s
            m=foot_base[s].copy()
            m.translation=point(sign*.14,.31,.082)
            assign(n,m)
            position(n,m.translation)
            position("POLE-Thigh."+s,point(sign*.18,.95,.50))
            position("POLE-UpperArm."+s,point(sign*.47,-.16,.65))
            n="IK-Wrist."+s
            m=Matrix.Rotation(math.radians(-sign*84),4,up) @ wrist_base[s]
            # Raise the knuckles for a differentiated index gesture.
            m=Matrix.Rotation(math.radians(8+24*reach if s=="L" else 8),4,right) @ m
            m.translation=point(sign*.25,.13,.86)
            assign(n,m)
            wrist_target(s,m.translation)
            # Independent phalange rotations, using each evaluated bone's
            # direction rather than guessing a local rotation-axis sign.
            for digit in fingers:
                curl=5 if digit=="Index" else (10+18*reach if s=="L" else 10)
                for j,weight in ((1,1.0),(2,.75),(3,.40)):
                    name=f"FK-Finger_{digit}{j}.{s}"
                    direction=(rig.matrix_world @ bones[name].tail -
                               rig.matrix_world @ bones[name].head).normalized()
                    axis=direction.cross(-up)
                    if axis.length>.05:
                        turn(name,axis.normalized(),curl*weight)
            align_tip(s,left_target if s=="L" else right_target)
        gaze=report.lerp(phone_center,attention)
        gaze.z+=.02
        # The source rig's CEN-Eyes +Y axis points along the neutral
        # sight ray. Bound ocular rotation relative to this evaluated
        # head-space direction, not global horizontal. This is intentionally
        # a readable gaze cheat, not exact optical fixation on the desk.
        center=world("CEN-Eyes").translation
        neutral=(rig.matrix_world @ bones["CEN-Eyes"].tail-center).normalized()
        desired=(gaze-center).normalized()
        angle=neutral.angle(desired)
        limit=math.radians(9)
        direction=neutral.slerp(desired,min(1.0,limit/max(angle,1e-8)))
        position("TGT-Eyes",center+direction*.940329)
        eye_angles=[math.degrees(neutral.angle(
            (rig.matrix_world@bones["AIM-Eye."+s].tail-
             rig.matrix_world@bones["AIM-Eye."+s].head).normalized())) for s in ("L","R")]
        for s,sign in (("L",1),("R",-1)):
            n="MSTR-Eyebrow."+s
            position(n,world(n).translation+up*(.003*attention)+right*(-sign*.001*(1-attention)))
            # The inventory specifies local Y translation for these controls.
            bones["MSTR-Eyelid_Upper."+s].location.y-=.019*blink
            bones["MSTR-Eyelid_Lower."+s].location.y+=.004*blink
            n="ACT-Lips_Corner."+s
            position(n,world(n).translation-up*(.001*(1-attention)))
        bpy.context.view_layer.update()
        fingertip=tip("L")
        for n in active_names:
            b=bones[n]
            b.keyframe_insert("location",frame=f,group=n)
            b.keyframe_insert("rotation_quaternion" if b.rotation_mode=="QUATERNION" else
                              "rotation_axis_angle" if b.rotation_mode=="AXIS_ANGLE" else "rotation_euler",frame=f,group=n)
            b.keyframe_insert("scale",frame=f,group=n)
        mix.inputs[0].default_value=awake
        mix.inputs[0].keyframe_insert("default_value",frame=f)
        bsdf.inputs["Emission Strength"].default_value=.45*awake
        bsdf.inputs["Emission Strength"].keyframe_insert("default_value",frame=f)
        mapping.inputs["Location"].default_value=(0,scroll,0)
        mapping.inputs["Location"].keyframe_insert("default_value",frame=f)
        records.append({"frame":f,"cue":1 if f<=114 else 2,"indexTip":vec(fingertip),
            "contactRequested":bool(contact),"swipe":swipe,"feedOffset":scroll,
            "eyeAimDegreesFromNeutral":eye_angles,
            "leftTipTargetError":round((fingertip-left_target).length,5),
            "rightTipTargetError":round((tip("R")-right_target).length,5),
            "leftOtherTipHeightsAboveDesk":{d:round(tip("L",d).z-desk_z,5) for d in fingers[1:]},
            "indexTipHeightAboveScreen":round(float(fingertip.z-screen_z),5),
            "leftWristTargetError":round((world("IK-Wrist.L").translation-(rig.matrix_world@bones["Wrist.L"].head)).length,5),
            "rightWristTargetError":round((world("IK-Wrist.R").translation-(rig.matrix_world@bones["Wrist.R"].head)).length,5),
            "leftFootTargetError":round((world("IK-Foot.L").translation-(rig.matrix_world@bones["Foot.L"].head)).length,5),
            "rightFootTargetError":round((world("IK-Foot.R").translation-(rig.matrix_world@bones["Foot.R"].head)).length,5)})
    # Check the evaluated saved animation at every frame, including interpolation.
    # This gate measures only skeleton geometry, never skin or final acting.
    max_wrist=0.0
    worst_other=1.0
    contact_errors=[]
    for f in range(1,240):
        scene.frame_set(f)
        bpy.context.view_layer.update()
        for s in ("L","R"):
            max_wrist=max(max_wrist,(world("IK-Wrist."+s).translation-
                           (rig.matrix_world@bones["Wrist."+s].head)).length)
            worst_other=min(worst_other,*(tip(s,d).z-desk_z for d in fingers))
        if 133<=f<=155 or 186<=f<=209:
            relative=tip("L")-phone_center
            contact_errors.append({"frame":f,"height":round(tip("L").z-screen_z,5),
                                   "x":round(relative.dot(right),5),
                                   "y":round(relative.dot(forward),5)})
    contact_proxy_pass=all(-.004<=r["height"]<=.022 and abs(r["x"])<=.034 and
                           abs(r["y"])<=.069 for r in contact_errors)
    geometry_pass=max_wrist<=.025 and contact_proxy_pass and worst_other>=-.015
    geometry={"maxWristError":max_wrist,"lowestFingerTipAboveDesk":worst_other,
              "contactFrames":contact_errors,"contactProxyPass":contact_proxy_pass,
              "pass":geometry_pass,"physicalContactQualified":False}
    write(out/"geometry-review.json",geometry)
    print("Skeletal geometry proxy:", "PASS" if geometry_pass else "HOLD",flush=True)
    scene.frame_start=1
    scene.frame_end=239
    scene.render.fps=30
    scene.render.fps_base=1
    scene.frame_set(24)
    scene.camera=wide
    scene.render.resolution_x=1920
    scene.render.resolution_y=1080
    scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    scene.render.image_settings.color_mode="RGB"
    scene.render.filepath=str(out/"opening-")
    bpy.ops.file.make_paths_absolute()
    saved=out/"opening-blocking.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(saved),relative_remap=False)
    write(out/"blocking-poses.json",{"scope":"authored blocking, not physical contact qualification",
          "frames":239,"fps":30,"cueBoundary":114,"poses":records,"phoneCenter":vec(phone_center),
          "screenZ":screen_z,"cameras":[{"name":o.name,"lens":o.data.lens} for o in (wide,close,insert)]})
    # Preview the actual animation poses, not another renderer benchmark.
    # Do not silently fall back to CPU Cycles if EEVEE is unavailable.
    for engine in ("BLENDER_EEVEE","BLENDER_EEVEE_NEXT"):
        try:
            scene.render.engine=engine
            break
        except (TypeError,ValueError):
            continue
    require(scene.render.engine in {"BLENDER_EEVEE","BLENDER_EEVEE_NEXT"},"EEVEE unavailable")
    scene.render.resolution_percentage=67
    images=[]
    for f,name,cam in ((24,"01-report",wide),(91,"02-notice",wide),
                       (151,"03-reach",close),(213,"04-scroll",insert)):
        scene.frame_set(f)
        scene.camera=cam
        path=out/(name+".png")
        scene.render.filepath=str(path)
        start=time.monotonic()
        bpy.ops.render.render(write_still=True)
        require(path.is_file() and path.stat().st_size>10000,"Missing shot image")
        images.append({"frame":f,"file":path.name,"sha256":sha(path),"engine":scene.render.engine,
                       "renderSeconds":round(time.monotonic()-start,3)})
    if args.face_review:
        # Direct cropped face check at two expressive poses and blink peak.
        # Avoid committing a whole sequence before eyes are visually readable.
        face_cam=camera("face review",(.44,1.48,1.43),(0,.12,1.31),70,5.6,(0,.12,1.31))
        for f in (24,40,91,151):
            scene.frame_set(f)
            scene.camera=face_cam
            path=out/f"face-{f:03d}.png"
            scene.render.filepath=str(path)
            start=time.monotonic()
            bpy.ops.render.render(write_still=True)
            require(path.is_file() and path.stat().st_size>10000,"Missing face review")
            images.append({"frame":f,"file":path.name,"sha256":sha(path),
                           "engine":scene.render.engine,"renderSeconds":round(time.monotonic()-start,3)})
    if args.cycles_hero:
        scene.frame_set(91)
        scene.camera=wide
        scene.render.engine="CYCLES"
        scene.cycles.device="GPU"
        prefs=bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type="METAL"
        prefs.refresh_devices()
        require(any(d.type=="METAL" for d in prefs.devices),"No Metal device")
        for d in prefs.devices:
            d.use=d.type=="METAL"
        scene.render.resolution_percentage=100
        path=out/"hero-seated.png"
        scene.render.filepath=str(path)
        start=time.monotonic()
        bpy.ops.render.render(write_still=True)
        require(path.is_file(),"Missing Cycles hero")
        images.append({"frame":91,"file":path.name,"sha256":sha(path),"engine":"CYCLES",
                       "renderSeconds":round(time.monotonic()-start,3)})
    preview=None
    if args.motion_preview and geometry_pass:
        scene.render.engine="BLENDER_EEVEE"
        scene.render.resolution_percentage=50
        frames=out/"preview-frames"
        frames.mkdir()
        scene.render.filepath=str(frames/"frame-")
        scene.frame_set(1)
        scene.camera=wide
        scene.render.use_file_extension=True
        scene.render.use_overwrite=False
        scene.render.use_placeholder=False
        bpy.ops.render.render(animation=True)
        expected=[frames/f"frame-{f:04d}.png" for f in range(1,240)]
        require(all(p.is_file() and p.stat().st_size>10000 for p in expected),
                "Missing preview frame")
        video=out/"opening-preview-silent.mp4"
        subprocess.run(["ffmpeg","-nostdin","-v","error","-xerror","-n","-framerate","30",
                        "-start_number","1","-i",str(frames/"frame-%04d.png"),
                        "-frames:v","239","-an","-c:v","libx264","-crf","17",
                        "-pix_fmt","yuv420p",str(video)],check=True)
        preview={"file":video.name,"sha256":sha(video),"frames":239,
                 "width":960,"height":540,"fps":30,"engine":"BLENDER_EEVEE"}
    require(sha(source)==SCENE_SHA,"Original workspace changed")
    write(out/"blocking-report.json",{"sourceSha256":SCENE_SHA,"sceneSha256":sha(saved),
          "posesSha256":sha(out/"blocking-poses.json"),"frames":239,"keyPoseCount":len(beats),
          "images":images,"geometrySha256":sha(out/"geometry-review.json"),
          "skeletalGeometryProxyPass":geometry_pass,"motionPreview":preview,
          "embeddedScriptsExecuted":False,"creativeApproval":False,
          "physicalContactQualified":False,"motionQualified":False,"publicationAllowed":False,
          "rightsApproval":False,"credit":CREDIT})
    print("FP-060 SNOW OPENING BLOCKING:",out,flush=True)


if __name__=="__main__":
    main()
