#!/usr/bin/env python3
"""Re-render the exact finalized pilot with source-backed technical symbols.

No new LLM, speech synthesis, generated artwork, audio encoding, or publication.
The old authored visual baseline remains unchanged. This pilot uses a bounded,
trusted data-only scene roster; it does not yet accept arbitrary AI scenes.
"""
import argparse
import os
from pathlib import Path
import shutil
import tempfile

from architecture_patterns import KUBERNETES_ID, pattern_by_id
from aws_plan_preview import stage_assets
from cold_open_preview import read_revision, speech_plan, timings
from full_documentary_preview import CHAPTERS, PLAN_SHA, chapter_speech, measure_loudness, loudness_pass, preflight, verify_master, verify_opening
from index_official_assets import validate_import
from local_ai_architecture import write_json
from render_adapter import ROOT, RenderSpec, decoded_audio_sha, require, run, sha, render_reviewed_silent
from reviewed_plan import checked_json
from source_backed_scenes import SCENES, CONCEPTS, composition, validate_scene

BASELINE = "fp060-full-documentary-5o3c_6q0"
BASELINE_SUMMARY_SHA = "da903aef4db6dcc2271c289d5aeb483def81db3ec890b36322adb4c4a06c548f"
MANIFEST_SHA = "bfa787e8cad9f5605057e331b387044dc29e2c5654776e5b7ca589a6ecd767cd"
ASSET_SHA = {
    "generic:client": "be05c34d7226f65aaf896f5e5b02a3e6ee60b3d2bef5cd375ee15b4be1e6779e",
    "kubernetes:pod": "3356f7ca970f811da2b1aa34a0f13e846255378727809ab6629837a842db0a2d",
    "kubernetes:service": "a86fad881253c4d7abbe7413c0efbca2e7dde7e54a55774f79349494bd823990",
}


def pinned_file(path, digest):
    require(path.is_file() and not path.is_symlink() and sha(path)==digest,
            "Missing or changed retained file: "+str(path))
    return path


def verify_cues(speech, narration, mapping):
    cues=narration["beats"]
    require(len(cues)==len(speech["beats"])==6,"Unexpected speech cue roster")
    offset=0
    for i,(cue,beat) in enumerate(zip(cues,speech["beats"])):
        require(cue["beat"]==i and cue["caption"]==beat["caption"] and cue["edge"]==beat["edge"]
                and cue["startFrame"]==offset and type(cue["endFrame"]) is int
                and 75<=cue["endFrame"]-offset<=360,"Retained speech cue mismatch")
        require(cue["speechStartSample"]==offset*800+4800
                and cue["speechSamples"]>0
                and cue["speechEndSample"]-cue["speechStartSample"]==cue["speechSamples"]
                and cue["speechEndSample"]<=cue["endFrame"]*800-8400,"Retained speech sample timing mismatch")
        offset=cue["endFrame"]
    require(offset==narration["frames"],"Retained chapter duration mismatch")
    return timings(narration,mapping)


def load_baseline(baseline, opening, plan):
    require(baseline.parent==(ROOT/"tmp").resolve(strict=True) and baseline.name==BASELINE,
            "Unexpected baseline directory")
    summary,_=checked_json(baseline,"summary.json",BASELINE_SUMMARY_SHA)
    require(summary["revisionPlanSha256"]==PLAN_SHA and summary["frames"]==4955
            and summary["retainedMasterReused"] is True and summary["publicationAllowed"] is False,
            "Unexpected baseline report")
    master=pinned_file(baseline/"documentary.mp4",summary["videoSha256"])
    captions=pinned_file(baseline/"captions.srt",summary["captionsSha256"])
    pinned_file(baseline/"loudness.json",summary["loudnessSha256"])
    verify_master(master,summary["frames"])
    require(loudness_pass(measure_loudness(master)),"Retained master no longer passes loudness")
    _,opening_report=verify_opening(opening,plan)
    reports=[opening_report]
    roster=summary["chapterReports"]
    require([c["chapter"] for c in roster]==list(CHAPTERS),"Unexpected report roster")
    for record in roster:
        chapter=record["chapter"]
        report,_=checked_json(baseline/chapter,"chapter-report.json",record["sha256"])
        require(report["chapter"]==chapter and report["browserCheckExitCode"]==0
                and report["publicationAllowed"] is False,"Unexpected chapter receipt")
        reports.append(report)
    chapters=("coldOpen",)+CHAPTERS
    result=[]
    for i,(chapter,report) in enumerate(zip(chapters,reports)):
        speech,mapping=speech_plan(plan) if i==0 else chapter_speech(plan,chapter)
        narration=report["narration"]
        require(report["frames"]==narration["frames"],"Chapter frame mismatch")
        shots=verify_cues(speech,narration,mapping)
        result.append((chapter,report["frames"],shots,narration["beats"]))
    require(sum(c[1] for c in result)==4955,"Total duration mismatch")
    return summary,master,captions,result


