#!/usr/bin/env python3
"""Private full-length authored pilot. Reuse qualified opening, render four
bounded chapters, then assemble and normalize the complete film. No model
generation, arbitrary model code, external assets or publication approval."""
import argparse
import html
import json
import os
from pathlib import Path
import shutil
import tempfile
import wave

from architecture_patterns import KUBERNETES_ID, pattern_by_id
from aws_narrated_preview import MODEL_SHA, VOICES_SHA, RATE, assemble as assemble_speech, synthesize, timestamp
from aws_plan_preview import validate_plan
from cold_open_preview import MIN_FREE, read_revision, sound_effects, timings
from local_ai_architecture import write_json
from render_adapter import ROOT, RenderSpec, decoded_audio_sha, probe, read_json, render_reviewed_silent, require, run, sha, verify_video
from reviewed_plan import checked_json

OPENING_SUMMARY = "535e8ce5e35cff2c066fd0c49eaeceb6594449fa09aa85189d98a6f67875c595"
OPENING_VIDEO = "12b4f3a34c738151159873a08dcbd8a94c92a909966ae790ec32157234f39ed0"
PLAN_SHA = "3157c714cccd94f1146a4b57af42621c2c4fd148c78149ec1c764d8733ec995b"
RESUME_NAME = "fp060-full-documentary-t_xj62iy"
CHAPTERS = ("problem", "mechanism", "failureRecovery", "takeaway")
# Explicitly authored composition roster for this exact reviewed private script.
# Names are display labels, not model-derived executable instructions.
SCENES = (
    ("architecture", "Direct addressing", "Client depends on one Pod IP", "Old address unavailable"),
    ("system-state", "Moving destinations", "Clients track individual addresses", "Membership changes"),
    ("conceptual", "A stable destination", "Addresses change", "Stable identity"),
    ("architecture", "ClusterIP Service", "One stable virtual address", "Backend membership changes"),
    ("data-demo", "EndpointSlices", "Illustrative endpoint conditions", "One endpoint is not ready"),
    ("conceptual", "A network abstraction", "Logical routing, not a process", "Eligible backend route"),
    ("system-state", "Propagation delay", "Endpoint change detected", "Routing updates asynchronously"),
    ("architecture", "Two separate requests", "Request A fails", "New request B reaches eligible Pod"),
    ("system-state", "Application resilience", "Failed read-only stock check", "Separate safe retry"),
    ("conceptual", "Back to the shop", "Subsequent stock check", "In stock"),
    ("typography", "A map, not a guarantee", "Stable address", "Availability still depends on backends"),
    ("environment", "A more stable destination", "One Service, changing backends", "Keep the destination stable"),
)


def chapter_speech(plan, chapter):
    require(chapter in CHAPTERS, "Unknown chapter")
    index = CHAPTERS.index(chapter)
    shots = plan["shots"][3+index*3:6+index*3]
    require(len(shots) == 3 and all(s["chapter"] == chapter for s in shots), "Unexpected chapter roster")
    beats, mapping = [], []
    for i, shot in enumerate(shots):
        mode = SCENES[index*3+i][0]
        require(shot["sceneType"] == mode and shot["id"] == f"shot-{4+index*3+i:02d}", "Unexpected shot identity")
        text = shot["narration"]
        before, cue, after = text.partition(shot["cue"])
        chunks = [before.strip(), (cue+after).strip()]
        require(cue and text.count(cue) == 1 and all(chunks) and " ".join(chunks) == text, "Invalid cue split")
        for j, chunk in enumerate(chunks):
            beats.append({"edge": "traffic" if i == 1 else "request", "frames": 120, "caption": chunk})
            mapping.append({"shot": i, "action": j == 1})
    pattern = pattern_by_id(KUBERNETES_ID)
    return validate_plan({"version": 2, "title": "Kubernetes documentary " + chapter,
                          "nodes": pattern["nodes"], "edges": pattern["edges"], "beats": beats}), mapping


def node(x, y, label, detail, cls=""):
    return (f'<g class="{cls}"><rect x="{x}" y="{y}" width="300" height="144" rx="20" class="node"/>'
            f'<text x="{x+150}" y="{y+56}" class="label">{html.escape(label)}</text>'
            f'<text x="{x+150}" y="{y+105}" class="detail">{html.escape(detail)}</text></g>')


def route(x1, y1, x2, y2, cls=""):
    return f'<path class="route {cls}" d="M{x1} {y1} L{x2} {y2}" marker-end="url(#arrow)"/>'


