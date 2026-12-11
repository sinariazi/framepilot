#!/usr/bin/env python3
"""Prepare/review fixed-input private visual benchmarks. Never execute candidates."""
import argparse
import json
from pathlib import Path
import shutil
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "packages/video/python"))
from framepilot_video.runtime import (
    ROOT, RenderSpec, attach_original_narration, checked_json, decoded_audio_sha,
    probe, require, run, sha, verify_video, write_json,
)

BASELINE_SHA = "88118aa8510dca696923fee473304bdbd4b55a41d826f35e2a558ab4b69aafcb"
SPEC = RenderSpec(1920, 1080, 300)
CANDIDATES = ("reelforge", "teachme", "openmontage", "anything2explainer", "math-to-manim")
BASELINE_FILES = {
    "manim.mp4": "manimSha256", "hyperframes.mp4": "hyperframesSha256",
    "scene.json": "sceneSha256", "cues.json": "cuesSha256", "captions.srt": "captionsSha256",
}


def check_baseline(directory):
    report, _ = checked_json(directory, "summary.json", BASELINE_SHA)
    require(report["scope"] == "private focused catalog graph comparison"
            and report["frames"] == SPEC.frames and report["slot"] == "invoke"
            and report["publicationAllowed"] is False, "Unexpected benchmark baseline")
    for name, key in BASELINE_FILES.items():
        path = directory / name
        require(path.is_file() and not path.is_symlink() and sha(path) == report[key],
                "Baseline fingerprint differs: " + name)
    for name in ("manim.mp4", "hyperframes.mp4"):
        verify_video(directory / name, SPEC, True)
    a, b = [decoded_audio_sha(directory / name) for name in ("manim.mp4", "hyperframes.mp4")]
    require(a == b, "Baseline narration mismatch")
    # PCM hashes may vary with decoder build. The two files must match each other.
    return report, a


def metrics(path):
    # Exactly the existing five-Hz whole-frame diagnostic, not a quality score.
    data = run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", path,
                "-map", "0:v:0", "-an", "-vf", "fps=5,scale=320:180",
                "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], capture=True)
    size = 320 * 180 * 3
    require(len(data) == 50 * size, "Unexpected sample roster")
    frames = [data[i:i+size] for i in range(0, len(data), size)]
    differences = [sum(abs(x-y) for x,y in zip(a,b))/size for a,b in zip(frames,frames[1:])]
    static = [v < .25 for v in differences]
    longest = streak = 0
    for value in static:
        streak = streak + 1 if value else 0
        longest = max(longest, streak)
    return {"sampleFps":5,"sampleWidth":320,"sampleHeight":180,"threshold":.25,
            "intervals":len(static),"nearStaticIntervals":sum(static),
            "nearStaticPercent":round(100*sum(static)/len(static),3),
            "longestNearStaticSeconds":round(longest/5,3),
            "meanRgbDifference":round(sum(differences)/len(differences),4)}


