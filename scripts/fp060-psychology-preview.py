#!/usr/bin/env python3
"""Run the retained private Atelier runtime on the prepared psychology opening.

Host: stage only reviewed job inputs into a fresh sibling workspace, reuse the
qualified launcher/image, and import a video-only opening. Worker: upstream
Atelier staging, Remotion stills, VideoCompose render and schema review.
No new synthesis, model inference, dependencies, production access or approval.
"""
import argparse
from dataclasses import asdict
import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[1]
SLUG = "fp060-psychology-atelier"
COMP = "PsychologyAtelier"
IMAGE = "sha256:2cfa2c1adf3bcdc1368b47e2992a6813eaf712c46d58a80982865936c4e0307c"
SCENES = ("arrival", "discomfort", "relief", "future", "loop", "small", "plan", "return")
UPSTREAM_BLOBS = {
    "tools/video/video_compose.py": "7cbd70f533b2b17d3cf2c132d00e83f70fb60433",
    "schemas/artifacts/scene_plan.schema.json": "751665bfe28152207c00ecbd3bcacc51f7d8a6fc",
    "schemas/artifacts/edit_decisions.schema.json": "06943eb07978f51a500b8edadef615da814e6e7e",
}
PREPARED_HASHES = {
    "project/Composition.tsx": "37c63577dcb0c51894c1eb55de8aa6eaf695aadc84ab1b46703abff3e599b461",
    "project/story.json": "c42abf6684cebce7aff721d9e280b79a714e049f0680cd16d132de587ca804d8",
    "speech/timing.json": "1b1ca0a69a81b235984d9a6bebde9b916dc38423a6c48a62f1e43acc33eb116f",
    "speech/narration.m4a": "83ab5f7bc9ad3d01df6150b5ccf90f27403fee8f9162fc7f65ef0fba1996452c",
    "speech/opening.m4a": "9f740de3716990e8feb53dbdbb92e782a55981c9b93b019d87d1d3404d5581f0",
}
BROWSER = "/usr/lib/chromium/chromium-headless-shell"
OPENING_REVISION_BLOB = "02a843ec4acf2b10c0210105186ec4f6a49af53c"
FULL_REVISION_BLOB = "b22190ca9c5faf1922e5275bb091b71e709c54a4"
PREPARATION_SHA = "3e2792a7fe089e64b0e64031d5b7ef2d97e8fa73f49e0fd68ebac3ba537dbf43"