def network(kind):
    client = node(80, 265, "Client", "Stock check")
    service = node(595, 265, "Service", "10.96.0.10")
    old = node(1110, 100, "Pod A", "10.0.0.12", "old")
    new = node(1110, 430, "Pod B", "10.0.0.27", "new")
    if kind == 0:
        return client + node(950,265,"Pod A","10.0.0.12","old") + route(380,337,950,337,"oldroute") + '<circle class="packet travel-direct" cx="400" cy="337" r="13"/><text class="after status bad" x="1100" y="480">ADDRESS LOST</text>'
    if kind == 1:
        return ''.join(node(70,65+i*190,f"Client {i+1}","Cached address") for i in range(3)) + old + new + ''.join(route(370,137+i*190,1110,172,"oldroute") for i in range(3)) + route(370,517,1110,502,"after") + '<text class="after status bad" x="760" y="620">STALE ADDRESS LISTS</text>'
    if kind == 3:
        return client+service+old+new+route(380,337,595,337)+route(895,337,1110,172,"oldroute")+route(895,337,1110,502,"after")+ '<circle class="packet travel-service" cx="400" cy="337" r="13"/><text class="after status" x="745" y="510">SAME SERVICE IP</text>'
    if kind == 6:
        return client+service+old+new+route(380,337,595,337)+route(895,337,1110,172,"oldroute")+route(895,337,1110,502,"after")+ '<rect x="480" y="585" width="560" height="12" rx="6" fill="#263c52"/><rect class="progress" x="480" y="585" width="560" height="12" rx="6" fill="#65dccc"/><text class="status" x="760" y="650">ILLUSTRATIVE UPDATE WINDOW</text>'
    if kind in (7,8):
        return client+service+old+new+route(380,337,595,337)+route(895,337,1110,172,"oldroute")+route(895,337,1110,502,"after")+ '<circle class="failed-packet" cx="1090" cy="185" r="15" fill="#ff777d"/><text class="status bad" x="1260" y="305">A FAILED</text><circle class="packet retry-packet after" cx="400" cy="337" r="15"/><text class="status after" x="1260" y="645">B: NEW REQUEST</text>'
    return client+service+old+new+route(380,337,595,337)+route(895,337,1110,172)+route(895,337,1110,502)+ '<circle class="packet travel-service" cx="400" cy="337" r="13"/><text class="status after" x="745" y="620">STABLE DESTINATION</text>'


def illustration(kind):
    if kind in (0,1,3,6,7,8):
        return network(kind)
    if kind == 4:
        rows = []
        for i, ip in enumerate(("10.0.0.12","10.0.0.27","10.0.0.31")):
            y = 130+i*145
            rows.append(f'<g><rect class="node {"endpoint-row" if i==0 else ""}" x="230" y="{y}" width="1060" height="112" rx="15"/><text class="label" x="455" y="{y+67}">{ip}</text><text class="detail" x="800" y="{y+67}">app=stock</text><text class="status {"endpoint-status" if i==0 else ""}" x="1100" y="{y+67}">ready: true</text></g>')
        return '<text class="detail" x="760" y="65">SIMPLIFIED ENDPOINT DATA</text>'+''.join(rows)
    if kind == 2:
        return '<g class="orbit"><circle cx="760" cy="320" r="245" fill="none" stroke="#45667a" stroke-dasharray="14 12" stroke-width="4"/>'+node(610,28,"Pod A","10.0.0.12")+node(610,470,"Pod B","10.0.0.27")+'</g><circle cx="760" cy="320" r="120" fill="#143d50" stroke="#65dccc" stroke-width="5"/><text class="label" x="760" y="310">Service</text><text class="detail" x="760" y="360">Stable identity</text>'
    if kind == 5:
        return '<g stroke="#38566d" stroke-width="13" fill="none"><path d="M100 120 H1420 M100 320 H1420 M100 520 H1420 M300 40 V620 M760 40 V620 M1220 40 V620"/></g><path class="map-route after" d="M100 320 H760 V120 H1420" fill="none" stroke="#65dccc" stroke-width="12" marker-end="url(#arrow)"/><circle class="packet map-packet" cx="100" cy="320" r="15"/><text class="detail" x="760" y="680">LOGICAL NETWORK MAP</text>'
    if kind == 9:
        return '<rect class="node" x="510" y="40" width="500" height="610" rx="50"/><text class="detail" x="760" y="120">NORTH / SHOP</text><rect x="620" y="160" width="280" height="225" rx="25" fill="#28465e"/><rect x="690" y="205" width="140" height="140" rx="20" fill="#8bb4c9"/><text class="label" x="760" y="445">Travel speaker</text><rect class="stock-button" x="580" y="480" width="360" height="100" rx="18" fill="#30465b"/><text class="label stock-status" x="760" y="540">CHECK STOCK</text>'
    if kind == 11:
        racks=[]
        for i in range(5):
            x=100+i*280
            racks.append(f'<g class="rack"><rect x="{x}" y="90" width="240" height="460" rx="14" class="node"/>')
            for j in range(6):
                y=116+j*64
                racks.append(f'<rect x="{x+18}" y="{y}" width="204" height="50" rx="5" fill="#243f55" stroke="#52758f"/><circle cx="{x+40}" cy="{y+25}" r="6" fill="#65dccc"/><path d="M{x+62} {y+25} H{x+188}" stroke="#597a94" stroke-width="5"/>')
            racks.append('</g>')
        return '<g class="room">'+''.join(racks)+'</g><text class="status after" x="760" y="630">STABLE DESTINATION / CHANGING BACKENDS</text>'
    require(kind == 10,"Unknown illustration")
    return '<text class="big" x="760" y="225">Stable address</text><text class="big after" x="760" y="375" fill="#ffb5a6">≠</text><text class="big after" x="760" y="520">Guaranteed availability</text>'


