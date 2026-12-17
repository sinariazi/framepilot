"""Shared measured audio mastering primitives for local MP4 exports.

No speech generation, scene changes, network inputs or publication. The
legacy private documentary caller retains its own target and final checks.
"""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import stat
import subprocess
import time

# The same local-only MOV input boundary as packages/media/src/ffmpeg.ts.
LOCAL_MOV = ["-protocol_whitelist", "file", "-f", "mov",
             "-enable_drefs", "0", "-use_absolute_path", "0"]
STAT_KEYS = ("input_i", "input_tp", "input_lra", "input_thresh", "target_offset")
POLICY = "narration-master-v1"
TARGET = (-16, -2, 11)
MAX_BYTES = 512 * 1024 * 1024


def run_media(binary, args, timeout):
    result = subprocess.run(
        [str(binary), *map(str, args)], stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        check=True, timeout=timeout,
    )
    return result


def loudnorm_base(target):
    i, tp, lra = target
    return f"loudnorm=I={i}:TP={tp}:LRA={lra}"


def parse_loudness(stderr):
    start, end = stderr.rfind("{"), stderr.rfind("}")
    if start < 0 or end < start:
        raise ValueError("Missing loudness measurement")
    data = json.loads(stderr[start:end+1])
    if not isinstance(data, dict) or any(
        key not in data or not math.isfinite(float(data[key])) for key in STAT_KEYS
    ):
        raise ValueError("Non-finite or incomplete loudness measurement")
    return data


def measure(path, target, *, ffmpeg="ffmpeg", timeout=300):
    result = run_media(ffmpeg, [
        "-nostdin", "-hide_banner", "-xerror", *LOCAL_MOV, "-i", path,
        "-map", "0:a:0", "-vn", "-af",
        loudnorm_base(target) + ":print_format=json", "-f", "null", "-",
    ], timeout)
    return parse_loudness(result.stderr)


def measured_filter(target, stats):
    # The measured pass may fall back to dynamic normalization when the
    # desired gain would exceed the true-peak ceiling. Remeasure the result.
    return (loudnorm_base(target) + ":linear=true:print_format=summary"
            f":measured_I={float(stats['input_i'])}:measured_TP={float(stats['input_tp'])}"
            f":measured_LRA={float(stats['input_lra'])}:measured_thresh={float(stats['input_thresh'])}"
            f":offset={float(stats['target_offset'])}")


def check_local(path):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or not 0 < info.st_size <= MAX_BYTES:
        raise ValueError("Invalid local mastering input")
    return (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns)


def verify_probe(path, frames, fps, width, height, ffprobe, timeout):
    result = run_media(ffprobe, [
        "-v", "error", *LOCAL_MOV, "-show_entries",
        "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames,duration,start_time,sample_rate,channels:format=duration",
        "-of", "json", path,
    ], timeout)
    data = json.loads(result.stdout)
    streams = data["streams"]
    if len(streams) != 2:
        raise ValueError("Expected one picture and one audio stream")
    v = next(s for s in streams if s["codec_type"] == "video")
    a = next(s for s in streams if s["codec_type"] == "audio")
    seconds = frames / fps
    if (v["codec_name"] != "h264" or int(v["nb_frames"]) != frames
            or (v["width"], v["height"], v["avg_frame_rate"]) != (width, height, f"{fps}/1")
            or a["codec_name"] != "aac" or a["channels"] not in (1, 2)
            or int(a["sample_rate"]) not in (24000, 44100, 48000)):
        raise ValueError("Mastering input/output format mismatch")
    for s in (v, a):
        if not math.isfinite(float(s["start_time"])) or abs(float(s["start_time"])) > 0.05:
            raise ValueError("Mastering stream start mismatch")
    for value in (v["duration"], a["duration"], data["format"]["duration"]):
        if not math.isfinite(float(value)) or abs(float(value)-seconds) > 0.12:
            raise ValueError("Mastering timeline mismatch")
    return a


def picture_hash(path, ffmpeg, timeout):
    value = run_media(ffmpeg, [
        "-nostdin", "-v", "error", "-xerror", *LOCAL_MOV, "-i", path,
        "-map", "0:v:0", "-c:v", "copy", "-f", "hash", "-hash", "sha256", "-",
    ], timeout).stdout.strip()
    if not value.startswith("SHA256=") or len(value) != 71:
        raise ValueError("Missing encoded picture fingerprint")
    return value[7:]


def file_sha256(path):
    with path.open("rb") as stream:
        digest = hashlib.sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def mastering_pass(stats):
    loudness, peak = float(stats["input_i"]), float(stats["input_tp"])
    return math.isfinite(loudness) and math.isfinite(peak) and abs(loudness + 16) <= 1.0 and peak <= -1.0


