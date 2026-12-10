#!/usr/bin/env python3
"""Private, authored HyperFrames comparison; never an approved candidate."""

import argparse
import hashlib
import html
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
TEMPLATE = Path(__file__).with_name("agent-tool.html")
FPS = 30
FRAMES = 708
SECONDS = FRAMES / FPS
PCM_SHA = "ec61efe90100900354950168b9ed77135aa0436db49ee1021d6f414afebbced9"
SRT_SHA = "dd200e27251d40edddc8819411cf0b8a92add4b0172aa85a41c375312b863035"
VTT_SHA = "934b13f0232df2e9e038431f567cda1c9bb061bf17af89e1677659b88c785812"
CANDIDATE_SHA = "14171685c7d8d5dbf883c3be8682c7cbb23db40e92955950c8309a2a2f1a985e"
RUN_SHA = "c7fad9301f73a70b105932be0c9cc8d2bdaa453f736db9a87c923d5371c7f7c7"
BASELINES = {
    "landscape": {
        "size": (1920, 1080),
        "video": "78621961a3ff836290700a81970a10805aa059e85f8c33947aaf0f26332f4e6c",
        "props": "5cddbb0f4bfaf2f44b2d040e5bab33a54995f8e8c3430ca389888d7fbfe8d5a6",
    },
    "portrait": {
        "size": (1080, 1920),
        "video": "421e73d7ec8c08dfe6e2aa2382831f104d29eddd355acc46bed94fb7c5048b41",
        "props": "ab37a9250e9af3acf0ae3b9e577509e4b8280727c302e2e738eb8770eb182e1f",
    },
}


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def sha(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def run(args, cwd=None, capture=False, timeout=600):
    # No FramePilot model/provider environment is inherited by the render tools.
    # This is not a security sandbox: only reviewed, repository-authored HTML
    # is allowed in this experiment. Do not execute arbitrary model output.
    env = {
        key: os.environ[key]
        for key in ("PATH", "HOME", "USER", "LOGNAME", "TMPDIR", "LANG", "LC_ALL")
        if key in os.environ
    }
    env["CI"] = "1"
    return subprocess.run(
        [str(arg) for arg in args],
        cwd=cwd,
        env=env,
        check=True,
        stdout=subprocess.PIPE if capture else None,
        timeout=timeout,
    ).stdout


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


def verify_video(path, orientation, narrated):
    data = probe(path)
    video = [s for s in data["streams"] if s["codec_type"] == "video"]
    audio = [s for s in data["streams"] if s["codec_type"] == "audio"]
    require(len(video) == 1, "Expected exactly one video stream")
    v = video[0]
    require(
        (v["width"], v["height"]) == BASELINES[orientation]["size"]
        and v["avg_frame_rate"] == "30/1"
        and int(v["nb_read_frames"]) == FRAMES
        and v["codec_name"] == "h264",
        "Unexpected rendered video dimensions, duration, frame rate or codec",
    )
    require(abs(float(v["duration"]) - SECONDS) <= 1 / FPS, "Video duration mismatch")
    require(abs(float(v.get("start_time", 0))) <= 1 / FPS, "Video start offset")
    if narrated:
        require(len(audio) == 1, "Expected exactly one narration stream")
        a = audio[0]
        require(
            a["codec_name"] == "aac"
            and int(a["sample_rate"]) == 24000
            and a["channels"] == 1
            and abs(float(a["duration"]) - SECONDS) <= 1 / FPS
            and abs(float(a.get("start_time", 0))) <= 1 / FPS,
            "Narration format or timing mismatch",
        )
    require(
        abs(float(data["format"]["duration"]) - SECONDS) <= 1 / FPS,
        "Container duration mismatch",
    )
    return data


def decoded_audio_sha(path):
    decoded = run(
        [
            "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", path,
            "-map", "0:a:0", "-c:a", "pcm_s16le", "-f", "s16le", "-",
        ],
        capture=True,
    )
    return hashlib.sha256(decoded).hexdigest()


def verify_baseline(directory, orientation):
    expected = BASELINES[orientation]
    require(directory.is_dir(), f"Missing baseline directory: {directory}")
    report = read_json(directory / "verification.json")
    require(
        report["originalStatus"] == "rejected"
        and report["diagnosticCandidateIndex"] == 1
        and report["scope"] == "private rejected-candidate diagnostic, NOT approved or eligible"
        and report["newHostedRequests"] == 0
        and report["frames"] == FRAMES
        and report["fps"] == FPS
        and (report["width"], report["height"]) == expected["size"]
        and len(report["scenes"]) == 1
        and report["scenes"][0]["candidateSha256"] == CANDIDATE_SHA
        and report["scenes"][0]["runSha256"] == RUN_SHA,
        "Not the fixed historical diagnostic candidate",
    )
    for name, field, digest in (
        ("rejected-diagnostic.mp4", "videoSha256", expected["video"]),
        ("render-props.json", "propsSha256", expected["props"]),
        ("narration.pcm", "narrationPcmSha256", PCM_SHA),
        ("captions.srt", "srtSha256", SRT_SHA),
        ("captions.vtt", "vttSha256", VTT_SHA),
    ):
        require(
            report[field] == digest and sha(directory / name) == digest,
            f"Baseline evidence mismatch: {name}",
        )
    require(
        (directory / "narration.pcm").stat().st_size == 566400 * 2,
        "Unexpected narration sample count",
    )
    props = read_json(directory / "render-props.json")
    cues = props["scenes"][0]["source"]["captions"]
    require(
        [(c["startMs"], c["endMs"]) for c in cues]
        == [
            (0, 3800), (3800, 6840), (6840, 10680), (10680, 13520),
            (13520, 16350), (16350, 18220), (18220, 21540), (21540, 23360),
        ],
        "Unexpected measured caption clock",
    )
    verify_video(directory / "rejected-diagnostic.mp4", orientation, True)
    return report, cues


def prepare(directory, orientation, cues, gsap):
    directory.mkdir(mode=0o700)
    width, height = BASELINES[orientation]["size"]
    captions = []
    for i, cue in enumerate(cues):
        start = cue["startMs"] / 1000
        duration = (cue["endMs"] - cue["startMs"]) / 1000
        captions.append(
            f'<div id="caption-{i}" class="clip caption" data-start="{start:.3f}" '
            f'data-duration="{duration:.3f}" data-track-index="2">'
            f'{html.escape(cue["text"])}</div>'
        )
    document = TEMPLATE.read_text(encoding="utf-8")
    for marker, value in (
        ("__WIDTH__", str(width)),
        ("__HEIGHT__", str(height)),
        ("__ORIENTATION__", orientation),
        ("__CAPTIONS__", "\n      ".join(captions)),
    ):
        require(marker in document, f"Missing template marker: {marker}")
        document = document.replace(marker, value)
    (directory / "index.html").write_text(document, encoding="utf-8")
    shutil.copyfile(gsap, directory / "gsap.min.js")


def benchmark(orientation, baseline, directory, cli, gsap):
    report, cues = verify_baseline(baseline, orientation)
    prepare(directory, orientation, cues, gsap)
    for name in ("captions.srt", "captions.vtt"):
        shutil.copyfile(baseline / name, directory / name)
    run([cli, "lint"], cwd=directory)
    # The upstream browser audit is additional diagnostic evidence, not an
    # approval receipt. Preserve failures and still render a private comparison.
    try:
        browser_check = run([cli, "check", "--json"], cwd=directory, capture=True)
        browser_check_exit = 0
    except subprocess.CalledProcessError as error:
        browser_check = error.stdout or b""
        browser_check_exit = error.returncode
    (directory / "browser-check.log").write_bytes(browser_check)
    print(f"HyperFrames browser check exit: {browser_check_exit}", flush=True)
    started = time.monotonic()
    silent = directory / "silent.mp4"
    run(
        [cli, "render", "--output", silent, "--fps", str(FPS), "--quality", "high"],
        cwd=directory,
        timeout=1800,
    )
    render_seconds = round(time.monotonic() - started, 3)
    verify_video(silent, orientation, False)
    final = directory / "hyperframes-diagnostic.mp4"
    original = baseline / "rejected-diagnostic.mp4"
    # Preserve the already encoded original narration; do not synthesize or
    # re-encode it, and do not give the HTML renderer private audio media.
    run([
        "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-n",
        "-i", silent, "-i", original, "-map", "0:v:0", "-map", "1:a:0",
        "-c", "copy", "-movflags", "+faststart", final,
    ])
    final_probe = verify_video(final, orientation, True)
    audio_hash = decoded_audio_sha(original)
    require(decoded_audio_sha(final) == audio_hash, "Decoded narration changed")
    result = {
        "scope": "private authored backend comparison, NOT approved or eligible",
        "backend": "hyperframes",
        "orientation": orientation,
        "authoring": "reviewed static benchmark; no automatic AI generation",
        "newHostedModelRequests": 0,
        "baselineVideoSha256": report["videoSha256"],
        "baselinePropsSha256": report["propsSha256"],
        "baselineRenderElapsedMs": report["elapsedMs"],
        "baselineNarrationPcmSha256": PCM_SHA,
        "identicalDecodedNarrationSha256": audio_hash,
        "captionSrtSha256": sha(directory / "captions.srt"),
        "captionVttSha256": sha(directory / "captions.vtt"),
        "compositionSha256": sha(directory / "index.html"),
        "gsapSha256": sha(directory / "gsap.min.js"),
        "videoSha256": sha(final),
        "renderSeconds": render_seconds,
        "browserCheckExitCode": browser_check_exit,
        "browserCheckLogSha256": sha(directory / "browser-check.log"),
        "probe": final_probe,
        "editorialApproval": False,
    }
    (directory / "benchmark-report.json").write_text(
        json.dumps(result, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(result, indent=2), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--landscape", type=Path, required=True)
    parser.add_argument("--portrait", type=Path, required=True)
    parser.add_argument("--tools", type=Path, required=True)
    args = parser.parse_args()
    os.umask(0o077)
    tools = args.tools.resolve()
    require(tools != ROOT and ROOT not in tools.parents, "Tooling must be outside FramePilot")
    modules = tools / "node_modules"
    cli = modules / ".bin" / "hyperframes"
    gsap = modules / "gsap" / "dist" / "gsap.min.js"
    require(cli.is_file() and gsap.is_file(), "Missing local benchmark tooling")
    versions = {
        name: read_json(modules / name / "package.json")["version"]
        for name in ("hyperframes", "gsap")
    }
    require(
        versions == {"hyperframes": "0.10.25", "gsap": "3.14.2"},
        f"Unexpected benchmark tooling: {versions}",
    )
    tmp = (ROOT / "tmp").resolve()
    require(tmp.is_dir(), "FramePilot tmp directory is missing")
    sources = {"landscape": args.landscape.resolve(), "portrait": args.portrait.resolve()}
    require(all(p.parent == tmp for p in sources.values()), "Use retained local diagnostic directories")
    # Validate both immutable inputs before starting either render.
    for orientation, source in sources.items():
        verify_baseline(source, orientation)
    target = Path(tempfile.mkdtemp(prefix="fp060-hyperframes-benchmark-", dir=tmp))
    print(f"Benchmark target: {target}", flush=True)
    (target / "toolchain.json").write_text(
        json.dumps({
            **versions,
            "node": run(["node", "--version"], capture=True).decode().strip(),
            "lockSha256": sha(tools / "package-lock.json"),
            "sourceCommit": run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture=True).decode().strip(),
        }, indent=2) + "\n",
        encoding="utf-8",
    )
    # Keep upstream CLI working directories outside the workspace as well.
    # Copy completed, verified evidence back without touching the old baseline.
    staging = Path(tempfile.mkdtemp(prefix="render-", dir=tools))
    print(f"Private render staging: {staging}", flush=True)
    for orientation, source in sources.items():
        benchmark(orientation, source, staging / orientation, cli, gsap)
        shutil.copytree(staging / orientation, target / orientation)
    print(f"FP-060 HYPERFRAMES AUTHORED COMPARISON RENDERED: {target}")
    print("Technical evidence only; editorial approval and automatic authoring NOT established.")


if __name__ == "__main__":
    main()
