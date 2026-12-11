#!/usr/bin/env python3
"""Stage and verify an authored psychology film for the retained Atelier runtime.

No agent, upstream execution, model calls, installation or deployment. Local
Kokoro is invoked only by explicit prepare. Rendered video is imported only
after the selected exact measured frame range has passed verification.
"""
import argparse
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "packages/video/python"))
from framepilot_video.narration import synthesize_captions
from framepilot_video.mastering import measure_loudness, normalize_master, video_stream_hash
from framepilot_video.runtime import (
    RenderSpec, checked_json, decoded_audio_sha, probe, require, run, sha, verify_video, write_json,
)

SOURCE = ROOT / "experiments/atelier/psychology"
SLUG = "fp060-psychology-atelier"
UPSTREAM = "d56b9ab8d55af571f53b13f74257dd8e2929bc74"
SCENES = ("arrival", "discomfort", "relief", "future", "loop", "small", "plan", "return")


def story():
    plan = json.loads((SOURCE / "story.json").read_text())
    require(plan["version"] == 1 and tuple(s["id"] for s in plan["scenes"]) == SCENES,
            "Unexpected authored story roster")
    require(all(plan[key] is False for key in ("editorialApproval", "rightsApproval", "publicationAllowed")),
            "Private story only")
    ids = {s["id"] for s in plan["sources"]}
    require(len(ids) == len(plan["sources"]) == 4, "Unexpected research references")
    require(all(len(s["captions"]) == 2 and set(s["sources"]) <= ids
                and all(0 < len(c) <= 180 and c == c.strip() and "\n" not in c for c in s["captions"])
                for s in plan["scenes"]), "Invalid reviewed cue roster")
    return plan


def validate_cues(cues, plan):
    captions = [c for scene in plan["scenes"] for c in scene["captions"]]
    require(len(cues) == len(captions) == 16, "Measured cue roster mismatch")
    offset = 0
    for i, (cue, caption) in enumerate(zip(cues, captions)):
        require(cue["beat"] == i and cue["caption"] == caption and cue["startFrame"] == offset,
                "Cue identity, caption or timeline mismatch")
        end = cue["endFrame"]
        require(type(end) is int and 75 <= end - offset <= 360
                and cue["speechStartSample"] == offset * 800 + 4800
                and cue["speechEndSample"] == cue["speechStartSample"] + cue["speechSamples"]
                and 0 < cue["speechSamples"] and cue["speechEndSample"] <= end * 800 - 8400,
                "Invalid measured cue bounds")
        offset = end
    require(1800 <= offset <= 2700, "Measured duration outside 60–90 seconds; review script, do not stretch speech")
    return offset


def prepare():
    plan = story()
    dest = Path(tempfile.mkdtemp(prefix="fp060-psychology-atelier-", dir=ROOT / "tmp"))
    print("FP-060 PSYCHOLOGY EVIDENCE:", dest, flush=True)
    speech = dest / "speech"
    speech.mkdir()
    project = dest / "project"
    project.mkdir()
    artifacts = project / "artifacts"
    artifacts.mkdir()
    (project / "public").mkdir()
    (project / "renders").mkdir()
    for name in ("Composition.tsx", "art-direction.md", "story.json"):
        shutil.copyfile(SOURCE / name, project / name)
        require(sha(SOURCE/name) == sha(project/name), "Authored source changed")
    beats = [{"caption": c} for scene in plan["scenes"] for c in scene["captions"]]
    _, report = synthesize_captions(beats, speech, project/"story.json")
    cues = report["beats"]
    frames = validate_cues(cues, plan)
    require(report["frames"] == frames and report["target60To90Seconds"], "Narration receipt mismatch")
    require(sha(speech/"timing.json") == report["timingSha256"]
            and sha(speech/"captions.srt") == report["captionsSha256"]
            and sha(speech/"narration.m4a") == report["audioSha256"], "Speech artifact mismatch")
    shutil.copyfile(speech/"captions.srt", artifacts/"captions.srt")
    shutil.copyfile(speech/"timing.json", artifacts/"cues.json")
    write_json(artifacts/"props.json", {"fps":30, "frames":frames, "cues":cues})
    write_json(artifacts/"opening-props.json", {"fps":30, "frames":cues[1]["endFrame"], "cues":cues})
    # This is the data consumed by the upstream snapshot utility; the full
    # OpenMontage artifact schema validation is a separate execution gate.
    write_json(artifacts/"scene_plan.json", {"scenes":[
        {"id":s["id"], "title":s["title"], "visual":s["visual"],
         "start_seconds":cues[2*i]["startFrame"]/30,
         "end_seconds":cues[2*i+1]["endFrame"]/30}
        for i,s in enumerate(plan["scenes"])]})
    write_json(artifacts/"research_brief.json", {"title":plan["title"], "sources":plan["sources"]})
    write_json(artifacts/"asset-receipts.json", [{
        "type":"original project-local vector illustration", "source":"Composition.tsx",
        "sha256":sha(project/"Composition.tsx"), "externalArtwork":False, "rightsApproval":False,
        "publicationAllowed":False
    }])
    (artifacts/"narration.txt").write_text("\n".join(b["caption"] for b in beats)+"\n", encoding="utf-8")
    opening_frames = cues[1]["endFrame"]
    opening_audio = speech/"opening.m4a"
    run(["ffmpeg","-nostdin","-v","error","-xerror","-n","-i",speech/"narration.wav",
         "-af",f"atrim=end_sample={opening_frames*800},asetpts=N/SR/TB",
         "-c:a","aac","-b:a","96k","-ar","24000","-ac","1","-movflags","+faststart",opening_audio])
    files = [p for p in dest.rglob("*") if p.is_file()]
    write_json(dest/"preparation.json", {
        "scope":"private authored psychology Atelier pilot", "upstreamRevision":UPSTREAM,
        "authoring":"ChatGPT assisted, original project-specific source; not autonomous generation",
        "frames":frames, "durationSeconds":frames/30, "openingFrames":opening_frames,
        "speechRequests":16, "localLLMRequests":0, "hostedModelRequests":0,
        "externalArtwork":False, "creativeApproval":False, "rightsApproval":False,
        "publicationAllowed":False, "status":"MEASURED_INPUTS_READY_RENDER_PENDING",
        "artifacts":{str(p.relative_to(dest)):sha(p) for p in files}
    })
    print(json.dumps({"frames":frames,"durationSeconds":frames/30,"openingFrames":opening_frames,
                      "sceneCount":8,"cueCount":16,"target":str(dest)},indent=2))


