"""Cinematic finishing of the retained facial-corrected Snow opening.

Prepare an editable derivative with original art direction, shot cuts, facial
accents and original procedural Foley. Render native Cycles frames separately,
with interruption-safe per-frame files. Never execute embedded rig scripts.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import random
import struct
import sys
import time
import wave
import zlib

import bpy
from mathutils import Vector

SOURCE_SHA = "2f5b9b457d808d20726002f5a4f07b8bed5feb2427739ba640f5e55089ce9937"
POSES_SHA = "009f991ed896b9757dc8fbe486e5f51920b571e53f787c2d434ac710c31b7b8c"
GEOMETRY_SHA = "3af854458f07b94bb160ddfd332626849758bb5f060ce4d378f4f312002e0dc0"
CREDIT = "Snow Rig (CC) Blender Foundation | studio.blender.org"
FRAMES = 239


def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def write(path, data):
    with path.open("x", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
        f.write("\n")


def png_ok(path):
    """Check dimensions, CRCs and complete PNG termination before reuse."""
    if not path.is_file():
        return False
    try:
        with path.open("rb") as f:
            if f.read(8) != b"\x89PNG\r\n\x1a\n":
                return False
            first = True
            idat = False
            while True:
                head = f.read(8)
                if len(head) != 8:
                    return False
                length, kind = struct.unpack(">I4s", head)
                if length > 64 * 1024 * 1024:
                    return False
                data, crc = f.read(length), f.read(4)
                if len(data) != length or len(crc) != 4:
                    return False
                if zlib.crc32(kind + data) != struct.unpack(">I", crc)[0]:
                    return False
                if first:
                    if kind != b"IHDR" or len(data) != 13:
                        return False
                    if struct.unpack(">II", data[:8]) != (1920,1080):
                        return False
                    first = False
                idat |= kind == b"IDAT"
                if kind == b"IEND":
                    return length == 0 and idat and not f.read(1)
    except OSError:
        return False


def configure(scene):
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.refresh_devices()
    devices = [d for d in prefs.devices if d.type == "METAL"]
    require(devices, "No Metal rendering device")
    for d in prefs.devices:
        d.use = d.type == "METAL"
    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU"
    scene.cycles.samples = 64
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = .022
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.fps = 30
    scene.render.fps_base = 1
    scene.render.use_file_extension = True
    scene.render.film_transparent = False
    scene.frame_start, scene.frame_end = 1, FRAMES
    return [d.name for d in devices]


def foley(path):
    # Original procedural ambience and restrained diegetic accents, not
    # a library recording, music track or newly synthesized narration.
    rate = 48000
    rng = random.Random(6037)
    samples = bytearray()
    low = 0.0
    events = [(63/30, .28, "notification"), (132/30, .055, "touch"),
              (185/30, .055, "touch"), (114/30,.17,"clock")]
    for i in range(FRAMES * 1600):
        t = i/rate
        noise = rng.uniform(-1,1)
        low = .995*low + .005*noise
        v = .023*low
        for start, duration, name in events:
            x = t-start
            if 0 <= x < duration:
                env = min(1,x/.006)*math.exp(-x/(duration*.26))
                if name == "notification":
                    v += .065*env*(.7*math.sin(2*math.pi*740*x)+.3*math.sin(2*math.pi*1110*x))
                elif name == "touch":
                    v += .028*env*(.4*noise+.6*math.sin(2*math.pi*280*x))
                else:
                    v += .021*env*math.sin(2*math.pi*420*x)
        v *= min(1,i/2400,(FRAMES*1600-1-i)/2400)
        samples.extend(struct.pack("<h",round(max(-1,min(1,v))*32767)))
    with wave.open(str(path),"wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(samples)


def prepare(out):
    source = Path(bpy.data.filepath).resolve(strict=True)
    require(sha(source) == SOURCE_SHA, "Unexpected facial-corrected scene")
    require(sha(source.parent/"blocking-poses.json")==POSES_SHA and
            sha(source.parent/"geometry-review.json")==GEOMETRY_SHA,
            "Retained animation evidence changed")
    require(not any(out.iterdir()), "Prepare requires empty directory")
    scene = bpy.context.scene
    rig = bpy.data.objects["RIG-Snow"]
    require(len(rig.data.bones)==1494,"Unexpected rig")
    stage = bpy.data.collections["FP | The unfinished report"]
    origin = Vector((0,-.050462,-.001754))
    scale = 1.0009121220066863
    def point(x,y,z):
        return origin+scale*Vector((x,-y,z))

    def mat(name,color,rough=.7,emission=None):
        m=bpy.data.materials.new("FP | finish | "+name)
        m.use_nodes=True
        p=m.node_tree.nodes.get("Principled BSDF")
        p.inputs["Base Color"].default_value=(*color,1)
        p.inputs["Roughness"].default_value=rough
        if emission is not None:
            p.inputs["Emission Color"].default_value=(*color,1)
            p.inputs["Emission Strength"].default_value=emission
        return m

    def mesh(name,verts,faces,material,location=None):
        data=bpy.data.meshes.new("FP | finish | "+name)
        data.from_pydata(verts,[],faces)
        data.update()
        obj=bpy.data.objects.new(data.name,data)
        stage.objects.link(obj)
        if location is not None:
            obj.location=location
        data.materials.append(material)
        return obj

    def box(name,xyz,dims,material,bevel=.004):
        hx,hy,hz=(d*scale/2 for d in dims)
        verts=[(-hx,-hy,-hz),(hx,-hy,-hz),(hx,hy,-hz),(-hx,hy,-hz),
               (-hx,-hy,hz),(hx,-hy,hz),(hx,hy,hz),(-hx,hy,hz)]
        obj=mesh(name,verts,[(3,2,1,0),(4,5,6,7),(0,1,5,4),
                            (1,2,6,5),(2,3,7,6),(3,0,4,7)],material,point(*xyz))
        if bevel:
            mod=obj.modifiers.new("Soft edges","BEVEL")
            mod.width=bevel*scale
            mod.segments=3
            obj.modifiers.new("Weighted normals","WEIGHTED_NORMAL")
        return obj

    # Extend the simple existing set with deliberately quiet exterior layers.
    sky=bpy.data.materials["FP | dusk gradient"]
    ramp=next(n for n in sky.node_tree.nodes if n.type=="VALTORGB")
    ramp.color_ramp.elements[0].color=(.42,.23,.12,1)
    ramp.color_ramp.elements[1].color=(.035,.10,.24,1)
    next(n for n in sky.node_tree.nodes if n.type=="EMISSION").inputs["Strength"].default_value=.85
    distant=mat("distant skyline",(.075,.12,.17),emission=.8)
    nearer=mat("near skyline",(.037,.067,.095),emission=.6)
    for i,(x,w,h) in enumerate([(-2.2,.32,.54),(-1.85,.29,.42),(-1.53,.39,.69),
                               (-1.14,.30,.48),(-.83,.40,.65),(-.43,.30,.39)]):
        box("distant building "+str(i),(x,-2.61,.91+h/2),(w,.09,h),distant,0)
    for i,(x,w,h) in enumerate([(-2.15,.22,.33),(-1.72,.38,.28),(-1.23,.26,.38),(-.72,.32,.27)]):
        box("near roof "+str(i),(x,-2.30,.98+h/2),(w,.11,h),nearer,0)
    curtain=mat("linen curtain",(.29,.32,.29),.9)
    verts=[]
    for j in range(25):
        for k in range(18):
            u,v=j/24,k/17
            verts.append(point(-2.16+.30*u,-1.49+.035*math.cos(u*math.pi*8),
                               .98+1.53*v+.018*math.sin(u*math.pi*4)*(1-v)))
    faces=[(j*18+k,(j+1)*18+k,(j+1)*18+k+1,j*18+k+1)
           for j in range(24) for k in range(17)]
    cloth=mesh("folded linen curtain",verts,faces,curtain)
    for poly in cloth.data.polygons:
        poly.use_smooth=True
    cloth.modifiers.new("Cloth thickness","SOLIDIFY").thickness=.002
    # Small foreground and background details, away from contact geometry.
    navy=mat("ink blue notebook",(.045,.085,.12),.76)
    pages=mat("notebook edges",(.55,.48,.35),.86)
    box("closed notebook",(.57,.74,.812),(.19,.25,.026),pages)
    box("notebook cover",(.57,.74,.828),(.205,.265,.008),navy)
    box("notebook spine",(.465,.74,.815),(.015,.265,.032),navy)
    for i,(x,z) in enumerate(((.86,1.775),(1.05,1.805),(1.22,1.835))):
        box("shelf horizontal volume "+str(i),(x,-1.28,z),(.32,.23,.030),navy if i%2 else pages)
    # A real report title, restrained and legible in the close-up.
    page=bpy.data.objects["FP | report page"]
    center=page.matrix_world.translation.copy()
    top=max((page.matrix_world@Vector(v)).z for v in page.bound_box)
    textmat=mat("report typography",(.035,.045,.045),.9)
    # Existing heading and rule marks are intentionally replaced only visually.
    for obj in stage.objects:
        if obj.name.startswith(("FP | report heading","FP | report rule")):
            obj.hide_render=True
    for label,offset,size in (("PROJECT REPORT",(-.089,-.112),.012),
                              ("Draft  /  Outline",(-.089,-.092),.008),
                              ("1. Objective",(-.089,-.050),.009),
                              ("2. Findings",(-.089,-.019),.009),
                              ("3. Next steps",(-.089,.012),.009)):
        data=bpy.data.curves.new("FP | finish | "+label,"FONT")
        data.body=label
        data.size=size
        obj=bpy.data.objects.new(data.name,data)
        stage.objects.link(obj)
        # Orient the report toward the seated reader, not the camera.
        obj.location=center+Vector((-offset[0],-offset[1],top-center.z+.0005))
        obj.rotation_euler.z=math.pi
        data.materials.append(textmat)

    # A wall clock, shown briefly to visually express "ten minutes later".
    clock_center=point(.13,-1.54,2.32)
    rim=mat("clock bronze",(.055,.075,.075),.32)
    dial=mat("clock face",(.70,.65,.53),.78)
    tick=mat("clock hands",(.03,.065,.067),.48)
    accent=mat("clock accent",(.45,.16,.075),.55)
    def disc(name,radius,depth,material):
        verts=[(0,-depth,0)]+[(radius*math.sin(2*math.pi*i/64),-depth,
                              radius*math.cos(2*math.pi*i/64)) for i in range(64)]
        return mesh(name,verts,[(0,i+1,(i+1)%64+1) for i in range(64)],material,clock_center)
    disc("clock outer rim",.145,0,rim)
    disc("clock face",.132,.003,dial)
    for i in range(12):
        a=2*math.pi*i/12
        x,z=.115*math.sin(a),.115*math.cos(a)
        o=box("clock tick "+str(i),(.13+x/scale,-1.54+.007,2.32+z/scale),
              (.007,.004,.021 if i%3==0 else .012),tick,.001)
        o.rotation_euler.y=a
    def hand(name,length,width,depth,material):
        return mesh(name,[(-width/2,-depth,-.014),(width/2,-depth,-.014),
                          (width/2,-depth,length),(-width/2,-depth,length)],
                    [(0,1,2,3)],material,clock_center)
    minute=hand("minute hand",.101,.006,.014,tick)
    hour=hand("hour hand",.066,.009,.012,tick)
    disc("clock pin",.009,.017,accent)
    # 3:20 -> 3:30, not a literal continuous real-time clock.
    for o,first,last in ((minute,120,180),(hour,100,105)):
        for f,value in ((1,first),(115,first),(130,last),(FRAMES,last)):
            o.rotation_euler.y=math.radians(value)
            o.keyframe_insert("rotation_euler",frame=f)

    # New motivated lighting. Keep native Snow materials and all hand/prop transforms.
    for name,power,color in (
        ("warm window key",175,(1,.79,.60)),
        ("cool bounce",42,(.58,.75,1)),
        ("window edge",315,(.55,.72,1)),
        ("shelf pool",32,(1,.66,.37)),
        ("desk lamp practical",18,(1,.61,.32)),
    ):
        light=bpy.data.lights["FP | "+name]
        light.energy=power
        light.color=color
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value=.14
    scene.view_settings.view_transform="AgX"
    scene.view_settings.exposure=-.25
    # Reduce distracting reflection on dormant phone without changing its
    # authored screen feed or keyframe timing.
    screen=bpy.data.objects["FP | phone display"].data.materials[0]
    screen.node_tree.nodes.get("Principled BSDF").inputs["Roughness"].default_value=.31

    # Layer small, deliberate facial accents over existing authored curves.
    # Sample the original values before inserting any new keys. No limb,
    # head, eye-target, finger, phone or torso channels are edited.
    facial={
        "MSTR-Eyebrow.L":{1:0,24:-.001,60:-.001,65:.001,72:.005,83:.003,114:.001,151:0,239:0},
        "MSTR-Eyebrow.R":{1:0,24:-.001,60:-.001,65:0,72:.003,83:.002,114:0,151:0,239:0},
        "ACT-Lips_Corner.L":{1:0,60:-.001,83:0,114:.001,151:.002,191:.003,239:.002},
        "ACT-Lips_Corner.R":{1:0,60:-.001,83:0,114:0,151:.001,191:.0015,239:.001},
    }
    for side in ("L","R"):
        facial["MSTR-Eyelid_Upper."+side]={91:0,96:0,99:-.018,103:0,114:0}
        facial["MSTR-Eyelid_Lower."+side]={91:0,96:0,99:.004,103:0,114:0}
    samples={}
    for name,keys in facial.items():
        bone=rig.pose.bones[name]
        for f,delta in keys.items():
            scene.frame_set(f)
            samples[name,f]=bone.location.copy()+Vector((0,delta,0))
    for name,keys in facial.items():
        for f in keys:
            bone=rig.pose.bones[name]
            bone.location=samples[name,f]
            bone.keyframe_insert("location",frame=f,group=name)

    # Cut on the narration transition rather than treating the scene as a
    # presentation slide. Existing insert composition has been visually reviewed.
    wide=bpy.data.objects["FP | 01 | seated at report"]
    insert=bpy.data.objects["FP | 03 | phone and unfinished report"]
    def camera(name,location,aim,lens,fstop,focus):
        data=bpy.data.cameras.new("FP | finish | "+name)
        obj=bpy.data.objects.new(data.name,data)
        stage.objects.link(obj)
        obj.location=location
        obj.rotation_euler=(aim-location).to_track_quat("-Z","Y").to_euler()
        data.lens=lens
        data.sensor_width=36
        data.dof.use_dof=True
        data.dof.focus_distance=(focus-location).length
        data.dof.aperture_fstop=fstop
        data.dof.aperture_blades=8
        return obj
    scene.frame_set(91)
    head=bpy.data.objects["GEO-snow-head"].evaluated_get(bpy.context.evaluated_depsgraph_get())
    center=sum((head.matrix_world@Vector(v) for v in head.bound_box),Vector())/8
    eyes=bpy.data.objects["GEO-snow-eyes"].evaluated_get(bpy.context.evaluated_depsgraph_get())
    focus=sum((eyes.matrix_world@Vector(v) for v in eyes.bound_box),Vector())/8
    reaction=camera("reaction",center+Vector((.41,-1.77,.07)),center+Vector((0,0,.015)),
                    55,4.0,focus)
    for f,dist in ((65,1.0),(114,.94)):
        reaction.location=center+Vector((.41,-1.77,.07))*dist
        reaction.rotation_euler=(center+Vector((0,0,.015))-reaction.location).to_track_quat("-Z","Y").to_euler()
        reaction.data.dof.focus_distance=(focus-reaction.location).length
        reaction.keyframe_insert("location",frame=f)
        reaction.keyframe_insert("rotation_euler",frame=f)
        reaction.data.dof.keyframe_insert("focus_distance",frame=f)
    clockcam=camera("elapsed time",point(.13,-.65,2.32),clock_center,78,5.6,clock_center)
    endcam=camera("unfinished report",point(.83,2.15,1.48),point(-.04,.26,1.02),45,4.5,point(0,.15,1.2))
    scene.timeline_markers.clear()
    shots=[(1,wide,"report"),(65,reaction,"notification reaction"),
           (115,clockcam,"ten minutes later"),(133,insert,"two swipes"),(217,endcam,"report remains")]
    for start,cam,label in shots:
        marker=scene.timeline_markers.new(label,frame=start)
        marker.camera=cam

    devices=configure(scene)
    scene.frame_set(1)
    scene.camera=wide
    scene.render.filepath=str(out/"frames"/"frame-")
    bpy.ops.file.make_paths_absolute()
    saved=out/"opening-cinematic.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(saved),relative_remap=False)
    foley(out/"original-foley.wav")
    require(sha(source)==SOURCE_SHA,"Source animation changed")
    write(out/"production-plan.json",{
        "sourceSha256":SOURCE_SHA,"sourceGeometrySha256":GEOMETRY_SHA,
        "sceneSha256":sha(saved),"foleySha256":sha(out/"original-foley.wav"),
        "frames":FRAMES,"fps":30,"resolution":[1920,1080],"devices":devices,
        "shots":[{"startFrame":f,"endFrame":shots[i+1][0]-1 if i+1<len(shots) else FRAMES,
                  "camera":cam.name,"purpose":label} for i,(f,cam,label) in enumerate(shots)],
        "embeddedScriptsExecuted":False,"newSpeechRequests":0,"newModelRequests":0,
        "creativeApproval":False,"publicationAllowed":False,"rightsApproval":False,"credit":CREDIT,
    })
    # Representative Cycles images with the actual final camera markers.
    for f in (24,91,124,151,226):
        scene.frame_set(f)
        path=out/f"shot-{f:03d}.png"
        scene.render.filepath=str(path)
        bpy.ops.render.render(write_still=True)
        require(png_ok(path),"Invalid shot sample")
    print("FP-060 CINEMATIC PREPARATION:",out,flush=True)


def render(out):
    source=Path(bpy.data.filepath).resolve(strict=True)
    plan=json.loads((out/"production-plan.json").read_text())
    require(source==out/"opening-cinematic.blend" and sha(source)==plan["sceneSha256"],
            "Unexpected prepared cinematic scene")
    require(plan["sourceSha256"]==SOURCE_SHA and plan["frames"]==FRAMES,
            "Unexpected production plan")
    scene=bpy.context.scene
    devices=configure(scene)
    frames=out/"frames"
    frames.mkdir(exist_ok=True)
    start=time.monotonic()
    for f in range(1,FRAMES+1):
        path=frames/f"frame-{f:04d}.png"
        if png_ok(path):
            print(f"Retained frame {f}/{FRAMES}",flush=True)
            continue
        require(not path.exists(),"Invalid retained frame: "+str(path))
        scene.frame_set(f)
        tmp=frames/f".working-{f:04d}.png"
        scene.render.filepath=str(tmp)
        bpy.ops.render.render(write_still=True)
        require(png_ok(tmp),"Invalid rendered PNG")
        tmp.rename(path)
        print(f"Cycles frame {f}/{FRAMES}",flush=True)
    require(sha(source)==plan["sceneSha256"],"Prepared scene changed")
    receipt=out/"render-report.json"
    if not receipt.exists():
        write(receipt,{"sceneSha256":plan["sceneSha256"],"frames":FRAMES,"fps":30,
                       "devices":devices,"renderInvocationSeconds":round(time.monotonic()-start,3),
                       "frameHashes":[sha(frames/f"frame-{f:04d}.png") for f in range(1,FRAMES+1)],
                       "creativeApproval":False,"publicationAllowed":False})
    print("FP-060 CINEMATIC FRAMES COMPLETE:",out,flush=True)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--render",action="store_true")
    args=parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    out=args.out.resolve(strict=True)
    if args.render:
        render(out)
    else:
        prepare(out)


if __name__=="__main__":
    main()