def render_chapters(tools,source,manifest,target,chapters):
    modules,versions=preflight(tools)
    pattern=pattern_by_id(KUBERNETES_ID)
    # Stage once, verify the exact retained original assets, then copy immutable
    # bytes to each independent browser composition. No new download.
    assets=target/"source-artwork"
    assets.mkdir(mode=0o700)
    receipts=stage_assets(pattern,assets,source,manifest)
    require({r["concept"]:r["sha256"] for r in receipts}==ASSET_SHA,
            "Unexpected source artwork roster or bytes")
    require(all(r["rightsApproval"] is False and r["selectionStatus"]=="HOLD" for r in receipts),
            "Unexpected source rights status")
    write_json(target/"asset-receipts.json",receipts)
    for value in SCENES:
        validate_scene(value,CONCEPTS)
    clips=[]; reports=[]
    for i,(chapter,frames,shots,cues) in enumerate(chapters):
        preflight(tools)
        spec=RenderSpec(1920,1080,frames)
        dest=target/chapter
        dest.mkdir(mode=0o700)
        stage=Path(tempfile.mkdtemp(prefix="source-backed-chapter-",dir=tools))
        shutil.copytree(assets/"icons",stage/"icons")
        for concept,digest in ASSET_SHA.items():
            pinned_file(stage/"icons"/(concept.replace(":","-")+".svg"),digest)
        (stage/"index.html").write_text(composition(spec,SCENES[i*3:i*3+3],shots,cues,CONCEPTS),encoding="utf-8")
        shutil.copyfile(modules/"gsap"/"dist"/"gsap.min.js",stage/"gsap.min.js")
        write_json(dest/"scene-plan.json",SCENES[i*3:i*3+3])
        write_json(dest/"timing.json",shots)
        try:
            rendered=render_reviewed_silent(stage,modules/".bin"/"hyperframes",spec,require_browser_pass=True)
        finally:
            for filename in ("index.html","browser-check.log","gsap.min.js"):
                if (stage/filename).is_file():
                    shutil.copyfile(stage/filename,dest/filename)
            shutil.copytree(stage/"icons",dest/"icons")
            print("Chapter evidence:",dest,flush=True)
        clip=dest/"silent.mp4"
        shutil.copyfile(rendered["path"],clip)
        record={"chapter":chapter,"frames":frames,"videoSha256":sha(clip),
                "scenePlanSha256":sha(dest/"scene-plan.json"),
                "compositionSha256":sha(dest/"index.html"),
                "browserCheckLogSha256":sha(dest/"browser-check.log"),
                "browserCheckExitCode":rendered["browserCheckExitCode"],
                "renderSeconds":rendered["renderSeconds"]}
        write_json(dest/"chapter-report.json",record)
        clips.append(clip); reports.append(record)
    return clips,reports,versions


def audio_stream_hash(path):
    return run(["ffmpeg","-nostdin","-v","error","-xerror","-i",path,
                "-map","0:a:0","-c:a","copy","-f","hash","-hash","sha256","-"],
               capture=True,timeout=300).decode().strip()