def review(directory, receipt_sha, silent, opening):
    receipt,_ = checked_json(directory,"preparation.json",receipt_sha)
    require(receipt["scope"] == "private authored psychology Atelier pilot"
            and receipt["upstreamRevision"] == UPSTREAM and receipt["publicationAllowed"] is False,
            "Unexpected preparation receipt")
    for name,digest in receipt["artifacts"].items():
        path = directory/name
        require(path.resolve().is_relative_to(directory) and path.is_file()
                and not path.is_symlink() and sha(path)==digest,"Preparation artifact changed: "+name)
    plan = json.loads((directory/"project/story.json").read_text())
    cues = json.loads((directory/"speech/timing.json").read_text())
    frames = validate_cues(cues,plan)
    require(frames==receipt["frames"],"Preparation frame count differs")
    if opening:
        frames=cues[1]["endFrame"]
    spec=RenderSpec(1920,1080,frames)
    require(silent.is_file() and not silent.is_symlink() and silent.stat().st_size<=512*1024**2,
            "Invalid bounded candidate video")
    streams=probe(silent)["streams"]
    require(len(streams)==1 and streams[0]["codec_type"]=="video","Require a silent single-stream source")
    verify_video(silent,spec,False)
    audio=directory/"speech"/("opening.m4a" if opening else "narration.m4a")
    target=Path(tempfile.mkdtemp(prefix="fp060-psychology-review-",dir=ROOT/"tmp"))
    final=target/"candidate.mp4"
    source_hash=sha(silent)
    run(["ffmpeg","-nostdin","-v","error","-xerror","-n","-i",silent,"-i",audio,
         "-map","0:v:0","-map","1:a:0","-c","copy","-movflags","+faststart",final],timeout=600)
    media=verify_video(final,spec,True)
    require(sha(silent)==source_hash and decoded_audio_sha(final)==decoded_audio_sha(audio),
            "Candidate or original narration changed")
    run(["ffmpeg","-nostdin","-v","error","-xerror","-i",final,"-f","null","-"],timeout=600)
    if opening:
        from framepilot_video.narration import timestamp
        (target/"captions.srt").write_text("\n\n".join(
            f"{i+1}\n{timestamp(c['startFrame'])} --> {timestamp(c['endFrame'])}\n{c['caption']}"
            for i,c in enumerate(cues[:2]))+"\n",encoding="utf-8")
    else:
        shutil.copyfile(directory/"speech/captions.srt",target/"captions.srt")
    write_json(target/"review.json",{
        "scope":"private psychology opening" if opening else "private psychology documentary",
        "preparationSha256":receipt_sha,"silentSha256":source_hash,"videoSha256":sha(final),
        "captionsSha256":sha(target/"captions.srt"),"decodedAudioSha256":decoded_audio_sha(final),
        "media":media,"loudness":measure_loudness(final),"creativeApproval":False,
        "rightsApproval":False,"publicationAllowed":False,"status":"TECHNICAL_PASS_CREATIVE_HOLD"
    })
    print("FP-060 PSYCHOLOGY REVIEW:",target,flush=True)
    return target