def composition(spec, chapter, shots, cues):
    base = CHAPTERS.index(chapter)*3
    sections=[]
    for i,(mode,title,before,after) in enumerate(SCENES[base:base+3]):
        sections.append(f'<section class="scene" id="scene-{i}"><div class="kicker">SYSTEMS OF TOMORROW / {html.escape(chapter.upper())}</div><h1>{html.escape(title)}</h1><svg viewBox="0 0 1520 720"><defs><marker id="arrow-{i}" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0 0 L8 3 L0 6Z" fill="#65dccc"/></marker></defs>{illustration(base+i).replace("url(#arrow)",f"url(#arrow-{i})")}</svg><div class="phase before">{html.escape(before)}</div><div class="phase after">{html.escape(after)}</div></section>')
    subs=''.join(f'<div class="subtitle" id="sub-{i}">{html.escape(c["caption"])}</div>' for i,c in enumerate(cues))
    return """<!doctype html><html lang="en"><head><meta charset="utf-8"><script src="./gsap.min.js"></script><style>
*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif;background:#080e1b;color:#f2f6ff}#root{width:1920px;height:1080px;position:relative;overflow:hidden;background:radial-gradient(ellipse at 50% 45%,#1d4058,#080e1b 74%)}.scene{position:absolute;inset:0;opacity:0}#scene-0{opacity:1}.kicker{position:absolute;top:56px;left:100px;font-size:25px;letter-spacing:5px;color:#75e0df;font-weight:bold}h1{position:absolute;top:102px;left:100px;margin:0;font-size:65px;letter-spacing:-1px}svg{position:absolute;left:200px;top:195px;width:1520px;height:650px;overflow:hidden}.node{fill:#162c41;stroke:#6fa5c9;stroke-width:3}.label,.detail,.status,.big{text-anchor:middle;fill:#edf5ff;font-size:36px;font-weight:bold}.detail{font-size:27px;fill:#a3c6db;font-weight:normal}.status{font-size:30px;fill:#65dccc}.bad{fill:#ff9290}.big{font-size:70px}.route{fill:none;stroke:#65dccc;stroke-width:5}.packet{fill:#d7fff8;stroke:#65dccc;stroke-width:5}.after{opacity:0}.progress{transform:scaleX(0);transform-origin:left center;transform-box:fill-box}.phase{position:absolute;top:860px;left:100px;right:100px;text-align:center;color:#8ce5d8;font-size:32px;font-weight:bold}.subtitle{position:absolute;left:160px;right:160px;bottom:35px;background:#050b16ed;border-radius:16px;padding:15px 32px;text-align:center;font-size:37px;line-height:1.18;font-weight:600;opacity:0}
</style></head><body>"""+f'<main id="root" data-composition-id="main" data-start="0" data-duration="{spec.seconds}" data-width="1920" data-height="1080">'+"".join(sections)+subs+"""</main><script>
const shots="""+json.dumps(shots)+""";
const cues="""+json.dumps([{"start":c["startFrame"]/30,"end":c["endFrame"]/30} for c in cues])+""";
const base="""+str(base)+""";const tl=gsap.timeline({paused:true});
shots.forEach((s,i)=>{
 const p="#scene-"+i+" ";const k=base+i;const q=(c)=>p+c;
 if(i){tl.set("#scene-"+(i-1),{opacity:0},s.start);tl.set("#scene-"+i,{opacity:1},s.start);}
 tl.fromTo(q("svg"),{scale:.98},{scale:1,duration:Math.min(1.3,s.cue-s.start),ease:"power2.out",immediateRender:false},s.start);
 const reveal=k===6?s.cue+Math.min(2,(s.end-s.cue)/2):s.cue;
 // Captions describing the state must not crossfade over one another.
 tl.set(q(".phase.before"),{opacity:0},reveal);
 tl.set(q(".phase.after"),{opacity:1},reveal);
 const artAfter=document.querySelectorAll(q(".after:not(.phase)"));
 if(artAfter.length)tl.to(artAfter,{opacity:1,duration:Math.min(.35,s.end-reveal)},reveal);
 const actionDuration=Math.min(1.1,(s.end-s.cue)/2);
 if([0,1,3,6].includes(k)){
   tl.to(q(".old"),{opacity:.22,duration:actionDuration},s.cue);
   if([0,1,3,6].includes(k))tl.to(q(".oldroute"),{stroke:"#ff777d",opacity:.35,duration:.3},s.cue);
 }
 if(k===0)tl.to(q(".travel-direct"),{x:530,duration:Math.min(1.3,s.cue-s.start)},Math.max(s.start,s.cue-1.3));
 if(k===2)tl.to(q(".orbit"),{rotation:35,transformOrigin:"50% 50%",duration:Math.min(2,s.end-s.cue)},s.cue);
 if(k===3)tl.to(q(".travel-service"),{x:195,duration:actionDuration},s.cue).to(q(".travel-service"),{x:710,y:165,duration:actionDuration},s.cue+actionDuration);
 if(k===9){
   tl.set(q(".stock-status"),{textContent:"IN STOCK",fill:"#65dccc"},s.cue);
   tl.to(q(".stock-button"),{fill:"#174c46",stroke:"#65dccc",strokeWidth:3,duration:actionDuration},s.cue);
 }
 if(k===11)tl.fromTo(q(".room"),{scale:1.04},{scale:1,transformOrigin:"50% 50%",duration:s.end-s.start,ease:"none",immediateRender:false},s.start);
 if(k===4){
   tl.set(q(".endpoint-status"),{textContent:"ready: false",fill:"#ff9290"},s.cue);
   tl.to(q(".endpoint-row"),{fill:"#422434",stroke:"#ff777d",duration:actionDuration},s.cue);
 }
 if(k===5)tl.to(q(".map-packet"),{x:660,duration:actionDuration/3,ease:"none"},s.cue).to(q(".map-packet"),{y:-200,duration:actionDuration/3,ease:"none"},s.cue+actionDuration/3).to(q(".map-packet"),{x:1320,duration:actionDuration/3,ease:"none"},s.cue+2*actionDuration/3);
 if(k===6)tl.to(q(".progress"),{scaleX:1,duration:reveal-s.cue},s.cue);
 if(k===7||k===8){
   tl.to(q(".retry-packet"),{x:195,duration:actionDuration/3,ease:"none"},s.cue);
   tl.to(q(".retry-packet"),{x:495,duration:actionDuration/3,ease:"none"},s.cue+actionDuration/3);
   tl.to(q(".retry-packet"),{x:710,y:165,duration:actionDuration/3,ease:"none"},s.cue+2*actionDuration/3);
 }
});
cues.forEach((c,i)=>{tl.set("#sub-"+i,{opacity:1},c.start);tl.set("#sub-"+i,{opacity:0},c.end);});
window.__timelines=window.__timelines||{};window.__timelines.main=tl;
</script></body></html>"""


