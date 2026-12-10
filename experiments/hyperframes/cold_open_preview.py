#!/usr/bin/env python3
"""Private cold open from the explicitly revised first documentary.

Trusted HTML/CSS/GSAP composition, original vector artwork and synthesized
sound effects. No AI-authored executable content, external media, or publication.
"""
import argparse
import html
import json
import math
import os
from pathlib import Path
import shutil
import tempfile
import wave
from array import array

from architecture_patterns import KUBERNETES_ID, pattern_by_id
from aws_narrated_preview import synthesize, RATE
from aws_plan_preview import validate_plan
from local_ai_architecture import write_json
from render_adapter import ROOT, RenderSpec, read_json, render_reviewed_silent, require, run, sha, verify_video
from revise_documentary import REPORT_SHA, revise
from reviewed_plan import checked_json

MIN_FREE = 10 * 1024**3


def read_revision(directory):
    require(directory.parent == (ROOT / "tmp").resolve(strict=True)
            and directory.name.startswith("fp060-documentary-revision-"), "Expected private revision directory")
    receipt = read_json(directory / "revision-receipt.json")
    require(receipt["sourceReportSha256"] == REPORT_SHA and receipt["publicationAllowed"] is False,
            "Unexpected revision receipt")
    report, _ = checked_json(directory / "original", "report.json", REPORT_SHA)
    original, _ = checked_json(directory / "original", "raw-proposal.json", report["rawProposalSha256"])
    revised, plan, changes = revise(original)
    for filename, key, expected in (
        ("revised-proposal.json", "revisedProposalSha256", revised),
        ("documentary-plan.json", "planSha256", plan),
        ("editorial-changes.json", "changesSha256", changes),
    ):
        value, _ = checked_json(directory, filename, receipt[key])
        require(value == expected, "Revision differs from explicit amendments: " + filename)
    return plan, receipt


def speech_plan(plan):
    # Reuse the qualified Kokoro adapter, but not the architecture renderer.
    # Split at the actual cue; separate speech chunks supply measured onset,
    # not estimated word alignment. This adds a short intentional pause.
    shots = plan["shots"][:3]
    require([s["chapter"] for s in shots] == ["coldOpen"] * 3, "Unexpected opening roster")
    require([s["sceneType"] for s in shots] == ["environment", "conceptual", "typography"],
            "Unexpected opening composition roster")
    pattern = pattern_by_id(KUBERNETES_ID)
    beats, mapping = [], []
    for i, shot in enumerate(shots):
        text = shot["narration"]
        before, cue, after = text.partition(shot["cue"])
        require(cue and text.count(cue) == 1, "Invalid opening cue")
        chunks = [before.strip(), (cue + after).strip()]
        require(all(chunks) and " ".join(chunks) == text, "Opening cue split changes narration")
        for j, chunk in enumerate(chunks):
            beats.append({"edge": "traffic" if i == 1 else "request", "frames": 120, "caption": chunk})
            mapping.append({"shot": i, "action": j == 1})
    return validate_plan({"version": 2, "title": "Kubernetes documentary cold open",
                          "nodes": pattern["nodes"], "edges": pattern["edges"], "beats": beats}), mapping


def timings(narration, mapping):
    cues = narration["beats"]
    require(len(cues) == len(mapping) == 6, "Unexpected speech timing roster")
    shots = []
    for i in range(3):
        first, second = cues[2*i:2*i+2]
        require(mapping[2*i] == {"shot": i, "action": False} and mapping[2*i+1] == {"shot": i, "action": True},
                "Unexpected shot cue map")
        require(first["endFrame"] == second["startFrame"], "Non-contiguous speech")
        shots.append({"start": first["startFrame"]/30, "end": second["endFrame"]/30,
                      "cue": second["speechStartSample"]/RATE})
    return shots