def master(directory, receipt_sha, reviewed, review_sha):
    """Master exact retained speech/video from a technically verified private review."""
    preparation,_ = checked_json(directory,"preparation.json",receipt_sha)
    report,_ = checked_json(reviewed,"review.json",review_sha)
    require(preparation["scope"]=="private authored psychology Atelier pilot"
            and report["preparationSha256"]==receipt_sha
            and report["status"]=="TECHNICAL_PASS_CREATIVE_HOLD"
            and report["publicationAllowed"] is False
            and preparation["publicationAllowed"] is False,"Unexpected private review")
    for name,digest in preparation["artifacts"].items():
        path=directory/name
        require(path.resolve().is_relative_to(directory) and path.is_file()
                and not path.is_symlink() and sha(path)==digest,"Preparation artifact changed: "+name)
    plan=json.loads((directory/"project/story.json").read_text())
    cues=json.loads((directory/"speech/timing.json").read_text())
    frames=validate_cues(cues,plan)
    require(frames==preparation["frames"],"Preparation frame count differs")
    opening=report["scope"]=="private psychology opening"
    require(opening or report["scope"]=="private psychology documentary","Invalid review scope")
    if opening:
        frames=cues[1]["endFrame"]
        cues=cues[:2]
    base=reviewed/"candidate.mp4"
    caption_file=reviewed/"captions.srt"
    require(base.is_file() and not base.is_symlink() and sha(base)==report["videoSha256"]
            and caption_file.is_file() and not caption_file.is_symlink()
            and sha(caption_file)==report["captionsSha256"],"Review artifact mismatch")
    verify_video(base,RenderSpec(1920,1080,frames),True)
    audio=directory/"speech"/("opening.m4a" if opening else "narration.m4a")
    require(decoded_audio_sha(base)==decoded_audio_sha(audio)==report["decodedAudioSha256"],
            "Retained narration mismatch")
    target=Path(tempfile.mkdtemp(prefix="fp060-psychology-master-",dir=ROOT/"tmp"))
    print("FP-060 PSYCHOLOGY MASTER EVIDENCE:",target,flush=True)
    final,media,actual_frames,loudness=normalize_master(target,base,[{
        "frames":frames,"narration":{"beats":cues}
    }])
    require(actual_frames==frames and sha(target/"captions.srt")==sha(caption_file),
            "Master changed caption timing")
    write_json(target/"master-report.json",{
        "scope":report["scope"]+" audio master","sourceReviewSha256":review_sha,
        "preparationSha256":receipt_sha,"sourceVideoSha256":sha(base),
        "videoSha256":sha(final),"videoStreamHash":video_stream_hash(final),
        "captionsSha256":sha(target/"captions.srt"),"media":media,"loudness":loudness,
        "newSpeechRequests":0,"newLocalLLMRequests":0,"hostedModelRequests":0,
        "creativeApproval":False,"rightsApproval":False,"publicationAllowed":False,
        "status":"MASTERED_PRIVATE_REVIEW_HOLD"
    })
    print("FP-060 PSYCHOLOGY MASTER COMPLETE:",target,flush=True)
    return target


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--private-review-preview",action="store_true",required=True)
    sub=parser.add_subparsers(dest="action",required=True)
    sub.add_parser("prepare")
    verify=sub.add_parser("review")
    verify.add_argument("--directory",type=Path,required=True)
    verify.add_argument("--preparation-sha256",required=True)
    verify.add_argument("--silent",type=Path,required=True)
    verify.add_argument("--opening",action="store_true")
    mastering=sub.add_parser("master")
    mastering.add_argument("--directory",type=Path,required=True)
    mastering.add_argument("--preparation-sha256",required=True)
    mastering.add_argument("--reviewed",type=Path,required=True)
    mastering.add_argument("--review-sha256",required=True)
    args=parser.parse_args()
    os.umask(0o077)
    if args.action=="prepare":
        prepare()
    elif args.action=="review":
        review(args.directory.resolve(strict=True),args.preparation_sha256,args.silent,args.opening)
    else:
        master(args.directory.resolve(strict=True),args.preparation_sha256,
               args.reviewed.resolve(strict=True),args.review_sha256)


if __name__=="__main__":
    main()