def preflight(tools):
    require(ROOT != tools and ROOT not in tools.parents, "External tools required")
    require(Path(os.environ.get("HOME","")).resolve() == (tools/"home").resolve(), "Private tool HOME required")
    for volume in (ROOT/"tmp",tools,Path(tempfile.gettempdir())):
        require(shutil.disk_usage(volume).free >= MIN_FREE,"At least 10 GiB free required on render volumes")
    modules=tools/"node_modules"
    versions={n:read_json(modules/n/"package.json")["version"] for n in ("hyperframes","gsap")}
    require(versions=={"hyperframes":"0.10.25","gsap":"3.14.2"},"Unexpected tooling versions")
    return modules,versions


def verify_opening(directory, plan):
    require(directory.parent == (ROOT/"tmp").resolve(strict=True) and directory.name=="fp060-documentary-cold-open-6sk2jmz9","Unexpected opening directory")
    report,_=checked_json(directory,"summary.json",OPENING_SUMMARY)
    require(report["revisionPlanSha256"]==PLAN_SHA and report["videoSha256"]==OPENING_VIDEO,"Opening identity mismatch")
    video=directory/"cold-open.mp4"
    require(sha(video)==OPENING_VIDEO,"Opening video changed")
    verify_video(video,RenderSpec(1920,1080,951),True)
    cues=report["narration"]["beats"]
    for i,shot in enumerate(plan["shots"][:3]):
        require(" ".join(c["caption"] for c in cues[2*i:2*i+2])==shot["narration"],"Opening narration changed")
    return video,report


def retained_file(path, digest=None):
    require(path.is_file() and not path.is_symlink(), "Missing or linked retained file: " + str(path))
    if digest is not None:
        require(sha(path) == digest, "Retained fingerprint mismatch: " + str(path))
    return path