def need(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write(path, value):
    with path.open("x", encoding="utf-8") as f:
        json.dump(value, f, indent=2, ensure_ascii=False)
        f.write("\n")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def blob(path):
    content = path.read_bytes()
    return hashlib.sha1(f"blob {len(content)}\0".encode()+content).hexdigest()


def worker(phase):
    # All upstream imports and browser code run only in the isolated container.
    sys.path.insert(0, "/work")
    from jsonschema import Draft202012Validator
    from tools.video.video_compose import VideoCompose
    work = Path("/work")
    project = work/"projects"/SLUG
    artifacts = project/"artifacts"
    composer = work/"remotion-composer"
    results = work/"results"
    results.mkdir()
    need(os.getuid()==1000 and not (work/".env").exists(), "Unexpected worker identity or environment")
    for rel, expected in UPSTREAM_BLOBS.items():
        need(blob(work/rel)==expected, "Upstream source changed: "+rel)
    scenes = read(artifacts/"scene_plan.json")
    edit = read(artifacts/"edit_decisions.json")
    for name,value in (("scene_plan",scenes),("edit_decisions",edit)):
        schema=read(work/f"schemas/artifacts/{name}.schema.json")
        schema.pop("$id",None)
        Draft202012Validator(schema).validate(value)
    props=read(artifacts/"props.json")
    opening=read(artifacts/"opening-props.json")
    need(props["frames"]==2100 and opening["frames"]==239 and props["fps"]==opening["fps"]==30
         and props["cues"]==opening["cues"] and len(props["cues"])==16, "Measured props changed")
    need(tuple(s["id"] for s in scenes["scenes"])==SCENES, "Unexpected scene roster")
    compose=VideoCompose()
    if phase=="snapshots":
        entry=compose._stage_atelier_project(project/"index.tsx",composer)
        frames={}
        for i,scene in enumerate(scenes["scenes"]):
            a,b=props["cues"][2*i],props["cues"][2*i+1]
            frame=(a["startFrame"]+b["endFrame"]-1)//2
            name=scene["id"]+".png"
            subprocess.run(["npx","--no-install","remotion","still",str(entry),COMP,
                            str(results/name),f"--frame={frame}",
                            f"--props={artifacts/'props.json'}",f"--public-dir={project/'public'}",
                            f"--browser-executable={BROWSER}"],cwd=composer,check=True,timeout=60)
            need((results/name).is_file(),"Missing still: "+name)
            frames[name]={"frame":frame,"sha256":digest(results/name)}
        write(results/"snapshots.json",{"scope":"private representative stills",
              "frames":frames,"creativeApproval":False,"publicationAllowed":False})
    elif phase=="render":
        if (artifacts/"segment-props.json").exists():
            segment=read(artifacts/"segment-props.json")
            offset=segment["frameOffset"]
            end=offset+segment["frames"]
            boundaries=[props["cues"][i]["startFrame"] for i in range(0,16,4)]+[2100]
            need(any((offset,end)==pair for pair in zip(boundaries,boundaries[1:]))
                 and segment["cues"]==props["cues"] and segment["fps"]==30
                 and edit["bespoke"]["props_path"]==str(artifacts/"segment-props.json"),
                 "Segment range or measured props mismatch")
        raw=project/"renders"/"opening-raw.mp4"
        result=compose.execute({"operation":"render","edit_decisions":edit,
                                "output_path":str(raw),"remotion_browser_executable":BROWSER})
        write(results/"upstream-tool-result.json",asdict(result))
        need(result.success,str(result.error))
        need(result.data["composition_mode"]=="atelier","Unexpected composition mode")
        review=result.data["final_review"]
        atelier=review["checks"]["atelier"]
        need(atelier["art_direction_declared"] and not atelier["stock_reuse_detected"],
             "Atelier doctrine rejected")
        subprocess.run(["ffmpeg","-nostdin","-v","error","-xerror","-n","-i",str(raw),
                        "-map","0:v:0","-c:v","copy","-an",str(results/"opening-silent.mp4")],
                       check=True,timeout=60)
    else:
        raise RuntimeError("Unexpected worker phase")


def safe_copy(source,dest):
    # The previously qualified job, not the complete upstream checkout.
    need(source.is_dir() and not source.is_symlink(),"Missing retained job directory: "+str(source))
    dest.mkdir()
    total=0
    for p in sorted(source.rglob("*")):
        need(not p.is_symlink(),"Unexpected retained job symlink: "+str(p))
        out=dest/p.relative_to(source)
        if p.is_dir():
            out.mkdir(exist_ok=True)
        else:
            need(p.is_file(),"Unexpected nonregular input")
            total+=p.stat().st_size
            need(total<=64*1024**2,"Retained input exceeds copy budget")
            shutil.copyfile(p,out)


def extract(archive,dest,expected):
    dest.mkdir()
    with tarfile.open(archive,"r:*") as tar:
        seen=set()
        total=0
        for member in tar:
            need(member.isfile() and member.name in expected and member.name not in seen,
                 "Unexpected isolated output member: "+member.name)
            total+=member.size
            need(0<member.size<=64*1024**2 and total<=64*1024**2,"Output exceeds limit")
            with tar.extractfile(member) as inp, (dest/member.name).open("xb") as out:
                shutil.copyfileobj(inp,out)
            seen.add(member.name)
        need(seen==expected,"Incomplete output roster")


def host(prepared, prior, revise_opening=False, full=False):
    sys.path.insert(0,str(ROOT/"packages/video/python"))
    from framepilot_video.runtime import checked_json, sha
    core=runpy.run_path(str(ROOT/"scripts/fp060-psychology-atelier.py"))
    receipt_sha=sha(prepared/"preparation.json")
    need(receipt_sha==PREPARATION_SHA,"Unexpected retained preparation receipt")
    receipt,_=checked_json(prepared,"preparation.json",receipt_sha)
    need(receipt["scope"]=="private authored psychology Atelier pilot"
         and receipt["frames"]==2100 and receipt["openingFrames"]==239
         and receipt["publicationAllowed"] is False,"Unexpected prepared run")
    for name,d in PREPARED_HASHES.items():
        need(receipt["artifacts"][name]==d,"Prepared reference differs: "+name)
    for name,d in receipt["artifacts"].items():
        p=prepared/name
        need(p.resolve().is_relative_to(prepared) and p.is_file() and not p.is_symlink()
             and sha(p)==d,"Prepared artifact changed: "+name)
    need((prior/"atelier-image.id").read_text().strip()==IMAGE,"Retained image identity mismatch")
    image=subprocess.check_output(["docker","image","inspect",IMAGE,"--format","{{.Id}}"],text=True,timeout=30).strip()
    need(image==IMAGE,"Qualified image unavailable")
    launcher=prior/"run-isolated.sh"
    need(launcher.is_file() and not launcher.is_symlink(),"Missing qualified launcher")
    launch=launcher.read_text()
    for invariant in ("--network=none","--read-only","--user=1000:1000","--cap-drop=ALL",
                      "--security-opt=no-new-privileges","--pull=never","--memory=3g",
                      "timeout --kill-after=12s 240s"):
        need(invariant in launch,"Missing launcher isolation setting: "+invariant)
    # The launcher changes directory relative to itself. Do not edit the AWS job.
    target=Path(tempfile.mkdtemp(prefix="fp060-psychology-preview-",dir=ROOT.parent))
    print("FP-060 PSYCHOLOGY PREVIEW EVIDENCE:",target,flush=True)
    job=target/"job"
    job.mkdir()
    for name in ("tools","schemas","remotion-composer"):
        safe_copy(prior/"job"/name,job/name)
    for rel,d in UPSTREAM_BLOBS.items():
        need(blob(job/rel)==d,"Upstream source differs from pinned revision: "+rel)
    if full:
        # Extend only the output round roster in the copied launcher.
        # All existing Docker arguments, deadlines and limits remain intact.
        old='case $round in 1|2|3) ;; *) printf \'Round must be 1, 2 or 3\\n\' >&2; exit 64 ;; esac'
        new=old.replace("1|2|3)", "1|2|3|4)").replace("1, 2 or 3", "1, 2, 3 or 4")
        need(launch.count(old)==1,"Unexpected retained launcher round contract")
        (target/"run-isolated.sh").write_text(launch.replace(old,new),encoding="utf-8")
    else:
        shutil.copyfile(launcher,target/"run-isolated.sh")
    shutil.copyfile(prior/"atelier-image.id",target/"atelier-image.id")
    scripts=job/"scripts"
    scripts.mkdir()
    shutil.copyfile(Path(__file__),scripts/"psychology-preview.py")
    (scripts/"run-phase.sh").write_text(
        '#!/bin/bash\nset -euo pipefail\ncd /work\n'
        'python3 -B scripts/psychology-preview.py --worker "$1" >&2\n'
        'cd /work/results\ntar --format ustar -cf - *\n',
        encoding="utf-8")
    project=job/"projects"/SLUG
    project.mkdir(parents=True)
    for sub in ("artifacts","public","renders"):
        (project/sub).mkdir()
    for name in ("Composition.tsx","art-direction.md","story.json"):
        shutil.copyfile(prepared/"project"/name,project/name)
    original_composition_sha=sha(project/"Composition.tsx")
    if revise_opening or full:
        expected_blob=FULL_REVISION_BLOB if full else OPENING_REVISION_BLOB
        revision=ROOT/"experiments/atelier/psychology/Composition.tsx"
        need(revision.is_file() and not revision.is_symlink() and blob(revision)==expected_blob,
             "Unexpected opening revision source")
        shutil.copyfile(revision,project/"Composition.tsx")
        need(blob(project/"Composition.tsx")==expected_blob,"Revision copy mismatch")
    composition_sha=sha(project/"Composition.tsx")
    artifacts=project/"artifacts"
    for name in ("props.json","opening-props.json","cues.json","captions.srt","research_brief.json","asset-receipts.json","narration.txt"):
        shutil.copyfile(prepared/"project/artifacts"/name,artifacts/name)
    if revise_opening or full:
        receipts=read(artifacts/"asset-receipts.json")
        need(len(receipts)==1 and receipts[0]["sha256"]==original_composition_sha,
             "Unexpected original artwork receipt")
        receipts[0]["originalSha256"]=original_composition_sha
        receipts[0]["sha256"]=composition_sha
        (artifacts/"asset-receipts.json").write_text(json.dumps(receipts,indent=2)+"\n",encoding="utf-8")
    plan=read(project/"story.json")
    props=read(artifacts/"props.json")
    core["validate_cues"](props["cues"],plan)
    types=("character_scene","character_scene","character_scene","animation","diagram","animation","character_scene","character_scene")
    scene_plan={"version":"1.0","scenes":[
        {"id":s["id"],"type":types[i],"description":s["visual"],
         "start_seconds":props["cues"][2*i]["startFrame"]/30,
         "end_seconds":props["cues"][2*i+1]["endFrame"]/30}
        for i,s in enumerate(plan["scenes"])]}
    write(artifacts/"scene_plan.json",scene_plan)
    root=f"/work/projects/{SLUG}"
    edit={"version":"1.0","cuts":[{"id":"arrival","source":f"{root}/Composition.tsx",
          "in_seconds":0,"out_seconds":239/30}],"renderer_family":"animation-first",
          "render_runtime":"remotion","composition_mode":"atelier",
          "bespoke":{"entry":f"{root}/index.tsx","composition_id":COMP,
                     "art_direction":f"{root}/art-direction.md",
                     "props_path":f"{root}/artifacts/opening-props.json",
                     "public_dir":f"{root}/public","scale":1,"crf":18,"concurrency":2},
          "metadata":{"target_duration_seconds":239/30,"proposal_render_runtime":"remotion"}}
    write(artifacts/"edit_decisions.json",edit)
    # Standard upstream scaffold engine plumbing only; all art is our original composition.
    (project/"index.tsx").write_text('import {registerRoot} from "remotion";\nimport {Root} from "./Root";\nregisterRoot(Root);\n')
    (project/"Root.tsx").write_text('import React from "react";\nimport {Composition} from "remotion";\n'
        'import {Scene,calculateMetadata} from "./Composition";\n'
        'import type {SceneProps} from "./Composition";\n'
        'export const Root=()=> <Composition id="PsychologyAtelier" component={Scene} '
        'durationInFrames={239} fps={30} width={1920} height={1080} '
        'defaultProps={{frames:239,fps:30,cues:[]} as SceneProps} calculateMetadata={calculateMetadata}/>;\n')
    if full:
        render_full(target,prepared,receipt_sha,props,edit,artifacts,composition_sha,core)
        return
    phases=("canary","render") if revise_opening else ("canary","snapshots","render")
    for phase in phases:
        print("Atelier phase:",phase,flush=True)
        cmd=["bash",str(target/"run-isolated.sh"),phase]
        if phase!="canary":
            cmd.append("1")
        try:
            subprocess.run(cmd,check=True,timeout=310)
        except Exception:
            log=target/"round-1"/f"{phase}.log"
            if log.is_file():
                print(log.read_text(errors="replace")[-12000:],file=sys.stderr)
            raise
        if phase=="snapshots":
            extract(target/"round-1/snapshots.tar",target/"snapshots",
                    {s+".png" for s in SCENES}|{"snapshots.json"})
            print("Eight storyboard stills retained:",target/"snapshots",flush=True)
        if phase=="render":
            extract(target/"round-1/render.tar",target/"opening",
                    {"opening-silent.mp4","upstream-tool-result.json"})
    review_dir=core["review"](prepared,receipt_sha,target/"opening/opening-silent.mp4",True)
    write(target/"preview-report.json",{"scope":"private revised opening" if revise_opening else "private opening and representative stills",
          "originalCompositionSha256":original_composition_sha,"renderedCompositionSha256":composition_sha,
          "openingRevision":revise_opening,"openingRevisionBlob":OPENING_REVISION_BLOB if revise_opening else None,
          "stagedAssetReceiptsSha256":sha(artifacts/"asset-receipts.json"),
          "preparationSha256":receipt_sha,"imageId":IMAGE,"upstreamBlobs":UPSTREAM_BLOBS,
          "frames":239,"fullDocumentaryFrames":2100,"newSpeechRequests":0,
          "newLocalLLMRequests":0,"hostedModelRequests":0,"creativeApproval":False,
          "rightsApproval":False,"publicationAllowed":False,
          "fullRenderAllowed":False,"status":"OPENING_TECHNICAL_PASS_CREATIVE_HOLD",
          "reviewDirectory":str(review_dir),"reviewSha256":sha(review_dir/"review.json"),
          "artifacts":{str(p.relative_to(target)):sha(p) for sub in (("opening",) if revise_opening else ("snapshots","opening"))
                       for p in (target/sub).iterdir() if p.is_file()}})
    print("FP-060 PSYCHOLOGY OPENING PREVIEW COMPLETE:",target,flush=True)


def render_full(target,prepared,receipt_sha,props,edit,artifacts,composition_sha,core):
    """Render four consecutive two-scene ranges with the same global frame clock.

    Reuse the qualified 240-second per-job execution limit, no extra privileges.
    Persist each segment receipt before starting the next. No implicit retries.
    """
    from framepilot_video.runtime import RenderSpec, verify_video, run, sha
    boundaries=[props["cues"][i]["startFrame"] for i in range(0,16,4)]+[2100]
    need(boundaries[0]==0 and all(0<b-a<=720 for a,b in zip(boundaries,boundaries[1:])),
         "Unexpected segment partition")
    subprocess.run(["bash",str(target/"run-isolated.sh"),"canary"],check=True,timeout=310)
    segments=[]
    for i,(start,end) in enumerate(zip(boundaries,boundaries[1:]),1):
        segment={"frames":end-start,"fps":30,"cues":props["cues"],"frameOffset":start}
        (artifacts/"segment-props.json").write_text(json.dumps(segment,indent=2)+"\n",encoding="utf-8")
        edit["cuts"][0].update(id=f"segment-{i}",in_seconds=0,out_seconds=(end-start)/30)
        edit["bespoke"]["props_path"]=f"/work/projects/{SLUG}/artifacts/segment-props.json"
        edit["metadata"]["target_duration_seconds"]=(end-start)/30
        (artifacts/"edit_decisions.json").write_text(json.dumps(edit,indent=2)+"\n",encoding="utf-8")
        print(f"Atelier segment {i}/4: frames {start}..{end-1}",flush=True)
        try:
            subprocess.run(["bash",str(target/"run-isolated.sh"),"render",str(i)],
                           check=True,timeout=310)
        except Exception:
            log=target/f"round-{i}/render.log"
            if log.is_file():
                print(log.read_text(errors="replace")[-12000:],file=sys.stderr)
            raise
        folder=target/f"segment-{i:02d}"
        extract(target/f"round-{i}/render.tar",folder,{"opening-silent.mp4","upstream-tool-result.json"})
        video=folder/"opening-silent.mp4"
        media=verify_video(video,RenderSpec(1920,1080,end-start),False)
        shutil.copyfile(artifacts/"segment-props.json",folder/"props.json")
        shutil.copyfile(artifacts/"edit_decisions.json",folder/"edit_decisions.json")
        record={"startFrame":start,"endFrame":end,"frames":end-start,"media":media,
                "videoSha256":sha(video),"propsSha256":sha(folder/"props.json"),
                "editSha256":sha(folder/"edit_decisions.json"),
                "upstreamResultSha256":sha(folder/"upstream-tool-result.json")}
        write(folder/"segment-report.json",record)
        segments.append((video,record))
        print(f"Segment {i}: {end-start} exact frames verified",flush=True)
    # Decode each range once and join in frame order. Force timestamps from the
    # integer frame index, not MP4 duration rounding at segment boundaries.
    silent=target/"documentary-silent.mp4"
    inputs=[]
    filters=[]
    for i,(video,record) in enumerate(segments):
        need(sha(video)==record["videoSha256"],"Segment changed before assembly")
        inputs.extend(["-i",video])
        filters.append(f"[{i}:v]trim=end_frame={record['frames']},setpts=PTS-STARTPTS[v{i}]")
    filters.append("".join(f"[v{i}]" for i in range(len(segments)))+
                   f"concat=n={len(segments)}:v=1:a=0,settb=1/30,setpts=N[out]")
    run(["ffmpeg","-nostdin","-v","error","-xerror","-n",*inputs,
         "-filter_complex",";".join(filters),"-map","[out]","-an","-c:v","libx264",
         "-preset","fast","-crf","18","-pix_fmt","yuv420p","-r","30",
         "-fps_mode","cfr","-video_track_timescale","15360",silent],timeout=600)
    verify_video(silent,RenderSpec(1920,1080,2100),False)
    reviewed=core["review"](prepared,receipt_sha,silent,False)
    mastered=core["master"](prepared,receipt_sha,reviewed,sha(reviewed/"review.json"))
    write(target/"full-report.json",{
        "scope":"private authored psychology documentary","preparationSha256":receipt_sha,
        "compositionBlob":FULL_REVISION_BLOB,"compositionSha256":composition_sha,
        "assetReceiptsSha256":sha(artifacts/"asset-receipts.json"),
        "imageId":IMAGE,"upstreamBlobs":UPSTREAM_BLOBS,"frames":2100,"durationSeconds":70,
        "segments":[r for _,r in segments],"silentSha256":sha(silent),
        "reviewDirectory":str(reviewed),"reviewSha256":sha(reviewed/"review.json"),
        "masterDirectory":str(mastered),"masterReportSha256":sha(mastered/"master-report.json"),
        "newSpeechRequests":0,"newLocalLLMRequests":0,"hostedModelRequests":0,
        "creativeApproval":False,"rightsApproval":False,"publicationAllowed":False,
        "status":"MASTERED_PRIVATE_REVIEW_HOLD"})
    print("FP-060 PSYCHOLOGY FULL PRIVATE REVIEW:",target,flush=True)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--worker",choices=("snapshots","render"))
    parser.add_argument("--prepared",type=Path)
    parser.add_argument("--prior-atelier",type=Path)
    parser.add_argument("--private-review-preview",action="store_true")
    parser.add_argument("--full-private-render",action="store_true")
    parser.add_argument("--revise-opening",action="store_true",help="Render only the pinned reviewed-source revision; reuse exact speech")
    args=parser.parse_args()
    os.umask(0o077)
    if args.worker:
        worker(args.worker)
    else:
        need(args.private_review_preview and args.prepared and args.prior_atelier,"Explicit private review inputs required")
        need(not (args.revise_opening and args.full_private_render),"Choose one rendering mode")
        host(args.prepared.resolve(strict=True),args.prior_atelier.resolve(strict=True),args.revise_opening,args.full_private_render)


if __name__=="__main__":
    main()
