#!/usr/bin/env python3
"""Measure local Kokoro speech, then reuse the qualified architecture compiler.

Private authored reference only. No hosted inference, production writes or
publication approval. Uses the existing Kokoro adapter and installed weights.
"""
import argparse
import copy
import json
import os
from pathlib import Path
import tempfile
import wave

from aws_plan_preview import validate_plan, render
from render_adapter import ROOT, decoded_audio_sha, read_json, require, run, sha

FIXTURE = Path(__file__).with_name("studies") / "aws-serverless-narrated-plan.json"
RATE = 24000
SAMPLES_PER_FRAME = 800
LEAD = 4800
TAIL = 8400
MODEL_SHA = "beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a"
VOICES_SHA = "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d"


def beat_timing(samples):
    require(type(samples) is int and samples > 0, "Invalid speech sample count")
    frames = max(75, (samples + LEAD + TAIL + SAMPLES_PER_FRAME - 1) // SAMPLES_PER_FRAME)
    require(frames <= 360, "Speech exceeds 12-second beat limit; split the narration")
    return frames, frames * SAMPLES_PER_FRAME - LEAD - samples


def pcm_from_wav(path):
    with wave.open(str(path), "rb") as wav:
        require((wav.getnchannels(), wav.getsampwidth(), wav.getframerate(), wav.getcomptype()) == (1, 2, RATE, "NONE"), "Invalid Kokoro WAV format")
        count = wav.getnframes()
        require(0 < count <= 12 * RATE, "Unexpected speech length")
        pcm = wav.readframes(count)
    require(len(pcm) == count * 2 and any(pcm), "Missing or silent PCM")
    return pcm, count


def timestamp(frame):
    ms = frame * 1000 // 30
    return f"{ms//3600000:02}:{ms//60000%60:02}:{ms//1000%60:02},{ms%1000:03}"


def assemble(plan, wavs, directory):
    validate_plan(plan)
    require(plan["version"] == 2 and len(wavs) == len(plan["beats"]), "Narrated plan or speech roster mismatch")
    measured = copy.deepcopy(plan)
    pcm = bytearray()
    cues = []
    offset = 0
    for i, (beat, wav) in enumerate(zip(measured["beats"], wavs)):
        speech, samples = pcm_from_wav(wav)
        frames, tail = beat_timing(samples)
        beat["frames"] = frames
        pcm.extend(b"\0" * (LEAD * 2))
        pcm.extend(speech)
        pcm.extend(b"\0" * (tail * 2))
        cues.append({"beat": i, "edge": beat["edge"], "startFrame": offset, "endFrame": offset + frames,
                     "speechStartSample": offset * SAMPLES_PER_FRAME + LEAD,
                     "speechEndSample": offset * SAMPLES_PER_FRAME + LEAD + samples,
                     "speechSamples": samples, "wavSha256": sha(wav), "caption": beat["caption"]})
        offset += frames
    validate_plan(measured)
    require(len(pcm) == offset * SAMPLES_PER_FRAME * 2, "PCM timing mismatch")
    wavfile = directory / "narration.wav"
    with wave.open(str(wavfile), "wb") as stream:
        stream.setnchannels(1)
        stream.setsampwidth(2)
        stream.setframerate(RATE)
        stream.writeframes(pcm)
    srt = "\n\n".join(f"{i+1}\n{timestamp(c['startFrame'])} --> {timestamp(c['endFrame'])}\n{c['caption']}" for i, c in enumerate(cues)) + "\n"
    (directory / "captions.srt").write_text(srt, encoding="utf-8")
    (directory / "timing.json").write_text(json.dumps(cues, indent=2) + "\n", encoding="utf-8")
    return measured, wavfile, cues


def synthesize(plan, tools, plan_source=FIXTURE):
    directory = Path(tempfile.mkdtemp(prefix="fp060-aws-local-speech-", dir=(ROOT / "tmp").resolve(strict=True)))
    model_dir = ROOT / "models" / "kokoro"
    python = model_dir / ".venv" / "bin" / "python"
    model = model_dir / "kokoro-v1.0.onnx"
    voices = model_dir / "voices-v1.0.bin"
    script = ROOT / "packages" / "media" / "python" / "kokoro_synthesize.py"
    require(python.is_file() and model.is_file() and voices.is_file(), "Existing local Kokoro installation required; see docs/local-speech.md")
    require(sha(model) == MODEL_SHA and sha(voices) == VOICES_SHA, "Unexpected Kokoro model/voice fingerprint")
    wrapper = run([python, "-c", "from importlib.metadata import version; print(version('kokoro-onnx'))"],
                  cwd=tools, capture=True, timeout=30).decode().strip()
    require(wrapper == "0.6.1", "Unexpected Kokoro wrapper version")
    wavs = []
    for i, beat in enumerate(plan["beats"]):
        request = directory / f"beat-{i:02}.json"
        output = directory / f"beat-{i:02}.wav"
        request.write_text(json.dumps({"text": beat["caption"], "voiceId": "af_sarah",
                                       "speed": 1.0, "language": "en-us"}) + "\n", encoding="utf-8")
        print(f"Local Kokoro beat {i+1}/{len(plan['beats'])}", flush=True)
        run([python, script, model, voices, request, output], cwd=tools, timeout=120)
        wavs.append(output)
    measured, wavfile, cues = assemble(plan, wavs, directory)
    audio = directory / "narration.m4a"
    run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-n", "-i", wavfile,
         "-map", "0:a:0", "-c:a", "aac", "-b:a", "96k", "-ar", str(RATE), "-ac", "1",
         "-movflags", "+faststart", audio])
    frames = sum(b["frames"] for b in measured["beats"])
    evidence = {"frames": frames, "durationSeconds": frames / 30,
                "target60To90Seconds": 1800 <= frames <= 2700,
                "provider": "local-kokoro-onnx-v1.0", "wrapperVersion": wrapper,
                "voice": "af_sarah", "speed": 1.0, "modelSha256": MODEL_SHA,
                "voicesSha256": VOICES_SHA, "adapterSha256": sha(script),
                "wavSha256": sha(wavfile), "audioSha256": sha(audio),
                "decodedAudioSha256": decoded_audio_sha(audio),
                "captionsSha256": sha(directory / "captions.srt"),
                "timingSha256": sha(directory / "timing.json"),
                "authoredPlanSha256": sha(plan_source), "beats": cues}
    (directory / "speech-report.json").write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")
    print(f"Measured narration: {frames / 30:.3f}s; local evidence: {directory}", flush=True)
    return measured, {**evidence, "directory": directory, "audio": audio}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tools", required=True, type=Path)
    parser.add_argument("--import-dir", required=True, type=Path)
    parser.add_argument("--private-review-preview", required=True, action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    tools = args.tools.resolve(strict=True)
    require(ROOT != tools and ROOT not in tools.parents, "External tools required")
    require(Path(os.environ.get("HOME", "")).resolve() == (tools / "home").resolve(), "Private tool HOME required")
    plan = validate_plan(read_json(FIXTURE))
    measured, narration = synthesize(plan, tools)
    render(measured, args.import_dir.resolve(strict=True), tools, narration)


if __name__ == "__main__":
    main()