def reuse_speech(source, target, speech):
    """Reconstruct exact timing/PCM from retained chunks; never call TTS."""
    require(source.is_dir() and not source.is_symlink(), "Invalid retained chapter directory")
    authored = retained_file(source/"speech-plan.json")
    require(read_json(authored)==speech and sha(authored)==sha(target/"speech-plan.json"), "Retained speech plan changed")
    old=source/"narration"
    require(old.is_dir() and not old.is_symlink(), "Invalid retained narration directory")
    report=read_json(retained_file(old/"speech-report.json"))
    require(report["authoredPlanSha256"]==sha(authored) and report["modelSha256"]==MODEL_SHA
            and report["voicesSha256"]==VOICES_SHA and report["adapterSha256"]==sha(ROOT/"packages/media/python/kokoro_synthesize.py")
            and report["provider"]=="local-kokoro-onnx-v1.0" and report["wrapperVersion"]=="0.6.1"
            and report["voice"]=="af_sarah" and report["speed"]==1.0, "Retained speech identity changed")
    dest=target/"narration"
    dest.mkdir(mode=0o700)
    require(len(report["beats"])==len(speech["beats"])==6,"Retained speech roster mismatch")
    wavs=[]
    for i,beat in enumerate(speech["beats"]):
        request=f"beat-{i:02}.json"
        name=f"beat-{i:02}.wav"
        original=retained_file(old/request)
        require(read_json(original)=={"text":beat["caption"],"voiceId":"af_sarah","speed":1.0,"language":"en-us"},
                "Retained speech request changed")
        shutil.copyfile(original,dest/request)
        shutil.copyfile(retained_file(old/name,report["beats"][i]["wavSha256"]),dest/name)
        wavs.append(dest/name)
    measured,_,cues=assemble_speech(speech,wavs,dest)
    require(read_json(retained_file(source/"measured-speech-plan.json"))==measured
            and cues==report["beats"] and report["frames"]==sum(b["frames"] for b in measured["beats"])
            and report["durationSeconds"]==report["frames"]/30,"Retained measured speech changed")
    for name,key in (("narration.wav","wavSha256"),("captions.srt","captionsSha256"),("timing.json","timingSha256")):
        retained_file(old/name,report[key])
        require(sha(dest/name)==report[key],"Reconstructed speech differs: "+name)
    audio=dest/"narration.m4a"
    shutil.copyfile(retained_file(old/audio.name,report["audioSha256"]),audio)
    require(decoded_audio_sha(audio)==report["decodedAudioSha256"],"Retained audio decode changed")
    shutil.copyfile(old/"speech-report.json",dest/"speech-report.json")
    print("Retained narration verified:",source.name,flush=True)
    return measured,{**report,"directory":dest,"audio":audio}


def reuse_chapter(plan,chapter,source,target,tools):
    target.mkdir(mode=0o700)
    speech,mapping=chapter_speech(plan,chapter)
    write_json(target/"speech-plan.json",speech)
    measured,narration=reuse_speech(source,target,speech)
    write_json(target/"measured-speech-plan.json",measured)
    shots=timings(narration,mapping)
    require(read_json(retained_file(source/"shot-timing.json"))==shots,"Retained shot timing changed")
    shutil.copyfile(source/"shot-timing.json",target/"shot-timing.json")
    report=read_json(retained_file(source/"chapter-report.json"))
    require(report["chapter"]==chapter and report["browserCheckExitCode"]==0 and report["publicationAllowed"] is False
            and report["frames"]==narration["frames"] and report["durationSeconds"]==narration["durationSeconds"]
            and report["narration"]=={k:v for k,v in narration.items() if k not in ("directory","audio")},
            "Retained problem report mismatch")
    for name,key in (("chapter.mp4","videoSha256"),("index.html","compositionSha256"),
                     ("effects.wav","effectsSha256"),("browser-check.log","browserCheckLogSha256")):
        shutil.copyfile(retained_file(source/name,report[key]),target/name)
    modules,_=preflight(tools)
    gsap=retained_file(source/"gsap.min.js",sha(modules/"gsap"/"dist"/"gsap.min.js"))
    shutil.copyfile(gsap,target/"gsap.min.js")
    spec=RenderSpec(1920,1080,narration["frames"])
    expected=composition(spec,chapter,shots,narration["beats"])
    actual=(target/"index.html").read_text(encoding="utf-8")
    if actual!=expected:
        # Only the already accepted problem chapter predates the readiness fix.
        original=ROOT/"tmp"/RESUME_NAME/"problem"
        require(chapter=="problem" and spec.frames==942
                and read_json(retained_file(original/"chapter-report.json"))==report
                and sha(retained_file(original/"index.html"))==report["compositionSha256"],
                "Retained chapter composition differs from the current compiler")
    verify_video(target/"chapter.mp4",spec,True)
    run(["ffmpeg","-nostdin","-v","error","-xerror","-i",target/"chapter.mp4","-f","null","-"])
    shutil.copyfile(source/"chapter-report.json",target/"chapter-report.json")
    print("Retained chapter verified:",chapter,target,flush=True)
    return target/"chapter.mp4",report


