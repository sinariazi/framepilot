"""Bridge a fingerprint-bound catalog shot to a native focused graph preview.

The catalog director still owns narration and relationship selection. This is
a private renderer comparison, not a complete replacement for overview, code,
payload or error-state direction. No inference, TTS, or arbitrary model code.
"""
from pathlib import Path
import shutil

from .artwork import LABELS
from .motion import compile_graph_motion
from .runtime import (ROOT, RenderSpec, attach_original_narration, checked_json,
                      decoded_audio_sha, require, sha, verify_video, write_json)
from .technical_scenes import item, scene


def focused_graph(shot, cues, receipts):
    require(shot["demo"] is None and shot["leadView"] in ("overview", "focus")
            and shot["detailView"] in ("overview", "route"), "Unsupported native comparison treatment")
    require(type(cues) is list and len(cues) == 2 and cues[0]["startFrame"] == 0,
            "Expected two shot-local measured cues")
    edge = shot["edge"]
    a, b = edge["from"], edge["to"]
    objects = {n["id"]: n for n in shot["objects"]}
    require(len(objects) == len(shot["objects"]) and a != b and a in objects and b in objects,
            "Invalid catalog edge endpoints")
    authored = shot["speechPlan"]
    require(len(authored["edges"]) == 1 and authored["edges"][0] == edge
            and len(authored["beats"]) == 2
            and all(c["caption"] == beat["caption"] and c["edge"] == beat["edge"] == edge["id"]
                    for c, beat in zip(cues, authored["beats"])), "Catalog cue identity changed")
    by_concept = {r["concept"]: r for r in receipts}
    require(len(by_concept) == len(receipts), "Duplicate catalog receipt")
    nodes = []
    selected = {}
    for key, position, detail in ((a, "left", "Source"), (b, "right", "Destination")):
        obj = objects[key]
        concept = obj["concept"]
        require(concept in LABELS and concept in by_concept, "Missing catalog asset")
        receipt = by_concept[concept]
        require(obj["assetId"] == receipt["id"] and receipt["selectionStatus"] == "HOLD"
                and receipt["editorialApproval"] is False and receipt["rightsApproval"] is False,
                "Unexpected catalog asset identity or approval")
        selected[concept] = receipt
        nodes.append(item(key, concept, position, obj["label"], detail))
    # One connection, one transfer; never invent a state change, a second call,
    # an authorization result, or a full architecture missing from this edge.
    value = scene(edge["relation"], nodes, [[a,b]], [[a,b]],
                  edge["relation"], shot["fact"], final_route=[a,b])
    compile_graph_motion(value, cues, set(selected))
    return value, [selected[k] for k in sorted(selected)]


def retained(path, digest):
    require(path.is_file() and not path.is_symlink() and sha(path) == digest,
            "Retained media fingerprint differs: " + path.name)
    return path


