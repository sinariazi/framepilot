#!/usr/bin/env python3
"""Historical narrated study; measured speech is provided by the video package."""
import argparse
import os
from pathlib import Path
from _production import load

_narration = load("narration")
from framepilot_video.narration import (
    RATE, SAMPLES_PER_FRAME, LEAD, TAIL, MODEL_SHA, VOICES_SHA,
    beat_timing, pcm_from_wav, timestamp, assemble,
)
from framepilot_video.architecture import validate_plan, render
from framepilot_video.runtime import ROOT, read_json, require

FIXTURE = Path(__file__).with_name("studies") / "aws-serverless-narrated-plan.json"


def synthesize(plan, tools, plan_source=FIXTURE):
    return _narration.synthesize(plan, tools, plan_source)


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
