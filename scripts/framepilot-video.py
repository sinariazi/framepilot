#!/usr/bin/env python3
"""Supported local entry point for FramePilot's reviewed technical video core."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "packages" / "video" / "python"))
from framepilot_video.cli import main

if __name__ == "__main__":
    main()