def render_chapter(plan,chapter,target,tools,retained=None):
    modules,_=preflight(tools)
    target.mkdir(mode=0o700)
    stage=Path(tempfile.mkdtemp(prefix="documentary-chapter-",dir=tools))
    speech,mapping=chapter_speech(plan,chapter)
    write_json(target/"speech-plan.json",speech)
    if retained is None:
        measured,narration=synthesize(speech,tools,target/"speech-plan.json")
        shutil.copytree(narration["directory"],target/"narration")
    else:
        measured,narration=reuse_speech(retained,target,speech)
    spec=RenderSpec(1920,1080,narration["frames"])
    shots=timings(narration,mapping)
    write_json(target/"measured-speech-plan.json",measured)
    write_json(target/"shot-timing.json",shots)
    (stage/"index.html").write_text(composition(spec,chapter,shots,narration["beats"]),encoding="utf-8")
    shutil.copyfile(modules/"gsap"/"dist"/"gsap.min.js",stage/"gsap.min.js")
    try:
        rendered=render_reviewed_silent(stage,modules/".bin"/"hyperframes",spec,require_browser_pass=True)
    finally:
        for name in ("index.html","gsap.min.js","browser-check.log"):
            if (stage/name).is_file():
                shutil.copyfile(stage/name,target/name)
        print("Chapter audit evidence:",target,flush=True)
    effects=target/"effects.wav"
    sound_effects(effects,shots,spec.frames)
    final=target/"chapter.mp4"
    run(["ffmpeg","-nostdin","-v","error","-xerror","-n","-i",rendered["path"],
         "-i",target/"narration"/"narration.wav","-i",effects,
         "-filter_complex","[1:a][2:a]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:latency=1[a]",
         "-map","0:v:0","-map","[a]","-c:v","copy","-c:a","aac","-b:a","96k","-ar","24000","-ac","1","-movflags","+faststart",final])
    verify_video(final,spec,True)
    run(["ffmpeg","-nostdin","-v","error","-xerror","-i",final,"-f","null","-"])
    report={"chapter":chapter,"frames":spec.frames,"durationSeconds":spec.seconds,"videoSha256":sha(final),
            "compositionSha256":sha(target/"index.html"),"effectsSha256":sha(effects),
            "browserCheckLogSha256":sha(target/"browser-check.log"),"browserCheckExitCode":0,
            "narration":{k:v for k,v in narration.items() if k not in ("directory","audio")},
            "renderSeconds":rendered["renderSeconds"],"publicationAllowed":False}
    write_json(target/"chapter-report.json",report)
    return final,report


def assemble(target, clips, reports):
    frames=sum(r["frames"] for r in reports)
    # Decode and re-encode once for uniform timebase and gap-free audio.
    # Per-chapter AAC has padding; trim every segment to exact frame duration.
    inputs=[]; filters=[]; refs=[]
    for i,(clip,r) in enumerate(zip(clips,reports)):
        inputs.extend(["-i",clip])
        filters.extend([f"[{i}:v]trim=end_frame={r['frames']},setpts=PTS-STARTPTS[v{i}]",
                        f"[{i}:a]atrim=end_sample={r['frames']*800},asetpts=PTS-STARTPTS[a{i}]"])
        refs.append(f"[v{i}][a{i}]")
    filters.append("".join(refs)+f"concat=n={len(clips)}:v=1:a=1[v][a]")
    base=target/"documentary-unmastered.mp4"
    run(["ffmpeg","-nostdin","-v","error","-xerror","-n",*inputs,"-filter_complex",";".join(filters),
         "-map","[v]","-map","[a]","-c:v","libx264","-preset","fast","-crf","18","-pix_fmt","yuv420p",
         "-r","30","-c:a","aac","-b:a","160k","-ar","24000","-ac","1","-movflags","+faststart",base],timeout=1800)
    # Two-pass measured loudness normalization. Resample explicitly for output.
    import subprocess
    first=subprocess.run(["ffmpeg","-nostdin","-hide_banner","-i",str(base),"-vn","-af",
                          "loudnorm=I=-14:TP=-1.5:LRA=7:print_format=json","-f","null","-"],
                         capture_output=True,text=True,check=True,timeout=300)
    stats=json.loads(first.stderr[first.stderr.rfind("{"):first.stderr.rfind("}")+1])
    filter_text=("loudnorm=I=-14:TP=-1.5:LRA=7:linear=true:print_format=summary"
                 f":measured_I={float(stats['input_i'])}:measured_TP={float(stats['input_tp'])}"
                 f":measured_LRA={float(stats['input_lra'])}:measured_thresh={float(stats['input_thresh'])}"
                 f":offset={float(stats['target_offset'])}")
    final=target/"documentary.mp4"
    run(["ffmpeg","-nostdin","-v","error","-xerror","-n","-i",base,"-map","0:v:0","-map","0:a:0",
         "-c:v","copy","-af",filter_text,"-c:a","aac","-b:a","160k","-ar","48000","-ac","1","-movflags","+faststart",final],timeout=600)
    return finish_master(target,final,reports,stats)


