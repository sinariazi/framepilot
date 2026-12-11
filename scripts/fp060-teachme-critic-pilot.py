#!/usr/bin/env python3
"""Evaluate TeachMe's pinned critic prompt with local vision on retained media.

No upstream Python execution, new animation, speech, hosted inference or
automatic acceptance. This is a prompt/backend compatibility pilot only.
"""
import argparse
import base64
import hashlib
import http.client
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"packages/video/python"))
sys.path.insert(0,str(ROOT/"experiments/hyperframes"))
from framepilot_video.runtime import checked_json, require, sha, strict_json, verify_video, write_json
from local_ai_architecture import request_local
from pattern_ai_director import candidate_digest

BENCH = runpy.run_path(str(ROOT/"scripts/fp060-external-benchmark.py"))
REV = "a09cee613ab2540d7be7494b3b3c404cf831f9b1"
MODEL = "gemma4:12b"
DIGEST = "c7597fc90b86aff6965317f37dd5465402284e26382d9b4bf2dfe3ef1491f4b6"
COMPARISON_SHA = "042a8f21d60b8967f38ff1aad9fb0f1720344c7b8a1723fad58f6116bf7aa1ea"
VIDEO_SHA = "13bba9e88e1ac69dddbc953e38421a652062832161c9e7ffddb5f7d7485ed155"


def git_read(source, name):
    return subprocess.check_output(
        ["git","-C",str(source),"show",f"{REV}:src/teachme/prompts/{name}.md"],
        timeout=30).decode("utf-8")


def vision_preflight():
    candidate_digest(request_local("/api/tags"),DIGEST)
    conn = http.client.HTTPConnection("127.0.0.1",11434,timeout=30)
    try:
        conn.request("POST","/api/show",body=json.dumps({"model":MODEL}),
                     headers={"Content-Type":"application/json","Connection":"close"})
        response = conn.getresponse()
        data = response.read(2*1024*1024+1)
        require(response.status == 200 and len(data)<=2*1024*1024,"Invalid local model metadata")
        show = strict_json(data)
    finally:
        conn.close()
    require("vision" in show.get("capabilities",[]),"Pinned local model has no advertised vision capability")
    return show["capabilities"]


