#!/usr/bin/env python3
"""Compare the retained source-backed opening with Manim, identical audio.

A bounded private rendering benchmark, not a new general-purpose engine.
No LLM/TTS calls, generated technology artwork or publication.
"""
import argparse
import importlib.metadata
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time

from architecture_patterns import KUBERNETES_ID, pattern_by_id
from aws_plan_preview import stage_assets
from cold_open_preview import read_revision, speech_plan
from full_documentary_preview import PLAN_SHA, verify_opening, verify_master
from index_official_assets import validate_import
from local_ai_architecture import write_json
from render_adapter import ROOT, RenderSpec, require, run, sha, verify_video, decoded_audio_sha
from source_backed_documentary import ASSET_SHA, MANIFEST_SHA, pinned_file, verify_cues, audio_stream_hash

FRAMES=951
BASELINE_NAME="fp060-source-backed-documentary-w11961s4"
BASELINE_VIDEO_SHA="607627dbe609d0cf64da72d3610ed4cf3affc2d215dfbce4222af01dac6ef6ee"
MANIM_VERSION="0.22.1"
CAIROSVG_VERSION="2.9.1"


def motion_stats(raw,width=320,height=180,threshold=.25):
    """Same full-frame difference diagnostic, plus content-area diagnostic."""
    import numpy as np
    require(len(raw)%(width*height*3)==0 and len(raw)>=2*width*height*3,"Invalid RGB sample sequence")
    frames=np.frombuffer(raw,dtype=np.uint8).reshape(-1,height,width,3)
    def assess(value):
        diff=np.abs(value[1:].astype(np.int16)-value[:-1].astype(np.int16)).mean(axis=(1,2,3))
        static=diff<threshold
        longest=streak=0
        for match in static:
            streak=streak+1 if match else 0
            longest=max(longest,streak)
        return {"samples":len(value),"nearStaticPercent":round(float(static.mean()*100),2),
                "longestNearStaticSeconds":round(longest/5,2),
                "meanAbsoluteRgbDifference":round(float(diff.mean()),4)}
    return {"sampleFps":5,"pixelDifferenceThreshold":threshold,
            "fullFrame":assess(frames),"contentArea":assess(frames[:,height//5:height*4//5])}


def measure(path):
    data=run(["ffmpeg","-nostdin","-v","error","-xerror","-i",path,"-map","0:v:0",
              "-vf","fps=5,scale=320:180","-pix_fmt","rgb24","-f","rawvideo","-"],capture=True,timeout=300)
    return motion_stats(data)


def mux(visual,audio,target):
    run(["ffmpeg","-nostdin","-v","error","-xerror","-n","-i",visual,"-i",audio,
         "-map","0:v:0","-map","1:a:0","-c","copy","-movflags","+faststart",target])
    verify_master(target,FRAMES)
    require(audio_stream_hash(target)==audio_stream_hash(audio) and decoded_audio_sha(target)==decoded_audio_sha(audio),
            "Comparison audio differs")


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--import-dir",required=True,type=Path)
    parser.add_argument("--revision-dir",required=True,type=Path)
    parser.add_argument("--opening-dir",required=True,type=Path)
    parser.add_argument("--baseline-dir",required=True,type=Path)
    parser.add_argument("--private-review-preview",required=True,action="store_true")
    args=parser.parse_args()
    os.umask(0o077)
    tmp=(ROOT/"tmp").resolve(strict=True)
    require(shutil.disk_usage(tmp).free>=10*1024**3,"At least 10 GiB free required")
    require(importlib.metadata.version("manim")==MANIM_VERSION
            and importlib.metadata.version("cairosvg")==CAIROSVG_VERSION,"Unexpected alternative renderer versions")
    import cairosvg
    source=args.import_dir.resolve(strict=True)
    pinned_file(source/"manifest.json",MANIFEST_SHA)
    plan,receipt=read_revision(args.revision_dir.resolve(strict=True))
    require(receipt["planSha256"]==PLAN_SHA,"Retained script changed")
    _,opening=verify_opening(args.opening_dir.resolve(strict=True),plan)
    speech,mapping=speech_plan(plan)
    narration=opening["narration"]
    shots=verify_cues(speech,narration,mapping)
    require(narration["frames"]==FRAMES,"Opening duration changed")
    baseline=args.baseline_dir.resolve(strict=True)
    require(baseline.parent==tmp and baseline.name==BASELINE_NAME,"Unexpected comparison baseline")
    source_video=pinned_file(baseline/"documentary.mp4",BASELINE_VIDEO_SHA)
    target=Path(tempfile.mkdtemp(prefix="fp060-manim-motion-",dir=tmp))
    print("Manim benchmark evidence:",target,flush=True)
    manifest=validate_import(source)
    receipts=stage_assets(pattern_by_id(KUBERNETES_ID),target,source,manifest)
    require({r["concept"]:r["sha256"] for r in receipts}==ASSET_SHA
            and all(r["selectionStatus"]=="HOLD" and r["rightsApproval"] is False for r in receipts),
            "Artwork receipt mismatch")
    artwork=target/"artwork"
    artwork.mkdir(mode=0o700)
    raster=[]
    for concept,digest in ASSET_SHA.items():
        name=concept.replace(":","-")
        svg=pinned_file(target/"icons"/(name+".svg"),digest)
        png=artwork/(name+".png")
        cairosvg.svg2png(bytestring=svg.read_bytes(),write_to=str(png),output_width=600,output_height=600)
        raster.append({"concept":concept,"svgSha256":digest,"pngSha256":sha(png)})
    write_json(target/"asset-receipts.json",receipts)
    write_json(target/"raster-receipts.json",raster)
    write_json(target/"motion-plan.json",{"frames":FRAMES,"shots":shots,"cues":narration["beats"]})
    # The alternative scene is trusted repository source. All inputs are
    # fingerprint-checked above. No model code is run.
    scene=Path(__file__).with_name("manim_reference_scene.py").resolve(strict=True)
    shutil.copyfile(scene,target/scene.name)
    start=time.monotonic()
    run([sys.executable,"-m","manim","render","--renderer","cairo","--format","mp4",
         "--resolution","1920,1080","--fps","30","--disable_caching",
         "--video-codec","libx264","--pixel-format","yuv420p",
         "--media_dir",target/"media","-o","motion-reference",target/scene.name,"MotionReference"],
        cwd=target,timeout=900)
    elapsed=round(time.monotonic()-start,3)
    files=list((target/"media").rglob("motion-reference.mp4"))
    require(len(files)==1,"Unexpected Manim output roster")
    silent=files[0]
    spec=RenderSpec(1920,1080,FRAMES)
    verify_video(silent,spec,False)
    # Both comparison clips use one identical audio excerpt. This excerpt is
    # encoded once, rather than claiming the full-master AAC packets are exact.
    audio=target/"comparison-audio.m4a"
    run(["ffmpeg","-nostdin","-v","error","-xerror","-n","-i",source_video,
         "-map","0:a:0","-af",f"atrim=end_sample={FRAMES*1600},asetpts=N/SR/TB",
         "-c:a","aac","-b:a","160k","-ar","48000","-ac","1",audio])
    original_silent=target/"baseline-opening-silent.mp4"
    run(["ffmpeg","-nostdin","-v","error","-xerror","-n","-i",source_video,
         "-map","0:v:0","-frames:v",str(FRAMES),"-an","-c:v","libx264","-preset","fast",
         "-crf","18","-pix_fmt","yuv420p","-r","30",original_silent])
    verify_video(original_silent,spec,False)
    before=target/"hyperframes-opening.mp4"
    after=target/"manim-opening.mp4"
    mux(original_silent,audio,before)
    mux(silent,audio,after)
    require(decoded_audio_sha(before)==decoded_audio_sha(after),"Comparison narration differs")
    comparison={"hyperframes":measure(before),"manim":measure(after)}
    write_json(target/"comparison.json",comparison)
    write_json(target/"summary.json",{
        "scope":"private alternative motion-engine benchmark",
        "frames":FRAMES,"durationSeconds":FRAMES/30,
        "baselineVideoSha256":BASELINE_VIDEO_SHA,"revisionPlanSha256":PLAN_SHA,
        "referenceSourceSha256":sha(scene),"motionPlanSha256":sha(target/"motion-plan.json"),
        "assetReceiptsSha256":sha(target/"asset-receipts.json"),
        "rasterReceiptsSha256":sha(target/"raster-receipts.json"),
        "hyperframesVideoSha256":sha(before),"manimVideoSha256":sha(after),
        "comparisonAudioSha256":sha(audio),"encodedAudioStreamHash":audio_stream_hash(after),
        "decodedAudioSha256":decoded_audio_sha(after),"manimRenderSeconds":elapsed,
        "versions":{"manim":MANIM_VERSION,"cairosvg":CAIROSVG_VERSION},
        "comparison":comparison,"newLocalLLMRequests":0,"hostedModelRequests":0,
        "newSpeechChunks":0,"generatedObjectArtwork":False,"publicationAllowed":False,
        "editorialApproval":False,"rightsApproval":False})
    print("FP-060 MANIM MOTION COMPARISON:",target,flush=True)


if __name__=="__main__":
    main()