def measure_loudness(path):
    import subprocess
    result=subprocess.run(["ffmpeg","-nostdin","-hide_banner","-i",str(path),"-vn","-af",
                           "loudnorm=I=-14:TP=-1.5:LRA=7:print_format=json","-f","null","-"],
                          capture_output=True,text=True,check=True,timeout=300)
    return json.loads(result.stderr[result.stderr.rfind("{"):result.stderr.rfind("}")+1])


def loudness_pass(measured):
    import math
    i,tp=float(measured["input_i"]),float(measured["input_tp"])
    return math.isfinite(i) and math.isfinite(tp) and abs(i+14)<=1.5 and tp<=-1.0


def video_stream_hash(path):
    return run(["ffmpeg","-nostdin","-v","error","-xerror","-i",path,
                "-map","0:v:0","-c:v","copy","-f","hash","-hash","sha256","-"],
               capture=True,timeout=300).decode().strip()


def corrective_filter(frames,gain):
    require(type(frames) is int and frames>0 and 0<=gain<=4,"Invalid bounded audio correction")
    return (f"aresample=192000,volume={gain:.2f}dB,"
            "alimiter=limit=0.794328:attack=5:release=50:level=false:latency=true,"
            f"aresample=48000,atrim=end_sample={frames*1600},asetpts=N/SR/TB")


def verify_master(final,frames):
    media=probe(final)
    v=[s for s in media["streams"] if s["codec_type"]=="video"]
    a=[s for s in media["streams"] if s["codec_type"]=="audio"]
    require(len(v)==len(a)==1 and (v[0]["width"],v[0]["height"],v[0]["avg_frame_rate"],v[0]["codec_name"])==(1920,1080,"30/1","h264")
            and int(v[0]["nb_read_frames"])==frames and a[0]["codec_name"]=="aac" and int(a[0]["sample_rate"])==48000
            and a[0]["channels"]==1 and all(abs(float(s.get("start_time",0)))<=1/30 for s in (v[0],a[0]))
            and all(abs(float(s["duration"])-frames/30)<=1/30 for s in (v[0],a[0],media["format"])),"Full documentary media mismatch")
    run(["ffmpeg","-nostdin","-v","error","-xerror","-i",final,"-f","null","-"],timeout=600)
    return media


