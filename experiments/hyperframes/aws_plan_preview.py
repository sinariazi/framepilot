#!/usr/bin/env python3
"""Historical AWS plan entry point; shared compiler lives in framepilot_video."""
import argparse
import os
from pathlib import Path
from _production import load

load("architecture")
from framepilot_video.architecture import (
    LABELS, RELATIONS, IDENTIFIER, TEXT, CAPTION_TEXT, EDITORIAL_MODES,
    fields, bounded_list, validate_plan, stage_assets, d2_source,
    check_compiled_svg, route_overlay, validate_editorial, route_stage_plan,
    editorial_stage, document, render,
)
from framepilot_video.runtime import read_json, require

FIXTURE = Path(__file__).with_name("studies") / "aws-serverless-plan.json"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tools", type=Path, required=True)
    parser.add_argument("--import-dir", type=Path, required=True)
    parser.add_argument("--plan", type=Path, default=FIXTURE)
    parser.add_argument("--private-review-preview", action="store_true", required=True)
    args = parser.parse_args()
    os.umask(0o077)
    require(args.plan.stat().st_size <= 65536, "Plan exceeds size budget")
    render(validate_plan(read_json(args.plan)), args.import_dir.resolve(strict=True), args.tools.resolve(strict=True))


if __name__ == "__main__":
    main()
