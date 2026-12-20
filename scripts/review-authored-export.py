#!/usr/bin/env python3
"""Retain review evidence from a real exported film; never approve it."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile


def run(*args):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, text=True).stdout


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path)
    args = parser.parse_args()
    video = args.video.resolve(strict=True)
    root = Path(__file__).resolve().parents[1]
    (root / "tmp").mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix="authored-export-review-", dir=root / "tmp"))
    probe = json.loads(run("ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(video)))
    (out / "probe.json").write_text(json.dumps(probe, indent=2) + "\n")
    visual = next(s for s in probe["streams"] if s["codec_type"] == "video")
    audio = next(s for s in probe["streams"] if s["codec_type"] == "audio")
    if visual["codec_name"] != "h264" or audio["codec_name"] != "aac":
        raise RuntimeError("Expected H.264 and AAC export")
    if (visual["width"], visual["height"]) not in ((1080, 1920), (1920, 1080)):
        raise RuntimeError("Unexpected export dimensions")
    run("ffmpeg", "-v", "error", "-xerror", "-i", str(video), "-f", "null", "-")
    # Full clip at 360px wide, and a frame per second for readability review.
    # Source remains unchanged; contact sheets are not the sole acceptance evidence.
    run("ffmpeg", "-v", "error", "-i", str(video), "-vf", "fps=1,scale=360:-2",
        str(out / "phone-%04d.png"))
    with video.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    report = {
        "source": str(video),
        "sha256": digest,
        "durationSec": float(probe["format"]["duration"]),
        "dimensions": [visual["width"], visual["height"]],
        "decoded": True,
        "phoneFrames": len(list(out.glob("phone-*.png"))),
        "editorialApproval": False,
        "decision": "HOLD until human playback and approved-script comparison",
        "reviewChecklist": [
            "Read labels at phone width; inspect clipping, whitespace and hierarchy.",
            "Watch every movement and phase boundary; no future tokens or label crossings.",
            "Compare spoken approved narration and every burnt-in caption.",
            "Verify evidence provenance, semantic meaning and composition variety.",
            "Review the full final export; frame samples alone cannot prove motion quality.",
        ],
    }
    (out / "review.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({"directory": str(out), **report}, indent=2))


if __name__ == "__main__":
    main()