def render_catalog_graph(directory, source, manifest, *, manifest_sha, summary_sha,
                         shot_number, shot_report_sha, speech_report_sha, browser_report_sha):
    from .manim_backend import render_graph_motion
    directory = Path(directory)
    require(not directory.is_symlink(), "Invalid retained catalog directory")
    directory = directory.resolve(strict=True)
    require(directory.parent == (ROOT/"tmp").resolve(strict=True)
            and directory.name.startswith("fp060-catalog-render-"), "Invalid retained catalog directory")
    summary,_ = checked_json(directory, "summary.json", summary_sha)
    require(summary["scope"] == "private catalog-constrained technical video"
            and all(summary[k] is False for k in ("editorialApproval","rightsApproval","publicationAllowed")),
            "Invalid private catalog summary")
    retained(directory/"documentary.mp4", summary["videoSha256"])
    plan,_ = checked_json(directory, "plan.json", summary["planSha256"])
    receipts,_ = checked_json(directory, "asset-receipts.json", summary["assetReceiptsSha256"])
    require(plan["version"] == 1 and plan["patternId"] == summary["patternId"]
            and plan["publicationAllowed"] is False and len(plan["shots"]) == summary["shotCount"]
            and type(shot_number) is int and 1 <= shot_number <= len(plan["shots"]),
            "Invalid catalog shot roster")
    shot = plan["shots"][shot_number-1]
    prior = directory/f"shot-{shot_number:02d}"
    narration_dir = prior/"narration"
    require(prior.is_dir() and not prior.is_symlink() and narration_dir.is_dir()
            and not narration_dir.is_symlink(), "Invalid retained shot directory")
    record,_ = checked_json(prior,"shot-report.json",shot_report_sha)
    speech,_ = checked_json(narration_dir,"speech-report.json",speech_report_sha)
    audit,_ = checked_json(prior,"browser-check.log",browser_report_sha)
    require(record["slot"] == shot["slot"] and record["browserCheckExitCode"] == 0
            and record["narration"] == speech and audit["ok"] is True
            and audit["browserSkipped"] is False
            and all(audit[k]["ok"] is True for k in ("lint","runtime","layout","contrast")),
            "Retained shot or browser receipt differs")
    authored,_ = checked_json(prior,"speech-plan.json",speech["authoredPlanSha256"])
    require(authored == shot["speechPlan"], "Retained speech plan differs")
    cues,_ = checked_json(narration_dir,"timing.json",speech["timingSha256"])
    require(cues == speech["beats"] and record["frames"] == speech["frames"]
            and cues[-1]["endFrame"] == speech["frames"], "Retained measured timing differs")
    retained(prior/"index.html",record["compositionSha256"])
    original = retained(prior/"shot.mp4",record["videoSha256"])
    audio = retained(narration_dir/"narration.m4a",speech["audioSha256"])
    captions = retained(narration_dir/"captions.srt",speech["captionsSha256"])
    spec = RenderSpec(1920,1080,record["frames"])
    verify_video(original,spec,True)
    require(decoded_audio_sha(original) == decoded_audio_sha(audio) == speech["decodedAudioSha256"],
            "Retained speech audio differs")
    value, selected = focused_graph(shot,cues,receipts)
    # Write comparison inputs before any native work, with new immutable paths.
    import tempfile
    target = Path(tempfile.mkdtemp(prefix="framepilot-catalog-motion-",dir=(ROOT/"tmp").resolve(strict=True)))
    write_json(target/"scene.json",value)
    write_json(target/"cues.json",cues)
    native = render_graph_motion(value,cues,source,manifest,manifest_sha=manifest_sha,
                                 scene_sha=sha(target/"scene.json"),cues_sha=sha(target/"cues.json"),
                                 expected_receipts=selected)
    final = target/"manim.mp4"
    media, pcm = attach_original_narration(native/"silent.mp4",original,final,spec)
    require(pcm == speech["decodedAudioSha256"], "Comparison audio differs")
    shutil.copyfile(original,target/"hyperframes.mp4")
    shutil.copyfile(captions,target/"captions.srt")
    require(sha(target/"hyperframes.mp4") == record["videoSha256"]
            and sha(target/"captions.srt") == speech["captionsSha256"], "Comparison copy differs")
    write_json(target/"summary.json",{
        "scope":"private focused catalog graph comparison",
        "sourceSummarySha256":summary_sha,"sourcePlanSha256":summary["planSha256"],
        "sourceShotReportSha256":shot_report_sha,"sourceSpeechReportSha256":speech_report_sha,
        "sourceBrowserReportSha256":browser_report_sha,"shotNumber":shot_number,"slot":shot["slot"],
        "frames":spec.frames,"durationSeconds":spec.seconds,
        "sceneSha256":sha(target/"scene.json"),"cuesSha256":sha(target/"cues.json"),
        "nativeEvidence":native.name,"nativeSummarySha256":sha(native/"summary.json"),
        "manimSha256":sha(final),"hyperframesSha256":sha(target/"hyperframes.mp4"),
        "captionsSha256":sha(target/"captions.srt"),"decodedAudioSha256":pcm,
        "media":media,"newLocalLLMRequests":0,"hostedModelRequests":0,"newSpeechChunks":0,
        "editorialApproval":False,"rightsApproval":False,"publicationAllowed":False})
    return target