def combine(target,clips,reports,master):
    require(len(clips)==len(reports)==5,"Unexpected chapter count")
    frames=sum(r["frames"] for r in reports)
    inputs=[]; filters=[]; refs=[]
    for i,(clip,report) in enumerate(zip(clips,reports)):
        inputs.extend(["-i",clip])
        filters.append(f"[{i}:v]trim=end_frame={report['frames']},setpts=PTS-STARTPTS[v{i}]")
        refs.append(f"[v{i}]")
    filters.append("".join(refs)+f"concat=n={len(clips)}:v=1:a=0[v]")
    final=target/"documentary.mp4"
    source_hash=audio_stream_hash(master)
    source_decode=decoded_audio_sha(master)
    run(["ffmpeg","-nostdin","-v","error","-xerror","-n",*inputs,"-i",master,
         "-filter_complex",";".join(filters),"-map","[v]","-map",f"{len(clips)}:a:0",
         "-c:v","libx264","-preset","fast","-crf","18","-pix_fmt","yuv420p","-r","30",
         "-c:a","copy","-movflags","+faststart",final],timeout=1800)
    media=verify_master(final,frames)
    require(audio_stream_hash(final)==source_hash and decoded_audio_sha(final)==source_decode,
            "Original mastered audio changed")
    loudness=measure_loudness(final)
    require(loudness_pass(loudness),"Final loudness check failed")
    return final,media,loudness,source_hash


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tools",required=True,type=Path)
    parser.add_argument("--import-dir",required=True,type=Path)
    parser.add_argument("--revision-dir",required=True,type=Path)
    parser.add_argument("--opening-dir",required=True,type=Path)
    parser.add_argument("--baseline-dir",required=True,type=Path)
    parser.add_argument("--private-source-backed-preview",action="store_true",required=True)
    parser.add_argument("--preflight-only",action="store_true")
    args=parser.parse_args()
    os.umask(0o077)
    tools=args.tools.resolve(strict=True)
    preflight(tools)
    source=args.import_dir.resolve(strict=True)
    pinned_file(source/"manifest.json",MANIFEST_SHA)
    manifest=validate_import(source)
    plan,receipt=read_revision(args.revision_dir.resolve(strict=True))
    require(receipt["planSha256"]==PLAN_SHA and len(plan["shots"])==len(SCENES)==15,"Unexpected documentary plan")
    summary,master,captions,chapters=load_baseline(args.baseline_dir.resolve(strict=True),
                                                     args.opening_dir.resolve(strict=True),plan)
    target=Path(tempfile.mkdtemp(prefix="fp060-source-backed-documentary-",dir=(ROOT/"tmp").resolve(strict=True)))
    print("Source-backed documentary evidence:",target,flush=True)
    if args.preflight_only:
        pattern=pattern_by_id(KUBERNETES_ID)
        receipts=stage_assets(pattern,target,source,manifest)
        require({r["concept"]:r["sha256"] for r in receipts}==ASSET_SHA,"Unexpected source artwork")
        for i,(_,frames,shots,cues) in enumerate(chapters):
            composition(RenderSpec(1920,1080,frames),SCENES[i*3:i*3+3],shots,cues,CONCEPTS)
        write_json(target/"preflight.json",{"assetReceipts":receipts,"shotCount":15,"frames":4955,
                   "newChapterRenders":0,"newSpeechChunks":0,"publicationAllowed":False})
        print("Source-backed documentary preflight passed",flush=True)
        return
    clips,reports,versions=render_chapters(tools,source,manifest,target,chapters)
    preflight(tools)
    final,media,loudness,audio_hash=combine(target,clips,reports,master)
    shutil.copyfile(captions,target/"captions.srt")
    require(sha(target/"captions.srt")==summary["captionsSha256"],"Original captions changed")
    pinned_file(master,summary["videoSha256"])
    write_json(target/"summary.json",{"scope":"private source-backed documentary revision",
               "baselineSummarySha256":BASELINE_SUMMARY_SHA,"baselineVideoSha256":summary["videoSha256"],
               "importManifestSha256":MANIFEST_SHA,"assetReceiptsSha256":sha(target/"asset-receipts.json"),
               "chapterReports":[{"chapter":r["chapter"],"sha256":sha(target/r["chapter"]/"chapter-report.json")} for r in reports],
               "videoSha256":sha(final),"captionsSha256":summary["captionsSha256"],"encodedAudioStreamHash":audio_hash,
               "audioReused":True,"durationSeconds":4955/30,"frames":4955,"shotCount":15,
               "media":media,"loudness":loudness,"toolVersions":versions,
               "newLocalLLMRequests":0,"hostedModelRequests":0,"newSpeechChunks":0,"newChapterRenders":5,
               "generatedObjectArtwork":False,"illustrativeDataLabelled":True,
               "editorialApproval":False,"rightsApproval":False,"publicationAllowed":False})
    print("FP-060 SOURCE-BACKED DOCUMENTARY:",target,flush=True)


if __name__=="__main__":
    main()
