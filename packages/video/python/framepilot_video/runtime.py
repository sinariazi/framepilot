"""Private HyperFrames adapter for trusted, repository-authored compositions.

No production publication, model code execution, or security sandbox is
provided by this module. The caller must prepare reviewed composition files
in a fresh external staging directory.
"""

from dataclasses import dataclass
import hashlib
import json
import os
import re
from pathlib import Path
import signal
import subprocess
import time

ROOT = Path(__file__).resolve().parents[4]


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


@dataclass(frozen=True)
class RenderSpec:
    width: int
    height: int
    frames: int
    fps: int = 30

    def __post_init__(self):
        require(
            type(self.width) is int
            and type(self.height) is int
            and (self.width, self.height) in ((1920, 1080), (1080, 1920)),
            "Unsupported render dimensions",
        )
        require(type(self.fps) is int and self.fps == 30, "Unsupported frame rate")
        require(
            type(self.frames) is int and 1 <= self.frames <= 3600,
            "Unsupported scene frame count",
        )

    @property
    def seconds(self):
        return self.frames / self.fps


def sha(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def run(args, cwd=None, capture=False, timeout=600):
    """Bound a trusted tool invocation and terminate its process group on abort."""
    env = {
        key: os.environ[key]
        for key in ("PATH", "HOME", "USER", "LOGNAME", "TMPDIR", "LANG", "LC_ALL")
        if key in os.environ
    }
    env["CI"] = "1"
    command = [str(arg) for arg in args]
    with subprocess.Popen(
        command,
        cwd=cwd,
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE if capture else None,
        start_new_session=True,
    ) as process:
        try:
            stdout, _ = process.communicate(timeout=timeout)
        except BaseException:
            # Descendants in this group receive the same termination signal.
            # Detached processes and filesystem/network access are not isolated.
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            process.communicate()
            raise
        if process.returncode:
            raise subprocess.CalledProcessError(
                process.returncode, command, output=stdout
            )
        return stdout


def probe(path):
    return json.loads(
        run(
            [
                "ffprobe", "-v", "error", "-count_frames",
                "-show_entries",
                "stream=codec_type,codec_name,width,height,avg_frame_rate,"
                "nb_read_frames,duration,sample_rate,channels,start_time:format=duration",
                "-of", "json", path,
            ],
            capture=True,
        )
    )


def verify_video(path, spec, narrated):
    data = probe(path)
    video = [s for s in data["streams"] if s["codec_type"] == "video"]
    audio = [s for s in data["streams"] if s["codec_type"] == "audio"]
    require(len(video) == 1, "Expected exactly one video stream")
    v = video[0]
    require(
        (v["width"], v["height"]) == (spec.width, spec.height)
        and v["avg_frame_rate"] == f"{spec.fps}/1"
        and int(v["nb_read_frames"]) == spec.frames
        and v["codec_name"] == "h264",
        "Unexpected rendered video dimensions, duration, frame rate or codec",
    )
    tolerance = 1 / spec.fps
    require(abs(float(v["duration"]) - spec.seconds) <= tolerance, "Video duration mismatch")
    require(abs(float(v.get("start_time", 0))) <= tolerance, "Video start offset")
    if narrated:
        require(len(audio) == 1, "Expected exactly one narration stream")
        a = audio[0]
        require(
            a["codec_name"] == "aac"
            and int(a["sample_rate"]) == 24000
            and a["channels"] == 1
            and abs(float(a["duration"]) - spec.seconds) <= tolerance
            and abs(float(a.get("start_time", 0))) <= tolerance,
            "Narration format or timing mismatch",
        )
    # A visual-only source may contain an upstream audio stream. Assembly
    # explicitly maps only its video and the verified original narration.
    require(
        abs(float(data["format"]["duration"]) - spec.seconds) <= tolerance,
        "Container duration mismatch",
    )
    return data



def normalize_exact_video_timestamps(raw, target, spec):
    """Assign CFR timestamps to existing frames, never repair missing frames.

    Callers that have measured action boundaries must additionally verify each
    partial render before invoking this function. Preserve the raw artifact.
    """
    require(raw != target and not target.exists() and not target.is_symlink(),
            "Normalized output must be new")
    data = probe(raw)
    require(len(data["streams"]) == 1 and data["streams"][0]["codec_type"] == "video",
            "Expected one silent source video stream")
    v = data["streams"][0]
    require((v["width"], v["height"], v["codec_name"]) == (spec.width, spec.height, "h264")
            and int(v["nb_read_frames"]) == spec.frames,
            "Source video format or exact frame count mismatch")
    run([
        "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-n", "-i", raw,
        "-map", "0:v:0", "-an", "-vf", f"settb=1/{spec.fps},setpts=N",
        "-r", str(spec.fps), "-fps_mode", "cfr", "-enc_time_base", f"1:{spec.fps}",
        "-c:v", "libx264", "-preset", "fast", "-crf", "18",
        "-pix_fmt", "yuv420p", "-video_track_timescale", "15360", target,
    ])
    return verify_video(target, spec, False)


def decoded_audio_sha(path):
    decoded = run(
        [
            "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", path,
            "-map", "0:a:0", "-c:a", "pcm_s16le", "-f", "s16le", "-",
        ],
        capture=True,
    )
    return hashlib.sha256(decoded).hexdigest()


def render_reviewed_silent(directory, cli, spec, *, require_browser_pass=False):
    """Render a prepared, reviewed composition; retain upstream audit evidence."""
    directory = directory.resolve(strict=True)
    require(ROOT != directory and ROOT not in directory.parents, "External staging required")
    require((directory / "index.html").is_file(), "Missing prepared composition")
    silent = directory / "silent.mp4"
    audit = directory / "browser-check.log"
    require(
        not silent.exists() and not silent.is_symlink()
        and not audit.exists() and not audit.is_symlink(),
        "Render output already exists",
    )
    run([cli, "lint"], cwd=directory)
    try:
        browser_check = run([cli, "check", "--json"], cwd=directory, capture=True)
        browser_check_exit = 0
    except subprocess.CalledProcessError as error:
        browser_check = error.stdout or b""
        browser_check_exit = error.returncode
    audit.write_bytes(browser_check)
    print(f"HyperFrames browser check exit: {browser_check_exit}", flush=True)
    if require_browser_pass:
        require(browser_check_exit == 0, f"Browser validation failed; inspect {audit}")
    started = time.monotonic()
    run(
        [cli, "render", "--output", silent, "--fps", str(spec.fps), "--quality", "high"],
        cwd=directory,
        timeout=1800,
    )
    render_seconds = round(time.monotonic() - started, 3)
    verify_video(silent, spec, False)
    return {
        "path": silent,
        "renderSeconds": render_seconds,
        "browserCheckExitCode": browser_check_exit,
        "browserCheckLogSha256": sha(audit),
    }


def attach_original_narration(silent, original, final, spec):
    """Copy original audio without re-encoding; verify exact decoded equality."""
    require(not final.exists() and not final.is_symlink(), "Final output already exists")
    verify_video(silent, spec, False)
    verify_video(original, spec, True)
    audio_hash = decoded_audio_sha(original)
    run([
        "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-n",
        "-i", silent, "-i", original, "-map", "0:v:0", "-map", "1:a:0",
        "-c", "copy", "-movflags", "+faststart", final,
    ])
    final_probe = verify_video(final, spec, True)
    require(decoded_audio_sha(final) == audio_hash, "Decoded narration changed")
    # Decode the entire final video, not only its stream headers.
    run([
        "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", final,
        "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-",
    ])
    return final_probe, audio_hash


def write_json(path, data):
    with path.open("x", encoding="utf-8") as file:
        json.dump(data, file, indent=2, ensure_ascii=False)
        file.write("\n")


def strict_json(data):
    def pairs(items):
        result = {}
        for key, value in items:
            require(key not in result, "Duplicate JSON key")
            result[key] = value
        return result

    def reject_constant(value):
        raise RuntimeError("Invalid JSON number")

    return json.loads(data, object_pairs_hook=pairs, parse_constant=reject_constant)


MAX_BYTES = 2 * 1024 * 1024


def checked_json(directory, name, digest):
    require(type(digest) is str and re.fullmatch(r"[a-f0-9]{64}", digest), "Invalid evidence digest: " + name)
    path = directory / name
    require(path.is_file() and not path.is_symlink() and 0 < path.stat().st_size <= MAX_BYTES,
            "Missing or invalid evidence: " + name)
    # Parse the same bytes whose digest was checked.
    import hashlib
    data = path.read_bytes()
    require(len(data) <= MAX_BYTES and hashlib.sha256(data).hexdigest() == digest,
            "Evidence digest mismatch: " + name)
    return strict_json(data), data
