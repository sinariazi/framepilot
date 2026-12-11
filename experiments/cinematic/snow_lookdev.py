"""Private cinematic look development in Blender, using the original Snow rig.

Run with --disable-autoexec. Builds a new editable scene, inventories controls,
and renders one actual Cycles/Metal look-development frame. No rig scripts run,
no pose/animation qualification, no network, no modification of source assets.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import sys
import time

import bpy
from mathutils import Vector

SOURCE_SHA = "80fd0a81bca90f0efdcdcb98422df0e198ae57f4a1c239e13fb795922779b1fc"
CREDIT = "Snow Rig (CC) Blender Foundation | studio.blender.org"


def require(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def write(path, data):
    with path.open("x", encoding="utf-8") as stream:
        json.dump(data, stream, indent=2, ensure_ascii=False)
        stream.write("\n")


def vec(v):
    return [round(float(x), 6) for x in v]


def bbox(obj):
    evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    corners = [evaluated.matrix_world @ Vector(c) for c in evaluated.bound_box]
    lo = Vector(tuple(min(c[i] for c in corners) for i in range(3)))
    hi = Vector(tuple(max(c[i] for c in corners) for i in range(3)))
    return lo, hi


def material(name, color, roughness=.5, metallic=0):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Roughness"].default_value = roughness
    p.inputs["Metallic"].default_value = metallic
    return m


def wood_material():
    m = material("FP | walnut, subtle longitudinal grain", (.25, .115, .052), .43)
    n, links = m.node_tree.nodes, m.node_tree.links
    p = n.get("Principled BSDF")
    coords = n.new("ShaderNodeTexCoord")
    mapping = n.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1.3, 32, 8)
    noise = n.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 5
    noise.inputs["Detail"].default_value = 2.5
    ramp = n.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = .19
    ramp.color_ramp.elements[0].color = (.11, .047, .021, 1)
    ramp.color_ramp.elements[1].position = .8
    ramp.color_ramp.elements[1].color = (.36, .18, .078, 1)
    bump = n.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = .12
    bump.inputs["Distance"].default_value = .015
    links.new(coords.outputs["Generated"], mapping.inputs["Vector"])
    links.new(mapping.outputs["Vector"], noise.inputs["Vector"])
    links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], p.inputs["Base Color"])
    links.new(noise.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], p.inputs["Normal"])
    return m


def inventory(source, out, rig):
    textures = []
    for image in bpy.data.images:
        if image.source not in {"FILE", "TILED"}:
            continue
        path = bpy.path.abspath(image.filepath, library=image.library)
        candidates = [path]
        if image.source == "TILED":
            require("<UDIM>" in path, "Unexpected tiled image path: " + path)
            candidates = [path.replace("<UDIM>", str(tile.number)) for tile in image.tiles]
        for name in candidates:
            p = Path(name).resolve(strict=True)
            require(p.is_relative_to(source.parent) and p.is_file(),
                    "Texture outside reviewed asset directory: " + str(p))
            textures.append({"image": image.name, "file": str(p.relative_to(source.parent)),
                             "sha256": sha(p)})
    require(len(textures) == 33, "Unexpected Snow texture roster: " + str(len(textures)))
    # Export embedded source as inert text for review; do not import/exec it.
    scripts = []
    for name in ("cloudrig.py", "ReadMe.txt", "snow_post_generation.py"):
        block = bpy.data.texts.get(name)
        require(block is not None, "Missing embedded block: " + name)
        p = out / (name + ".review.txt")
        p.write_text(block.as_string(), encoding="utf-8")
        scripts.append({"name": name, "lines": len(block.lines), "sha256": sha(p)})
    controls = []
    for b in rig.pose.bones:
        controls.append({
            "name": b.name, "deform": b.bone.use_deform,
            "parent": b.parent.name if b.parent else None,
            "headWorld": vec(rig.matrix_world @ b.head),
            "tailWorld": vec(rig.matrix_world @ b.tail),
            "rotationMode": b.rotation_mode,
            "locationLocks": list(b.lock_location),
            "rotationLocks": list(b.lock_rotation),
            "collections": [c.name for c in b.bone.collections],
            "customShape": b.custom_shape.name if b.custom_shape else None,
            "properties": {k: repr(b[k]) for k in b.keys() if k != "_RNA_UI"},
            "constraints": [{"name": c.name, "type": c.type,
                             "target": getattr(getattr(c, "target", None), "name", None),
                             "subtarget": getattr(c, "subtarget", None),
                             "influence": c.influence, "mute": c.mute} for c in b.constraints],
        })
    write(out / "rig-inventory.json", {
        "sourceSha256": SOURCE_SHA, "rig": rig.name, "boneCount": len(controls),
        "controls": controls, "textures": textures, "embeddedText": scripts,
        "credit": CREDIT, "embeddedScriptsExecuted": False,
        "sourcePoseUnchanged": True,
    })
    return textures


def build(scene, rig, out):
    # Stage coordinates are derived from evaluated Snow geometry, not an
    # assumed axis convention or a manually guessed bone transform.
    head_lo, head_hi = bbox(bpy.data.objects["GEO-snow-head"])
    eyes_lo, eyes_hi = bbox(bpy.data.objects["GEO-snow-eyes"])
    shoes_lo, _ = bbox(bpy.data.objects["GEO-snow-shoes_base"])
    head = (head_lo + head_hi) * .5
    eyes = (eyes_lo + eyes_hi) * .5
    up = Vector((0, 0, 1))
    forward = eyes - head
    forward.z = 0
    require(forward.length > .015, "Cannot infer character facing from eye geometry")
    forward.normalize()
    right = up.cross(forward).normalized()
    scale = (head_hi.z - head_lo.z) / .424
    require(.65 <= scale <= 1.65, "Unexpected Snow head scale")
    floor_z = shoes_lo.z
    origin = Vector((head.x, head.y, floor_z))
    height = (head.z - floor_z) / scale
    require(.9 < height < 2.5, "Unexpected source pose height")
    angle = math.atan2(right.y, right.x)

    def point(x, y, z):
        return origin + scale * (right * x + forward * y + up * z)

    # Keep original rig, geometry, material and visibility. Replace only the
    # supplied demonstration lights/camera in this derived scene.
    for obj in scene.objects:
        if obj.type == "LIGHT":
            obj.hide_render = True
    stage = bpy.data.collections.new("FP | The unfinished report")
    scene.collection.children.link(stage)

    def box(name, x, y, z, dims, mat, bevel=.015):
        # Direct mesh construction avoids edit/pose-mode and selection context.
        hx, hy, hz = (d * scale / 2 for d in dims)
        verts = [(-hx,-hy,-hz),(hx,-hy,-hz),(hx,hy,-hz),(-hx,hy,-hz),
                 (-hx,-hy,hz),(hx,-hy,hz),(hx,hy,hz),(-hx,hy,hz)]
        faces = [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),
                 (2,3,7,6),(3,0,4,7)]
        mesh = bpy.data.meshes.new("FP | " + name)
        mesh.from_pydata(verts, [], faces)
        mesh.update()
        obj = bpy.data.objects.new(mesh.name, mesh)
        stage.objects.link(obj)
        obj.location = point(x, y, z)
        obj.rotation_euler.z = angle
        obj.data.materials.append(mat)
        if bevel:
            mod = obj.modifiers.new("Soft manufactured edges", "BEVEL")
            mod.width = bevel * scale
            mod.segments = 3
            mod = obj.modifiers.new("Weighted surface normals", "WEIGHTED_NORMAL")
        return obj

    cream = material("FP | warm plaster", (.49, .405, .31), .82)
    trim = material("FP | painted warm ivory", (.72, .64, .50), .58)
    moss = material("FP | muted moss", (.075, .19, .145), .76)
    dark = material("FP | dark bronze", (.044, .052, .045), .34, .6)
    wood = wood_material()
    paper = material("FP | report paper", (.78, .74, .65), .86)
    ink = material("FP | print ink", (.065, .073, .065), .82)
    blue = material("FP | slate blue linen", (.07, .16, .22), .85)
    clay = material("FP | terracotta", (.42, .16, .085), .53)
    amber = material("FP | amber book", (.58, .34, .095), .7)
    screen = material("FP | dormant screen glass", (.009, .018, .023), .17, .15)

    box("oak floor", 0, .1, -.065, (7, 7, .13), wood, .008)
    # Back wall with a real aperture and frame, not an opaque plane over a window.
    y = -1.65
    box("wall lower", 0, y, .49, (5.8, .14, .98), cream)
    box("wall upper", 0, y, 2.85, (5.8, .14, .7), cream)
    box("wall left jamb", -2.45, y, 1.74, (.9, .14, 1.52), cream)
    box("wall right section", 1.19, y, 1.74, (3.42, .14, 1.52), cream)
    box("window sill", -1.26, y+.10, .99, (1.65, .34, .075), wood)
    for x in (-2.0, -1.28, -.52):
        box("window mullion", x, y, 1.74, (.055, .17, 1.52), trim, .008)
    for z in (1.02, 1.77, 2.48):
        box("window crossbar", -1.26, y, z, (1.48, .17, .055), trim, .008)
    box("side wall", -2.87, .1, 1.6, (.13, 3.5, 3.2), cream)
    box("skirting", 0, y+.08, .08, (5.7, .06, .16), trim)

    # Rear shelving and curated books. Strong silhouette, no downloaded assets.
    box("low cabinet", 1.1, -1.30, .43, (1.42, .48, .86), moss)
    box("cabinet top", 1.1, -1.30, .9, (1.51, .53, .075), wood)
    for x in (.47, 1.73):
        box("shelf upright", x, -1.38, 1.53, (.055, .31, 1.24), wood)
    for z in (1.18, 1.72, 2.16):
        box("shelf", 1.1, -1.35, z, (1.32, .36, .06), wood)
    for i, (w, h, m) in enumerate([
        (.10, .34, clay), (.12, .29, blue), (.085, .38, amber),
        (.13, .32, moss), (.10, .36, paper), (.11, .29, clay),
    ]):
        x = .56 + i * .15
        box("book", x, -1.27, 1.21+h/2, (w, .22, h), m, .008)
        box("book spine accent", x, -1.151, 1.26+h*.6, (w*.67, .008, .016), trim, .002)
    box("picture frame", 1.16, -1.48, 1.96, (.41, .05, .37), dark)
    box("picture mat", 1.16, -1.446, 1.96, (.35, .012, .31), paper, .003)
    box("picture motif", 1.16, -1.437, 1.96, (.22, .008, .17), blue, .004)

    # Actual desk/chair dimensions, ready for later pose blocking. The source
    # character is not silently translated into a seated pose.
    box("desk top", 0, .74, .765, (1.62, .78, .065), wood)
    for x in (-.72, .72):
        for yy in (.43, 1.03):
            box("desk leg", x, yy, .365, (.07, .07, .73), dark)
    box("chair seat", 0, -.18, .46, (.49, .48, .075), moss)
    box("chair back", 0, -.43, .76, (.47, .075, .55), moss, .035)
    for x in (-.19, .19):
        for yy in (-.34, -.01):
            box("chair leg", x, yy, .215, (.045, .045, .43), wood)
    box("report page", -.26, .69, .803, (.22, .30, .004), paper, .002)
    box("report heading", -.26, .78, .806, (.15, .009, .001), ink, .001)
    for i in range(4):
        box("report rule", -.26, .735-i*.035, .806, (.16, .0025, .001), trim, .001)
    box("phone body", .29, .57, .814, (.076, .152, .014), dark, .008)
    box("phone display", .29, .57, .823, (.066, .137, .003), screen, .006)
    box("pencil", -.43, .65, .811, (.009, .155, .009), amber, .003)
    box("desk lamp base", -.65, .98, .82, (.19, .17, .044), dark, .016)
    box("desk lamp post", -.65, 1.0, 1.04, (.026, .026, .42), dark, .006)
    box("desk lamp arm", -.55, 1.0, 1.25, (.22, .026, .026), dark, .006)
    box("desk lamp shade", -.45, 1.0, 1.20, (.21, .19, .11), moss, .025)

    def area(name, xyz, aim, power, color, size, size_y=None):
        data = bpy.data.lights.new("FP | " + name, "AREA")
        data.energy = power * scale * scale
        data.color = color
        data.shape = "DISK" if size_y is None else "RECTANGLE"
        data.size = size * scale
        if size_y is not None:
            data.size_y = size_y * scale
        obj = bpy.data.objects.new(data.name, data)
        stage.objects.link(obj)
        obj.location = point(*xyz)
        obj.rotation_euler = (point(*aim)-obj.location).to_track_quat("-Z", "Y").to_euler()
        return obj

    # Lighting is art-directed, not a single frontal studio light.
    area("warm window key", (-1.9, 1.05, height+1.05), (0, 0, height-.15),
         420, (1, .77, .49), 1.45, 1.75)
    area("cool bounce", (1.65, 1.0, height+.35), (0, 0, height-.14),
         85, (.58, .76, 1), 1.5)
    area("window edge", (-1.26, -1.95, 2.05), (0, 0, height),
         340, (1, .78, .50), 1.15, 1.3)
    area("shelf pool", (1.2, -.55, 2.45), (1.0, -1.3, 1.35),
         55, (1, .66, .35), .65)
    area("desk lamp practical", (-.45, 1.0, 1.135), (-.25, .65, .79),
         12, (1, .66, .35), .13)
    world = bpy.data.worlds.new("FP | cool ambient sky")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (.20, .29, .42, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = .25
    scene.world = world

    # Portrait first: inspect original facial rig/materials and a cinematic
    # workspace backdrop without pretending that the seated acting is done.
    camera_data = bpy.data.cameras.new("FP | portrait look development")
    camera = bpy.data.objects.new(camera_data.name, camera_data)
    stage.objects.link(camera)
    camera.location = point(.55, 1.80, height+.10)
    aim = point(.025, 0, height-.105)
    camera.rotation_euler = (aim-camera.location).to_track_quat("-Z", "Y").to_euler()
    camera_data.lens = 58
    camera_data.sensor_width = 36
    camera_data.dof.use_dof = True
    camera_data.dof.focus_distance = (eyes-camera.location).length
    camera_data.dof.aperture_fstop = 3.2
    camera_data.dof.aperture_blades = 8
    scene.camera = camera

    write(out/"stage-layout.json", {
        "origin":vec(origin), "forward":vec(forward), "right":vec(right),
        "scale":scale, "headCenter":vec(head), "eyeCenter":vec(eyes),
        "sourcePoseHeadHeight":height, "camera":vec(camera.location), "lensMm":58,
        "scope":"original-pose portrait look development; seated acting pending",
        "deskSurfaceZ":vec(point(0,0,.798))[2],
        "phoneCenter":vec(point(.29,.57,.814)),
        "chairSeatZ":vec(point(0,0,.4975))[2],
    })


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    out = args.out.resolve(strict=True)
    require(out.is_dir() and not any(out.iterdir()), "Expected fresh empty output directory")
    source = Path(bpy.data.filepath).resolve(strict=True)
    require(source.name == "snow_v4.2.blend" and sha(source) == SOURCE_SHA, "Unexpected Snow source")
    require(bpy.data.objects.get("RIG-Snow") is not None, "Production rig missing")
    rig = bpy.data.objects["RIG-Snow"]
    require(len(rig.data.bones) == 1494, "Production rig changed")
    scene = bpy.context.scene
    bpy.context.view_layer.update()
    textures = inventory(source, out, rig)
    build(scene, rig, out)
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
    scene.cycles.adaptive_threshold = .025
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 8
    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    scene.render.resolution_percentage = 100
    scene.render.fps = 30
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.film_transparent = False
    scene.render.use_compositing = False
    scene.render.use_sequencer = False
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0
    scene.view_settings.gamma = 1
    scene.render.filepath = str(out/"hero-lookdev.png")
    # Keep texture paths valid after changing the blend-file directory.
    bpy.ops.file.make_paths_absolute()
    bpy.context.view_layer.update()
    invalid = []
    for block in (rig, rig.data, *[o for o in scene.objects if o.type=="MESH"],
                  *[m.shape_keys for m in bpy.data.meshes if m.shape_keys]):
        animation = getattr(block, "animation_data", None)
        if animation:
            invalid.extend({"block":block.name,"path":f.data_path,"index":f.array_index}
                           for f in animation.drivers if not f.driver.is_valid)
    write(out/"preflight.json", {
        "blender":bpy.app.version_string, "devices":[d.name for d in devices],
        "textureCount":len(textures), "invalidDrivers":invalid,
        "sourceSha256":SOURCE_SHA, "credit":CREDIT,
        "embeddedScriptsExecuted":False, "creativeApproval":False,
    })
    target = out/"workspace-lookdev.blend"
    require(not target.exists(), "Output scene exists")
    bpy.ops.wm.save_as_mainfile(filepath=str(target), relative_remap=False)
    require(sha(source)==SOURCE_SHA, "Source file changed")
    start = time.monotonic()
    bpy.ops.render.render(write_still=True)
    elapsed = time.monotonic()-start
    image = out/"hero-lookdev.png"
    require(image.is_file() and image.stat().st_size>10000, "Missing rendered image")
    require(sha(source)==SOURCE_SHA, "Source file changed after render")
    write(out/"lookdev-report.json", {
        "scope":"private cinematic portrait look development",
        "sourceSha256":SOURCE_SHA, "sceneSha256":sha(target), "imageSha256":sha(image),
        "renderSeconds":round(elapsed,3), "resolution":[1920,1080],
        "engine":"CYCLES", "devices":[d.name for d in devices], "maxSamples":64,
        "invalidDriverCount":len(invalid), "embeddedScriptsExecuted":False,
        "sourcePoseUnchanged":True, "seatedAnimationQualified":False,
        "creativeApproval":False,"rightsApproval":False,"publicationAllowed":False,
        "credit":CREDIT,
    })
    print("FP-060 CINEMATIC LOOK DEVELOPMENT:",out,flush=True)


if __name__ == "__main__":
    main()
