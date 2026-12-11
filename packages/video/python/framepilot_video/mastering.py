"""Measured 1080p documentary assembly, loudness and audio-only correction.

This module accepts measured 24 kHz mono chapter inputs, never guesses speech
duration. Its final master is 48 kHz mono AAC and H.264 at 30 fps.
"""
import json

from .narration import timestamp
from .runtime import probe, require, run, sha, write_json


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
    return normalize_master(target,base,reports)


def normalize_master(target,base,reports):
    """Master an already assembled measured video without re-encoding its picture."""
    frames=sum(r["frames"] for r in reports)
    from .runtime import RenderSpec, verify_video
    verify_video(base,RenderSpec(1920,1080,frames),True)
    original_video=video_stream_hash(base)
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
    result=finish_master(target,final,reports,stats)
    require(video_stream_hash(result[0])==original_video,"Picture changed during mastering")
    return result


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