def prepare(directory):
    report, pcm = check_baseline(directory)
    dest = Path(tempfile.mkdtemp(prefix="fp060-external-benchmark-", dir=ROOT/"tmp"))
    for name in BASELINE_FILES:
        shutil.copyfile(directory/name, dest/name)
        require(sha(dest/name) == report[BASELINE_FILES[name]], "Copy differs: " + name)
    shutil.copyfile(directory/"summary.json", dest/"summary.json")
    audio = dest/"original-narration.m4a"
    run(["ffmpeg","-nostdin","-v","error","-xerror","-n","-i",dest/"hyperframes.mp4",
         "-map","0:a:0","-c","copy",audio])
    require(decoded_audio_sha(audio) == pcm, "Narration extraction differs")
    cues,_ = checked_json(dest, "cues.json", report["cuesSha256"])
    brief = (
        "# Private visual storytelling benchmark\n\n"
        "Create only a silent 1920x1080 H.264 MP4, 30 fps, exactly 300 frames. "
        "Use the supplied narration timing and captions without rewriting the words. "
        "The host will attach original audio after review.\n\n"
        "Explain receipt of a request, preparation of the integration event, event transfer "
        "and Lambda processing as an illustrative configured integration; do not imply live "
        "telemetry or invent authorization results. Preserve factual accuracy. "
        "Use original visual composition, meaningful data motion and visible state changes. "
        "Avoid generic cards, gratuitous camera motion and static slides. Use readable text "
        "and one clear focus. Do not copy the baseline choreography.\n\n"
        "Required timed narration (frame boundaries, 30 fps):\n\n"
        + "".join(f"- {cue['startFrame']}–{cue['endFrame']}: {cue['caption']}\n" for cue in cues)
        + "\nDo not access credentials, the FramePilot project, database or production files. "
        "No network or paid inference during rendering. Generated code may only be executed "
        "in a separately qualified sandbox. Use original or reviewed licensed assets. "
        "Export the silent video and retain code, exact upstream revision, provider/model, "
        "generation cost (unknown is not zero), timings, source receipts and critique. "
        "This is private evaluation, not publication approval.\n"
    )
    (dest/"brief.md").write_text(brief, encoding="utf-8")
    write_json(dest/"benchmark.json", {
        "scope":"private external visual comparison", "baselineSummarySha256":BASELINE_SHA,
        "decodedAudioSha256":pcm, "audioSha256":sha(audio), "frames":300, "fps":30,
        "baselines":{name:metrics(dest/name) for name in ("manim.mp4","hyperframes.mp4")},
        "creativeApproval":False,"rightsApproval":False,"publicationAllowed":False,
    })
    return dest


def compare(directory, candidate, name):
    report, pcm = check_baseline(directory)
    require(candidate.is_file() and not candidate.is_symlink()
            and candidate.suffix.lower()==".mp4" and candidate.stat().st_size <= 100*1024**2,
            "Expected bounded local MP4, not code")
    require(candidate.resolve() not in [(directory/n).resolve() for n in BASELINE_FILES],
            "Candidate cannot be the original baseline file")
    streams = probe(candidate)["streams"]
    require(len(streams)==1 and streams[0]["codec_type"]=="video", "Candidate must be silent")
    verify_video(candidate,SPEC,False)
    digest=sha(candidate)
    require(digest not in (report["manimSha256"],report["hyperframesSha256"]),
            "Candidate is identical to baseline")
    dest=Path(tempfile.mkdtemp(prefix=f"fp060-external-{name}-",dir=ROOT/"tmp"))
    final=dest/"candidate.mp4"
    media, actual_pcm=attach_original_narration(candidate,directory/"hyperframes.mp4",final,SPEC)
    require(actual_pcm==pcm and sha(candidate)==digest,"Candidate or audio changed")
    write_json(dest/"comparison.json", {
        "scope":"private external visual comparison","candidate":name,
        "sourceVideoSha256":digest,"videoSha256":sha(final),
        "baselineSummarySha256":BASELINE_SHA,"decodedAudioSha256":pcm,"media":media,
        "motion":metrics(final),"creativeApproval":False,"rightsApproval":False,
        "publicationAllowed":False,"generationCostUsd":None,
        "reviewRequired":["factual correctness","visual coverage of spoken phrases",
                          "composition and legibility","meaningful motion","continuity",
                          "style","source and license receipts","generation provenance"],
    })
    return dest


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline-dir",type=Path,required=True)
    parser.add_argument("--private-review-preview",action="store_true",required=True)
    sub=parser.add_subparsers(dest="action",required=True)
    sub.add_parser("prepare")
    review=sub.add_parser("compare")
    review.add_argument("--candidate",type=Path,required=True)
    review.add_argument("--name",choices=CANDIDATES,required=True)
    args=parser.parse_args()
    require(args.baseline_dir.is_dir() and not args.baseline_dir.is_symlink(),"Invalid baseline directory")
    directory=args.baseline_dir.resolve(strict=True)
    import os
    os.umask(0o077)
    result=prepare(directory) if args.action=="prepare" else compare(directory,args.candidate,args.name)
    print("FP-060 EXTERNAL BENCHMARK:",result)


if __name__=="__main__":
    main()