def master(source, output, frames, fps, width, height, *,
           ffmpeg="ffmpeg", ffprobe="ffprobe", timeout=300):
    """Master a complete measured timeline once, preserving encoded picture.

    Output is new and caller-owned; the source is never rewritten. The
    function rejects failed loudness, stream or duration checks.
    """
    if (type(frames) is not int or frames < 1 or fps not in (24, 30, 60)
            or frames > fps * 3600 or (width, height) not in ((1920,1080),(1080,1920))
            or not 1 <= timeout <= 600):
        raise ValueError("Invalid mastering timeline or deadline")
    source, output = Path(source), Path(output)
    original = check_local(source)
    disk = os.statvfs(output.parent)
    if disk.f_bavail * disk.f_frsize < 20 * 1024**3 + 2 * original[2] + 64 * 1024**2:
        raise ValueError("Insufficient scratch-adjusted mastering disk space")
    if os.path.lexists(output) or source.resolve() == output.resolve():
        raise ValueError("Mastering output must be new")
    deadline = time.monotonic() + timeout
    def remaining():
        left = deadline - time.monotonic()
        if left <= 0:
            raise TimeoutError("Mastering deadline exceeded")
        return left
    a = verify_probe(source, frames, fps, width, height, ffprobe, remaining())
    if abs(float(a["start_time"])) > 1/48000 or abs(float(a["duration"]) - frames/fps) > max(1/fps, 0.045):
        raise ValueError("Input audio timing exceeds bounded AAC padding; mastering cannot repair it")
    picture = picture_hash(source, ffmpeg, remaining())
    before = measure(source, TARGET, ffmpeg=ffmpeg, timeout=remaining())
    samples = frames * 48000 // fps
    # Reserve this exact path; only remove files created by this invocation.
    fd = os.open(output, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    os.close(fd)
    try:
        # Keep the original frame clock; compensate only bounded AAC tail
        # padding and trim audio to the exact measured frame/sample boundary.
        filt = (measured_filter(TARGET, before) +
                f",aresample=48000,apad,atrim=end_sample={samples},asetpts=N/SR/TB")
        run_media(ffmpeg, [
            "-nostdin", "-hide_banner", "-v", "error", "-xerror", "-y",
            *LOCAL_MOV, "-i", source, "-map", "0:v:0", "-map", "0:a:0",
            "-c:v", "copy", "-af", filt, "-c:a", "aac", "-b:a",
            "192k" if a["channels"] == 2 else "128k",
            "-ar", "48000", "-ac", str(a["channels"]), "-movflags", "+faststart",
            "-f", "mp4", output,
        ], remaining())
        check_local(output)
        final = verify_probe(output, frames, fps, width, height, ffprobe, remaining())
        if int(final["sample_rate"]) != 48000 or final["channels"] != a["channels"]:
            raise ValueError("Mastered audio format mismatch")
        if abs(float(final["duration"]) - frames/fps) > 1/fps or abs(float(final["start_time"])) > 1/48000:
            raise ValueError("Mastered audio differs by more than one frame")
        if picture_hash(output, ffmpeg, remaining()) != picture or check_local(source) != original:
            raise ValueError("Picture or mastering source changed")
        after = measure(output, TARGET, ffmpeg=ffmpeg, timeout=remaining())
        if not mastering_pass(after):
            raise ValueError("Final audio outside narration-master-v1 loudness limits")
        return {
            "policy": POLICY, "targetLufs": -16, "filterTruePeakDbtp": -2,
            "frames": frames, "fps": fps, "samples": samples,
            "sampleRate": 48000, "channels": a["channels"], "pictureSha256": picture,
            "before": before, "after": after, "videoSha256": file_sha256(output),
        }
    except BaseException:
        output.unlink(missing_ok=True)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--frames", type=int, required=True)
    parser.add_argument("--fps", type=int, required=True)
    parser.add_argument("--width", type=int, required=True)
    parser.add_argument("--height", type=int, required=True)
    parser.add_argument("--ffmpeg", default="ffmpeg")
    parser.add_argument("--ffprobe", default="ffprobe")
    parser.add_argument("--timeout", type=int, default=300)
    args = parser.parse_args()
    print(json.dumps(master(args.source, args.output, args.frames, args.fps,
                            args.width, args.height, ffmpeg=args.ffmpeg,
                            ffprobe=args.ffprobe, timeout=args.timeout), allow_nan=False))


if __name__ == "__main__":
    main()