def finish_master(target,candidate,reports,stats):
    frames=sum(r["frames"] for r in reports)
    media=verify_master(candidate,frames)
    measured=measure_loudness(candidate)
    final=candidate
    evidence={"before":stats,"initialMaster":measured,"after":measured,"correction":None}
    if not loudness_pass(measured):
        # A peak-constrained loudnorm pass may miss integrated loudness.
        # One bounded audio-only correction, independently remeasured.
        initial=float(measured["input_i"])
        peak=float(measured["input_tp"])
        require(-19<=initial<-15.5 and -10<=peak<=0,"Initial master outside bounded repair range")
        gain=round(min(4,max(0,-14-initial+.4)),1)
        final=target/"documentary-corrected.mp4"
        stream_hash=video_stream_hash(candidate)
        run(["ffmpeg","-nostdin","-v","error","-xerror","-n","-i",candidate,
             "-map","0:v:0","-map","0:a:0","-c:v","copy","-af",corrective_filter(frames,gain),
             "-c:a","aac","-b:a","160k","-t",f"{frames/30:.9f}","-movflags","+faststart",final],timeout=600)
        media=verify_master(final,frames)
        require(video_stream_hash(final)==stream_hash,"Video stream changed during audio correction")
        measured=measure_loudness(final)
        evidence.update(after=measured,correction={"gainDb":gain,"sourceSha256":sha(candidate),
                                                  "videoStreamHash":stream_hash,"oversampleHz":192000})
    write_json(target/"loudness.json",evidence)
    require(loudness_pass(measured),"Final loudness outside private review target")
    canonical=target/"documentary.mp4"
    if final!=canonical:
        if canonical.exists():
            canonical.rename(target/"documentary-initial-master.mp4")
        final.rename(canonical)
        final=canonical
        media=probe(final)
    captions=[]; offset=0
    for report in reports:
        for cue in report["narration"]["beats"]:
            captions.append(f"{len(captions)+1}\n{timestamp(offset+cue['startFrame'])} --> {timestamp(offset+cue['endFrame'])}\n{cue['caption']}")
        offset+=report["frames"]
    (target/"captions.srt").write_text("\n\n".join(captions)+"\n",encoding="utf-8")
    return final,media,frames,measured


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tools",required=True,type=Path)
    parser.add_argument("--revision-dir",required=True,type=Path)
    parser.add_argument("--opening-dir",required=True,type=Path)
    parser.add_argument("--resume-dir",type=Path,help="Reuse verified completed chapters and measured narration from an interrupted private pilot")
    parser.add_argument("--finish-retained-master",action="store_true",help="Finish exact retained first full pilot without new video assembly")
    parser.add_argument("--private-review-preview",action="store_true",required=True)
    args=parser.parse_args()
    os.umask(0o077)
    tools=args.tools.resolve(strict=True)
    _,versions=preflight(tools)
    plan,receipt=read_revision(args.revision_dir.resolve(strict=True))
    require(receipt["planSha256"]==PLAN_SHA and len(plan["shots"])==15,"Unexpected documentary plan")
    for chapter in CHAPTERS:
        chapter_speech(plan,chapter)
    opening,report=verify_opening(args.opening_dir.resolve(strict=True),plan)
    resume=args.resume_dir.resolve(strict=True) if args.resume_dir else None
    if resume is not None:
        require(resume.parent==(ROOT/"tmp").resolve(strict=True) and resume.name.startswith("fp060-full-documentary-"),
                "Unexpected retained full documentary attempt")
    if args.finish_retained_master:
        require(resume is not None and resume.name=="fp060-full-documentary-jjt3z_m9"
                and all((resume/c/"chapter-report.json").is_file() for c in CHAPTERS), "All exact retained chapter reports required")
    target=Path(tempfile.mkdtemp(prefix="fp060-full-documentary-",dir=(ROOT/"tmp").resolve(strict=True)))
    print(f"Full documentary evidence: {target}",flush=True)
    clips=[opening]; reports=[report]
    retained_speech=[]; retained_video=[]; new_speech=0; new_renders=0
    for chapter in CHAPTERS:
        source=resume/chapter if resume is not None else None
        if source is not None and (source/"chapter-report.json").exists():
            clip,report=reuse_chapter(plan,chapter,source,target/chapter,tools)
            retained_speech.append(chapter); retained_video.append(chapter)
        else:
            has_speech=source is not None and (source/"narration"/"speech-report.json").exists() and (source/"measured-speech-plan.json").exists()
            clip,report=render_chapter(plan,chapter,target/chapter,tools,retained=source if has_speech else None)
            if has_speech:
                retained_speech.append(chapter)
            else:
                new_speech+=6
            new_renders+=1
        clips.append(clip); reports.append(report)
    preflight(tools)
    if args.finish_retained_master:
        require(resume is not None and resume.name=="fp060-full-documentary-jjt3z_m9"
                and new_speech==new_renders==0,"Exact retained full-film attempt required")
        candidate=retained_file(resume/"documentary.mp4","0438680dd3272e760503e9a56233baba86156d918df6621d8b3a2d9eef99d9b2")
        prior=read_json(retained_file(resume/"loudness.json","99a0bbed634786d8c34e979d865e2794e420e9f121207a1fd918b1f06489d822"))
        shutil.copyfile(candidate,target/"documentary-initial-source.mp4")
        final,media,frames,measured=finish_master(target,target/"documentary-initial-source.mp4",reports,prior["before"])
    else:
        final,media,frames,measured=assemble(target,clips,reports)
    require(sha(opening)==OPENING_VIDEO,"Opening changed during assembly")
    write_json(target/"summary.json",{"scope":"private full authored documentary pilot","revisionPlanSha256":PLAN_SHA,
              "openingSummarySha256":OPENING_SUMMARY,"openingVideoSha256":OPENING_VIDEO,
              "chapterReports":[{"chapter":c,"sha256":sha(target/c/"chapter-report.json")} for c in CHAPTERS],
              "videoSha256":sha(final),"captionsSha256":sha(target/"captions.srt"),"loudnessSha256":sha(target/"loudness.json"),
              "frames":frames,"durationSeconds":frames/30,"shotCount":15,"media":media,"loudness":measured,
              "toolVersions":versions,"newLocalLLMRequests":0,"hostedModelRequests":0,"newSpeechChunks":new_speech,
              "resumeSource":resume.name if resume else None,"retainedSpeechChapters":retained_speech,
              "retainedChapterVideos":retained_video,"newChapterRenders":new_renders,"retainedMasterReused":args.finish_retained_master,"musicTrack":False,"editorialApproval":False,"rightsApproval":False,"publicationAllowed":False})
    print(f"FP-060 FULL DOCUMENTARY: {target}",flush=True)


if __name__=="__main__":
    main()