def strict_critique(raw):
    result = strict_json(raw)
    require(type(result) is dict and set(result)=={"verdict","issues"} and
            result["verdict"] in ("pass","revise") and type(result["issues"]) is list and
            len(result["issues"])<=20,"Invalid critique")
    for issue in result["issues"]:
        require(type(issue) is dict and set(issue)=={"severity","description","fix"} and
                issue["severity"] in ("high","medium","low") and
                all(type(issue[k]) is str and 0<len(issue[k].strip())<=1000
                    for k in ("description","fix")),"Invalid critique issue")
    high = sum(i["severity"]=="high" for i in result["issues"])
    medium = sum(i["severity"]=="medium" for i in result["issues"])
    require(result["verdict"] != "pass" or (high==0 and medium<=2),
            "Critic verdict contradicts issue severity")
    require(result["verdict"] != "revise" or bool(result["issues"]),"Empty revision critique")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source",type=Path,required=True)
    parser.add_argument("--baseline-dir",type=Path,required=True)
    parser.add_argument("--comparison-dir",type=Path,required=True)
    parser.add_argument("--private-review-preview",action="store_true",required=True)
    args = parser.parse_args()
    os.umask(0o077)
    source = args.source.resolve(strict=True)
    baseline = args.baseline_dir.resolve(strict=True)
    comparison = args.comparison_dir.resolve(strict=True)
    require(subprocess.check_output(["git","-C",str(source),"rev-parse","HEAD"],
                                     timeout=30).decode().strip()==REV,"Unexpected TeachMe revision")
    prior, pcm = BENCH["check_baseline"](baseline)
    cues,_ = checked_json(baseline,"cues.json",prior["cuesSha256"])
    record,_ = checked_json(comparison,"comparison.json",COMPARISON_SHA)
    video = comparison/"candidate.mp4"
    require(record["videoSha256"]==VIDEO_SHA and video.is_file() and not video.is_symlink()
            and sha(video)==VIDEO_SHA and record["publicationAllowed"] is False,
            "Unexpected comparison video")
    verify_video(video,BENCH["SPEC"],True)
    require(BENCH["decoded_audio_sha"](video)==pcm,"Comparison audio differs")
    dest = Path(tempfile.mkdtemp(prefix="fp060-teachme-critic-",dir=ROOT/"tmp"))
    print("FP-060 TEACHME CRITIC EVIDENCE:",dest,flush=True)
    start=time.monotonic()
    report={"scope":"private TeachMe prompt / local vision compatibility pilot",
            "upstreamRevision":REV,"model":MODEL,"modelDigest":DIGEST,
            "candidateSha256":VIDEO_SHA,"comparisonSha256":COMPARISON_SHA,
            "localGenerationAttempts":0,"hostedModelRequests":0,"newSpeechChunks":0,
            "newVideoRenders":0,"creativeApproval":False,"rightsApproval":False,
            "publicationAllowed":False,"status":"HOLD"}
    try:
        report["capabilities"]=vision_preflight()
        prompts = {n:git_read(source,n) for n in ("critic","style_guide","narration_style")}
        write_json(dest/"references.json",{n:hashlib.sha256(v.encode()).hexdigest() for n,v in prompts.items()})
        frames = []
        # Upstream samples eight uniformly spaced midpoint frames. Preserve
        # exact sample timestamps and scale for the local memory budget.
        for i in range(8):
            t=10*(i+.5)/8
            path=dest/f"frame-{i+1:02d}.jpg"
            subprocess.run(["ffmpeg","-nostdin","-v","error","-xerror","-n","-ss",f"{t:.3f}",
                            "-i",str(video),"-frames:v","1","-vf","scale=640:360","-q:v","2",str(path)],
                           check=True,timeout=30)
            frames.append({"name":path.name,"seconds":t,"sha256":sha(path)})
        write_json(dest/"frames.json",frames)
        prompt=prompts["critic"].format(
            video_title="Retrieving private data via API Gateway and Lambda",
            scene_id="invoke",scene_title="From request to execution",
            goal="Explain API Gateway receiving a request and invoking Lambda with an integration event.",
            beats_block="\n".join(f"{i}: {c['startFrame']/30:.3f}-{c['endFrame']/30:.3f}s: {c['caption']}"
                                    for i,c in enumerate(cues)),
            visual_spec=("Illustrative configured integration: show incoming request reception, "
                         "preparation of a distinguishable integration event, event transfer to Lambda "
                         "and processing. No live telemetry or invented outcomes. Clear hierarchy, "
                         "readable labels and continuous composition. The original captions are required "
                         "for the final FramePilot output. Review only the supplied pixels."),
            style_guide=prompts["style_guide"],narration_style=prompts["narration_style"])
        prompt += ("\n\nImages are supplied in this exact order (seconds): "
                   + ", ".join(str(f["seconds"]) for f in frames)
                   + ". They are samples, not continuous video. Do not invent unseen motion. "
                   "Treat the visual spec as the target, not evidence that an action occurred. "
                   "Do not grade rendering speed or technical validity. Return JSON only.")
        contract={"type":"object","properties":{
            "verdict":{"type":"string","enum":["pass","revise"]},
            "issues":{"type":"array","maxItems":20,"items":{"type":"object","properties":{
                "severity":{"type":"string","enum":["high","medium","low"]},
                "description":{"type":"string"},"fix":{"type":"string"}},
                "required":["severity","description","fix"],"additionalProperties":False}}},
            "required":["verdict","issues"],"additionalProperties":False}
        body={"model":MODEL,"prompt":prompt,"images":[base64.b64encode((dest/f["name"]).read_bytes()).decode()
                                                     for f in frames],
              "stream":False,"think":False,"keep_alive":0,"format":contract,
              "options":{"temperature":0,"seed":42,"num_ctx":16384,"num_predict":2048}}
        write_json(dest/"request.json",body)
        report["localGenerationAttempts"]=1
        response=request_local("/api/generate",body,timeout=900)
        write_json(dest/"response.json",response)
        candidate_digest(request_local("/api/tags"),DIGEST)
        require(response.get("model")==MODEL and response.get("done") is True
                and response.get("done_reason")=="stop" and not response.get("remote_host")
                and not response.get("remote_model"),"Local vision response incomplete or invalid")
        critique=strict_critique(response["response"])
        write_json(dest/"critique.json",critique)
        report.update(status="CRITIQUE_RETAINED_HUMAN_REVIEW_REQUIRED",
                      verdict=critique["verdict"],critiqueSha256=sha(dest/"critique.json"),
                      promptTokens=response.get("prompt_eval_count"),generatedTokens=response.get("eval_count"))
        print(json.dumps(critique,indent=2),flush=True)
    except Exception as error:
        report.update(status="BLOCKED",reason=str(error)[:500])
        raise
    finally:
        report["elapsedSeconds"]=round(time.monotonic()-start,3)
        report["artifacts"]={p.name:sha(p) for p in dest.iterdir() if p.is_file()}
        write_json(dest/"critic-report.json",report)


if __name__=="__main__":
    main()