def composition(spec, shots, cues):
    width, height = spec.width, spec.height
    # Landscape original illustration, not a third-party brand or screenshot.
    racks = "".join(
        '<div class="rack">' + "".join('<div class="unit"><i></i><b></b></div>' for _ in range(8)) + '</div>'
        for _ in range(4)
    )
    subtitles = "".join(
        f'<div class="subtitle" id="sub-{i}">{html.escape(c["caption"])}</div>'
        for i, c in enumerate(cues)
    )
    return """<!doctype html><html lang="en"><head><meta charset="utf-8">
<script src="./gsap.min.js"></script><style>
*{box-sizing:border-box}body{margin:0;overflow:hidden;font-family:Arial,sans-serif}
#root{position:relative;width:1920px;height:1080px;overflow:hidden;color:#f2f6ff;background:#080e1b}
.scene{position:absolute;inset:0;overflow:hidden;opacity:0}
#scene-0{opacity:1;background:radial-gradient(ellipse at 70% 40%,#21435d,#080e1b 65%)}
.kicker{position:absolute;left:90px;top:66px;color:#75e0df;font-size:26px;font-weight:bold;letter-spacing:5px}
.phone{position:absolute;left:220px;top:145px;width:460px;height:700px;border:12px solid #778ca5;border-radius:62px;background:#111b2b;padding:36px 29px;box-shadow:0 25px 70px #000b}
.appbrand{font-size:28px;letter-spacing:4px;font-weight:bold;color:#9be7e0}
.product{height:250px;background:linear-gradient(150deg,#26394f,#182535);border-radius:24px;margin:35px 0 25px;position:relative}
.product:before{content:"";position:absolute;width:135px;height:160px;background:linear-gradient(135deg,#b2ccda,#436c87);left:50%;top:50%;transform:translate(-50%,-50%) rotate(-12deg);border-radius:20px;box-shadow:20px 25px 30px #0006}
.item{font-size:35px;font-weight:700}.price{font-size:26px;color:#a6bad1;margin:14px 0}
.stock{padding:25px;border-radius:16px;background:#52d9c8;color:#091c24;font-size:29px;font-weight:700;text-align:center;margin-top:26px}
.error{opacity:0;color:#ffb4aa;background:#471f2b;border:2px solid #ff7b78;border-radius:14px;padding:24px;font-size:28px;text-align:center;position:absolute;left:29px;right:29px;bottom:40px}
.serverroom{position:absolute;left:855px;top:210px;width:900px;height:600px;perspective:1000px;display:flex;gap:26px;align-items:center;justify-content:center}
.rack{width:190px;height:520px;transform:rotateY(-13deg);background:linear-gradient(90deg,#25384c,#111d2a 20%,#2d4055);border:4px solid #57728c;border-radius:12px;padding:18px 12px;box-shadow:22px 35px 40px #0008}
.unit{height:49px;background:linear-gradient(#243b50,#101b28);border:2px solid #45617c;margin:8px 0;border-radius:5px;display:flex;align-items:center;gap:8px;padding:10px}
.unit i{background:#65f0c4;width:8px;height:8px;border-radius:50%;box-shadow:0 0 10px #65f0c4}.unit b{width:90px;height:15px;background:repeating-linear-gradient(90deg,#648099 0 3px,#142333 3px 8px)}
.signal{position:absolute;left:680px;top:500px;width:220px;height:4px;background:#5edfcf}
.signal:after{content:"";position:absolute;right:0;top:-8px;border-left:20px solid #5edfcf;border-top:10px solid transparent;border-bottom:10px solid transparent}
.packet{position:absolute;left:690px;top:488px;width:28px;height:28px;border-radius:50%;background:#c6fff5;box-shadow:0 0 28px #5effda}
.fail{position:absolute;right:100px;top:130px;font-size:36px;font-weight:bold;color:#ff8c83;opacity:0}
#scene-1{background:radial-gradient(ellipse at center,#1b3450,#080e1b 72%)}
.door{position:absolute;left:800px;top:230px;width:320px;height:440px;border:18px solid #657f9a;border-radius:170px 170px 20px 20px;background:#0d1928;box-shadow:0 0 70px #5edfcf33}
.door:after{content:"";position:absolute;left:47%;top:0;width:14px;height:100%;background:#657f9a}
.pod{position:absolute;top:340px;width:330px;height:240px;border:3px solid #62c6ff;border-radius:26px;background:linear-gradient(140deg,#284968,#12243b);padding:36px;text-align:center;box-shadow:0 15px 40px #0006}
.pod strong{display:block;font-size:46px}.pod span{display:block;margin-top:28px;font-size:31px;color:#a7d6ef}
#old{left:300px}#new{left:1290px;opacity:0}
.doorlabel{position:absolute;left:0;right:0;top:745px;text-align:center;font-size:45px;font-weight:bold}
#scene-2{background:radial-gradient(ellipse at center,#254c61,#080e1b 70%)}
.orbit{position:absolute;width:800px;height:800px;border:2px solid #65dccb33;border-radius:50%;left:560px;top:100px;box-shadow:0 0 100px #65dccb11}
.orbit:before,.orbit:after{content:"";position:absolute;inset:75px;border:2px solid #65dccb30;border-radius:50%}.orbit:after{inset:155px}
.headline{position:absolute;top:310px;left:160px;right:160px;text-align:center;font-size:94px;line-height:1.04;font-weight:800;letter-spacing:-3px}
.subhead{position:absolute;left:200px;right:200px;top:565px;text-align:center;font-size:38px;color:#91dcd8;opacity:0}
.subtitle{position:absolute;left:160px;right:160px;bottom:56px;padding:18px 35px;text-align:center;background:#050b16ed;border-radius:16px;font-size:39px;line-height:1.18;font-weight:600;opacity:0}
</style></head><body>""" + f'<main id="root" data-composition-id="main" data-start="0" data-duration="{spec.seconds}" data-width="{width}" data-height="{height}">' + """
<section class="scene" id="scene-0"><div class="kicker">SYSTEMS OF TOMORROW / A FICTIONAL INCIDENT</div>
<div class="phone"><div class="appbrand">NORTH / SHOP</div><div class="product"></div><div class="item">Travel speaker</div><div class="price">Check stock availability</div><div class="stock">CHECK STOCK</div><div class="error">Connection lost</div></div>
<div class="serverroom">""" + racks + """</div><div class="signal"></div><div class="packet"></div><div class="fail">REQUEST FAILED</div></section>
<section class="scene" id="scene-1"><div class="kicker">THE PROBLEM / REPLACEMENT</div><div class="door"></div><div class="pod" id="old"><strong>Pod A</strong><span>10.0.0.12</span></div><div class="pod" id="new"><strong>Pod B</strong><span>10.0.0.27</span></div><div class="doorlabel">New instance. Different address.</div></section>
<section class="scene" id="scene-2"><div class="kicker">SYSTEMS OF TOMORROW</div><div class="orbit"></div><div class="headline">The Service<br>abstraction</div><div class="subhead">A stable destination in a changing system</div></section>
""" + subtitles + "</main><script>\nconst shots=" + json.dumps(shots) + ";\nconst cues=" + json.dumps([{"start": c["startFrame"]/30, "end": c["endFrame"]/30} for c in cues]) + """;
const tl=gsap.timeline({paused:true});
shots.forEach((s,i)=>{
 if(i){tl.set("#scene-"+(i-1),{opacity:0},s.start);tl.set("#scene-"+i,{opacity:1},s.start);}
});
cues.forEach((c,i)=>{tl.set("#sub-"+i,{opacity:1},c.start);tl.set("#sub-"+i,{opacity:0},c.end);});
const a=shots[0], b=shots[1], c=shots[2];
tl.fromTo(".phone",{y:32},{y:0,duration:1.3,ease:"power2.out",immediateRender:false},a.start);
tl.fromTo(".serverroom",{scale:1.04},{scale:1,duration:Math.min(3,a.cue-a.start),ease:"none",immediateRender:false},a.start);
tl.to(".packet",{x:175,duration:Math.min(1.2,a.cue-a.start),ease:"power1.in"},Math.max(a.start,a.cue-1.2));
tl.to(".stock",{opacity:0,duration:.2},a.cue);
tl.to(".packet",{opacity:0,scale:2,duration:.25},a.cue);
tl.to(".signal",{backgroundColor:"#ff716c",duration:.2},a.cue);
tl.to(".rack:first-child .unit i",{backgroundColor:"#ff716c",boxShadow:"0 0 12px #ff716c",duration:.2},a.cue);
tl.to(".error",{opacity:1,duration:.3},a.cue);
tl.to(".fail",{opacity:1,duration:.3},a.cue);
tl.to("#old",{x:390,opacity:0,duration:1.0,ease:"power2.in"},b.cue);
tl.fromTo("#new",{x:-300,opacity:0},{x:0,opacity:1,duration:1.1,ease:"power2.out",immediateRender:false},b.cue+.8);
tl.fromTo(".headline",{scale:.94,opacity:0},{scale:1,opacity:1,duration:.9,ease:"power2.out",immediateRender:false},c.start);
tl.to(".subhead",{opacity:1,duration:.55},c.cue);
tl.to(".orbit",{scale:1.1,duration:c.end-c.start,ease:"none"},c.start);
window.__timelines=window.__timelines||{};window.__timelines.main=tl;
</script></body></html>"""


