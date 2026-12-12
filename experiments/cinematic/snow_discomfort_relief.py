"""Author scenes 2–3 of the retained 70-second cinematic psychology film.

Global zero-based cue boundaries are verified from original measured timing.
Blender frames 240–731 are the next 492 frames. Existing opening frames remain
untouched. New facial performance, isolated red-thread metaphor and rack focus.
Preview stills first; native Cycles render is explicitly requested separately.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import sys
import time

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0,str(Path(__file__).resolve().parent))
from snow_cinematic_finish import configure, png_ok, require, sha, write, CREDIT

SOURCE_SHA="1042b5130683e06440e9f114f2e629a882b0b3eae1b4ca21857436eb56067072"
TIMING_SHA="1b1ca0a69a81b235984d9a6bebde9b916dc38423a6c48a62f1e43acc33eb116f"
FIRST,LAST=240,731
BOUNDARIES=[239,386,522,621,731]


def prepare(out,timing):
    source=Path(bpy.data.filepath).resolve(strict=True)
    require(sha(source)==SOURCE_SHA,"Unexpected opening scene")
    require(sha(timing)==TIMING_SHA,"Unexpected retained timing")
    cues=json.loads(timing.read_text())
    require(len(cues)==16 and [cues[2]["startFrame"]]+[c["endFrame"] for c in cues[2:6]]==BOUNDARIES,
            "Unexpected scene 2–3 boundaries")
    require(not any(out.iterdir()),"Output must be empty")
    scene=bpy.context.scene
    rig=bpy.data.objects["RIG-Snow"]
    bones=rig.pose.bones
    require(len(bones)==1494,"Unexpected rig")
    stage=bpy.data.collections["FP | The unfinished report"]
    # Reuse known reachable wrist and finger poses. Sample before writing
    # any new keyframes, preserving source actions and original opening.
    names=["TORSO-Spine","FK-OS-Chest","FK-Neck","FK-Head","TGT-Eyes"]
    for s in ("L","R"):
        names.extend(f"{n}.{s}" for n in ("IK-Wrist","IK-Foot","POLE-UpperArm","POLE-Thigh",
            "MSTR-Eyebrow","MSTR-Eyelid_Upper","MSTR-Eyelid_Lower","ACT-Lips_Corner"))
        names.extend(f"FK-Finger_{d}{j}.{s}" for d in ("Index","Middle","Ring","Pinky")
                     for j in range(1,4))
    require(all(bones.get(n) for n in names),"Missing retained controls")
    samples={}
    for f in (24,91,239):
        scene.frame_set(f)
        samples[f]={n:bones[n].matrix_basis.copy() for n in names}

    # Asymmetric emotional accents, anticipation and release. Keep all
    # wrist, torso, feet and finger trajectories within retained poses.
    # No claim of independent optical fixation or skin-level contact.
    beats=[
        # global frame, source pose, brow elevation, lip elevation, head roll, blink
        (240,239,0,0,0,0),(255,239,-.002,-.002,0,0),
        (276,24,-.005,-.004,-.045,0),(288,24,-.006,-.005,-.045,1),
        (293,24,-.006,-.005,-.045,0),(320,24,-.007,-.005,.025,0),
        (350,24,-.008,-.006,.065,0),(386,24,-.007,-.005,.045,0),
        (387,24,-.007,-.005,.045,0),(522,24,-.007,-.005,.045,0),
        (523,24,-.006,-.004,.045,0),(543,91,-.002,0,.015,0),
        (563,91,.001,.005,-.04,0),(578,91,.001,.006,-.045,1),
        (583,91,.002,.006,-.045,0),(604,91,.001,.007,-.055,0),
        (621,91,.001,.005,-.045,0),(622,91,.001,.005,-.045,0),
        (663,91,0,.003,-.015,0),(695,91,-.002,.001,0,0),
        (731,91,-.003,0,.015,0),
    ]
    for f,base,brow,lip,tilt,blink in beats:
        scene.frame_set(f)
        for n in names:
            bones[n].matrix_basis=samples[base][n].copy()
        bpy.context.view_layer.update()
        # Explicit world-space pitch and roll, independent of Euler order.
        # Let the head lift during relief; the torso and reach stay unchanged.
        head_control=bones["FK-Head"]
        m=rig.matrix_world@head_control.matrix
        p=m.translation.copy()
        pitch=math.radians(4 if 255<=f<=522 else -5 if 563<=f<=621 else 0)
        m=Matrix.Rotation(pitch,4,Vector((1,0,0))) @ Matrix.Rotation(tilt,4,Vector((0,-1,0))) @ m
        m.translation=p
        head_control.matrix=rig.matrix_world.inverted()@m
        bpy.context.view_layer.update()
        # Retain the successful head-relative gaze cone after head movement.
        cen=rig.matrix_world@bones["CEN-Eyes"].head
        neutral=(rig.matrix_world@bones["CEN-Eyes"].tail-cen).normalized()
        eye=bones["TGT-Eyes"]
        m=rig.matrix_world@eye.matrix
        desired=(m.translation-cen).normalized()
        angle=neutral.angle(desired)
        direction=neutral.slerp(desired,min(1.0,math.radians(9)/max(angle,1e-8)))
        m.translation=cen+direction*.940329
        eye.matrix=rig.matrix_world.inverted()@m
        bpy.context.view_layer.update()
        for s,mult in (("L",1),("R",.65)):
            bones["MSTR-Eyebrow."+s].location.y+=brow*mult
            bones["ACT-Lips_Corner."+s].location.y+=lip*mult
            bones["MSTR-Eyelid_Upper."+s].location.y-=.019*blink+(.0015 if 255<=f<=522 else 0)
            bones["MSTR-Eyelid_Lower."+s].location.y+=.004*blink
        for n in names:
            b=bones[n]
            b.keyframe_insert("location",frame=f,group=n)
            rotation="rotation_quaternion" if b.rotation_mode=="QUATERNION" else (
                "rotation_axis_angle" if b.rotation_mode=="AXIS_ANGLE" else "rotation_euler")
            b.keyframe_insert(rotation,frame=f,group=n)
            b.keyframe_insert("scale",frame=f,group=n)

    def center(name,frame):
        scene.frame_set(frame)
        obj=bpy.data.objects[name].evaluated_get(bpy.context.evaluated_depsgraph_get())
        return sum((obj.matrix_world@Vector(v) for v in obj.bound_box),Vector())/8

    def camera(name,location,aim,lens,fstop,focus):
        d=bpy.data.cameras.new("FP | chapter | "+name)
        o=bpy.data.objects.new(d.name,d)
        stage.objects.link(o)
        o.location=location
        o.rotation_euler=(aim-location).to_track_quat("-Z","Y").to_euler()
        d.lens=lens
        d.sensor_width=36
        d.dof.use_dof=True
        d.dof.focus_distance=(focus-location).length
        d.dof.aperture_fstop=fstop
        d.dof.aperture_blades=8
        return o

    def move(cam,f,location,aim,focus):
        cam.location=location
        cam.rotation_euler=(aim-location).to_track_quat("-Z","Y").to_euler()
        cam.data.dof.focus_distance=(focus-location).length
        cam.keyframe_insert("location",frame=f)
        cam.keyframe_insert("rotation_euler",frame=f)
        cam.data.dof.keyframe_insert("focus_distance",frame=f)

    head=center("GEO-snow-head",320)
    eyes=center("GEO-snow-eyes",320)
    aim=head+Vector((0,0,.045))
    # Stay near the previously reviewed unobstructed reaction angle.
    # An elevated near-frontal position keeps the lamp out of the face.
    pressure=camera("hesitation",head+Vector((.18,-1.95,.22)),aim,53,3.8,eyes)
    move(pressure,240,head+Vector((.18,-1.95,.22)),aim,eyes)
    move(pressure,386,head+Vector((.31,-1.76,.18)),aim,eyes)
    head2=center("GEO-snow-head",583)
    eyes2=center("GEO-snow-eyes",583)
    relief=camera("momentary relief",head2+Vector((.85,-1.80,.08)),head2+Vector((0,0,.05)),55,3.6,eyes2)
    move(relief,523,head2+Vector((.85,-1.80,.08)),head2+Vector((0,0,.05)),eyes2)
    move(relief,621,head2+Vector((.76,-1.68,.08)),head2+Vector((0,0,.05)),eyes2)
    scene.frame_set(622)
    phone=bpy.data.objects["FP | phone display"].matrix_world.translation.copy()
    page=bpy.data.objects["FP | report page"].matrix_world.translation.copy()
    # Longitudinal low desk angle with a deliberate focus transition.
    location=phone+Vector((.67,-.85,.28))
    still_waiting=camera("the task remains",location,(phone+page)*.5,50,2.0,phone)
    move(still_waiting,622,location,(phone+page)*.5,phone)
    move(still_waiting,663,location,(phone+page)*.5,phone)
    move(still_waiting,710,location+Vector((-.06,0,.025)),(phone+page)*.5,page)
    move(still_waiting,731,location+Vector((-.06,0,.025)),(phone+page)*.5,page)

    # Real material lighting, separate emotional beats. Preserve authored
    # phone feed: screen is already lit in retained opening end state.
    light=bpy.data.lights["FP | warm window key"]
    bounce=bpy.data.lights["FP | cool bounce"]
    for f,key,fill in ((240,175,42),(320,92,25),(386,78,22),
                       (522,78,22),(523,78,22),(583,200,48),
                       (621,200,48),(731,150,35)):
        light.energy=key
        light.keyframe_insert("energy",frame=f)
        bounce.energy=fill
        bounce.keyframe_insert("energy",frame=f)

    # Isolated metaphor: a red cord winds into a tightening spiral.
    # Avoid the previous self-crossing straight-to-trefoil morph. Use
    # multiple analytical centerlines with monotonically changing radius;
    # this remains an artistic coil, not a simulated or literal knot.
    offset=Vector((20,0,0))
    def mat(name,color,roughness):
        m=bpy.data.materials.new("FP | chapter | "+name)
        m.use_nodes=True
        p=m.node_tree.nodes.get("Principled BSDF")
        p.inputs["Base Color"].default_value=(*color,1)
        p.inputs["Roughness"].default_value=roughness
        return m
    cord=mat("rust textile cord",(.40,.027,.014),.78)
    nodes,links=cord.node_tree.nodes,cord.node_tree.links
    bsdf=nodes.get("Principled BSDF")
    bsdf.inputs["Sheen Weight"].default_value=.28
    noise=nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value=430
    noise.inputs["Detail"].default_value=2
    coord=nodes.new("ShaderNodeTexCoord")
    bump=nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value=.24
    bump.inputs["Distance"].default_value=.0015
    links.new(coord.outputs["Object"],noise.inputs["Vector"])
    links.new(noise.outputs["Fac"],bump.inputs["Height"])
    links.new(bump.outputs["Normal"],bsdf.inputs["Normal"])
    ground=mat("charcoal blue stage",(.023,.055,.075),.8)
    def mesh(name,verts,faces,m):
        data=bpy.data.meshes.new("FP | chapter | "+name)
        data.from_pydata(verts,[],faces)
        data.update()
        obj=bpy.data.objects.new(data.name,data)
        stage.objects.link(obj)
        data.materials.append(m)
        return obj
    mesh("metaphor ground",[offset+Vector(v) for v in ((-5,-5,0),(5,-5,0),(5,5,0),(-5,5,0))],
         [(0,1,2,3)],ground)
    count=241
    sides=16
    def centerline(amount):
        points=[]
        # The loose strand grows progressively into a compressed, open
        # spiral. Radius stays strictly monotonic at each authored state.
        turns=.035+1.67*amount
        for i in range(count):
            u=i/(count-1)
            radius=1.14-.92*u
            angle=2*math.pi*turns*u-.75*amount
            points.append(Vector((radius*math.cos(angle),radius*math.sin(angle),
                                  .052+.018*math.sin(math.pi*u))))
        center=Vector(((min(p.x for p in points)+max(p.x for p in points))*.5,
                       (min(p.y for p in points)+max(p.y for p in points))*.5,0))
        return [p-center for p in points]

    def tube(points):
        verts=[]
        for i,p in enumerate(points):
            tangent=(points[min(i+1,count-1)]-points[max(i-1,0)]).normalized()
            a=tangent.cross(Vector((0,0,1))).normalized()
            b=tangent.cross(a).normalized()
            for j in range(sides):
                t=2*math.pi*j/sides
                verts.append(offset+p+.016*(a*math.cos(t)+b*math.sin(t)))
        return verts
    faces=[(i*sides+j,i*sides+(j+1)%sides,(i+1)*sides+(j+1)%sides,(i+1)*sides+j)
           for i in range(count-1) for j in range(sides)]
    faces.extend([tuple(reversed(range(sides))),tuple((count-1)*sides+j for j in range(sides))])
    steps=16
    states=[centerline(i/steps) for i in range(steps+1)]
    rope=mesh("avoidance thread",tube(states[0]),faces,cord)
    for p in rope.data.polygons:
        p.use_smooth=True
    rope.shape_key_add(name="Basis")
    keys=[]
    for i in range(1,steps+1):
        key=rope.shape_key_add(name=f"Coil {i:02d}")
        for item,position in zip(key.data,tube(states[i])):
            item.co=position
        keys.append(key)
    # Adjacent shape states only, with matching interpolation intervals.
    # Hold the last state as the camera finishes its move.
    schedule=[(387,0),(406,0)]+[(406+5*i,i) for i in range(1,steps+1)]+[(522,steps)]
    for f,state in schedule:
        for i,key in enumerate(keys,1):
            key.value=float(i==state)
            key.keyframe_insert("value",frame=f)
    def area(name,pos,target,power,color,size):
        d=bpy.data.lights.new("FP | chapter | "+name,"AREA")
        d.energy=power
        d.color=color
        d.shape="DISK"
        d.size=size
        o=bpy.data.objects.new(d.name,d)
        stage.objects.link(o)
        o.location=offset+Vector(pos)
        o.rotation_euler=(offset+Vector(target)-o.location).to_track_quat("-Z","Y").to_euler()
    area("cord key",(-1.3,-1.3,2.3),(0,0,.25),270,(1,.66,.42),1.2)
    area("cord rim",(1.2,.9,1.6),(0,0,.25),170,(.40,.68,1),.85)
    aim=offset+Vector((0,0,.07))
    metaphor=camera("tightening thread",offset+Vector((.15,-2.05,2.75)),aim,52,5.6,aim)
    move(metaphor,387,offset+Vector((.15,-2.05,2.75)),aim,aim)
    move(metaphor,522,offset+Vector((.40,-1.85,2.65)),aim,aim)

    # The opening marker roster is preserved; add only new chapter markers.
    shots=[(240,pressure,"hesitation"),(387,metaphor,"task discomfort"),
           (523,relief,"temporary relief"),(622,still_waiting,"unfinished task")]
    for f,cam,label in shots:
        marker=scene.timeline_markers.new(label,frame=f)
        marker.camera=cam
    devices=configure(scene)
    scene.frame_start,scene.frame_end=FIRST,LAST
    scene.frame_set(FIRST)
    scene.camera=pressure
    scene.render.filepath=str(out/"frames"/"frame-")
    bpy.ops.file.make_paths_absolute()
    saved=out/"discomfort-relief.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(saved),relative_remap=False)
    require(sha(source)==SOURCE_SHA,"Opening source modified")
    write(out/"chapter-plan.json",{"sourceSha256":SOURCE_SHA,"timingSha256":TIMING_SHA,
          "sceneSha256":sha(saved),"firstFrame":FIRST,"lastFrame":LAST,"frames":LAST-FIRST+1,
          "fps":30,"resolution":[1920,1080],"devices":devices,"cues":cues[2:6],
          "shots":[{"startFrame":f,"endFrame":shots[i+1][0]-1 if i+1<len(shots) else LAST,
                     "camera":cam.name,"purpose":label} for i,(f,cam,label) in enumerate(shots)],
          "embeddedScriptsExecuted":False,"creativeApproval":False,"publicationAllowed":False,
          "physicalContactQualified":False,"metaphor":"open spiral; no simulated knot","credit":CREDIT})
    for f in (276,350,399,460,510,583,640,722):
        scene.frame_set(f)
        path=out/f"shot-{f:03d}.png"
        scene.render.filepath=str(path)
        bpy.ops.render.render(write_still=True)
        require(png_ok(path),"Invalid sample "+str(f))
    print("FP-060 DISCOMFORT AND RELIEF PREPARED:",out,flush=True)


def render(out):
    source=Path(bpy.data.filepath).resolve(strict=True)
    plan=json.loads((out/"chapter-plan.json").read_text())
    require(source==out/"discomfort-relief.blend" and sha(source)==plan["sceneSha256"],
            "Unexpected prepared chapter")
    require(plan["sourceSha256"]==SOURCE_SHA and plan["timingSha256"]==TIMING_SHA and
            plan["firstFrame"]==FIRST and plan["lastFrame"]==LAST,"Chapter plan changed")
    scene=bpy.context.scene
    devices=configure(scene)
    scene.frame_start,scene.frame_end=FIRST,LAST
    frames=out/"frames"
    frames.mkdir(exist_ok=True)
    start=time.monotonic()
    for f in range(FIRST,LAST+1):
        p=frames/f"frame-{f:04d}.png"
        if png_ok(p):
            continue
        require(not p.exists(),"Invalid retained frame")
        tmp=frames/f".working-{f:04d}.png"
        scene.frame_set(f)
        scene.render.filepath=str(tmp)
        bpy.ops.render.render(write_still=True)
        require(png_ok(tmp),"Invalid rendered frame")
        tmp.rename(p)
        print(f"Chapter frame {f}/{LAST}",flush=True)
    require(sha(source)==plan["sceneSha256"],"Chapter source changed")
    receipt=out/"chapter-render-report.json"
    if not receipt.exists():
        write(receipt,{"sceneSha256":plan["sceneSha256"],"firstFrame":FIRST,"lastFrame":LAST,
                       "frames":LAST-FIRST+1,"fps":30,"devices":devices,
                       "frameHashes":[sha(frames/f"frame-{f:04d}.png") for f in range(FIRST,LAST+1)],
                       "renderInvocationSeconds":round(time.monotonic()-start,3),
                       "creativeApproval":False,"publicationAllowed":False})


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--timing",type=Path)
    parser.add_argument("--render",action="store_true")
    args=parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    out=args.out.resolve(strict=True)
    if args.render:
        render(out)
    else:
        require(args.timing is not None,"Retained timing required")
        prepare(out,args.timing.resolve(strict=True))


if __name__=="__main__":
    main()