def sound_effects(path, shots, frames):
    # Original procedural sounds: low amplitude, brief cue-linked effects.
    # No borrowed music or samples. The original clean narration is retained.
    total = frames * 800
    samples = array("h", [0]) * total
    for i, shot in enumerate(shots):
        start = round(shot["cue"] * RATE)
        duration = (0.25, 0.65, 0.8)[i]
        count = min(round(duration * RATE), total-start)
        for j in range(count):
            t = j/RATE
            envelope = math.sin(math.pi*j/max(1,count))**2
            hz = (170, 230, 330)[i]
            sound = math.sin(2*math.pi*(hz*t + (i+1)*45*t*t))
            if i == 0:
                sound *= math.sin(2*math.pi*59*t)
            samples[start+j] = round(1200*envelope*sound)
    if os.sys.byteorder != "little":
        samples.byteswap()
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(samples.tobytes())


def render_opening(directory, tools):
    plan, receipt = read_revision(directory)
    require(ROOT != tools and ROOT not in tools.parents, "External tools required")
    require(Path(os.environ.get("HOME", "")).resolve() == (tools/"home").resolve(), "Private tool HOME required")
    for volume in (ROOT/"tmp", tools, Path(tempfile.gettempdir())):
        require(shutil.disk_usage(volume).free >= MIN_FREE, "At least 10 GiB free required on render volumes")
    modules = tools/"node_modules"
    versions = {n: read_json(modules/n/"package.json")["version"] for n in ("hyperframes","gsap")}
    require(versions == {"hyperframes":"0.10.25","gsap":"3.14.2"}, "Unexpected tooling versions")
    cli = modules/".bin"/"hyperframes"
    target = Path(tempfile.mkdtemp(prefix="fp060-documentary-cold-open-",dir=(ROOT/"tmp").resolve(strict=True)))
    stage = Path(tempfile.mkdtemp(prefix="documentary-cold-open-",dir=tools))
    print(f"Cold open evidence: {target}",flush=True)
    speech, mapping = speech_plan(plan)
    write_json(target/"speech-plan.json",speech)
    measured, narration = synthesize(speech,tools,target/"speech-plan.json")
    spec = RenderSpec(1920,1080,narration["frames"])
    shots = timings(narration,mapping)
    require(25 <= spec.seconds <= 55, "Opening duration outside diagnostic bounds")
    write_json(target/"shot-timing.json",shots)
    write_json(target/"measured-speech-plan.json",measured)
    shutil.copytree(narration["directory"],target/"narration")
    (stage/"index.html").write_text(composition(spec,shots,narration["beats"]),encoding="utf-8")
    shutil.copyfile(modules/"gsap"/"dist"/"gsap.min.js",stage/"gsap.min.js")
    run([cli,"telemetry","disable"],cwd=tools)
    rendered = render_reviewed_silent(stage,cli,spec)
    require(rendered["browserCheckExitCode"] == 0, "Opening browser validation failed")
    effects = target/"effects.wav"
    sound_effects(effects,shots,spec.frames)
    final = target/"cold-open.mp4"
    run(["ffmpeg","-nostdin","-v","error","-xerror","-n","-i",rendered["path"],
         "-i",target/"narration"/"narration.wav","-i",effects,
         "-filter_complex","[1:a][2:a]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:latency=1[a]",
         "-map","0:v:0","-map","[a]","-c:v","copy","-c:a","aac","-b:a","96k","-ar","24000","-ac","1",
         "-movflags","+faststart",final])
    media = verify_video(final,spec,True)
    run(["ffmpeg","-nostdin","-v","error","-xerror","-i",final,"-f","null","-"])
    shutil.copyfile(stage/"index.html",target/"index.html")
    shutil.copyfile(stage/"gsap.min.js",target/"gsap.min.js")
    shutil.copyfile(stage/"browser-check.log",target/"browser-check.log")
    summary = {"scope":"private narrated cold open", "revisionPlanSha256":receipt["planSha256"],
               "videoSha256":sha(final),"effectsSha256":sha(effects),"compositionSha256":sha(target/"index.html"),
               "durationSeconds":spec.seconds,"frames":spec.frames,"shotCount":3,
               "cueMethod":"measured onset of separately synthesized narration clause",
               "artwork":"original repository-authored vector/CSS illustration",
               "sound":"original procedural cue effects; no music track",
               "narration":{k:v for k,v in narration.items() if k not in ("directory","audio")},
               "toolVersions":versions,"renderSeconds":rendered["renderSeconds"],"media":media,
               "browserCheckExitCode":rendered["browserCheckExitCode"],
               "browserCheckLogSha256":sha(target/"browser-check.log"),"gsapSha256":sha(target/"gsap.min.js"),
               "newLocalLLMRequests":0,"hostedModelRequests":0,
               "editorialApproval":False,"rightsApproval":False,"publicationAllowed":False}
    write_json(target/"summary.json",summary)
    print(f"FP-060 COLD OPEN: {target}",flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tools",required=True,type=Path)
    parser.add_argument("--revision-dir",required=True,type=Path)
    parser.add_argument("--private-review-preview",required=True,action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    render_opening(args.revision_dir.resolve(strict=True),args.tools.resolve(strict=True))


if __name__ == "__main__":
    main()
