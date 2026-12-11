"""Private native Manim graph backend, pending real-runtime qualification."""
import importlib.metadata
from pathlib import Path
import shutil
import sys
import tempfile
import time

from .artwork import LABELS, stage_assets
from .motion import compile_graph_motion
from .runtime import (ROOT, RenderSpec, normalize_exact_video_timestamps,
                      probe, require, run, sha, write_json)


def render_graph_motion(scene, cues, source, manifest, *, manifest_sha, scene_sha, cues_sha,
                        expected_receipts=None):
    compile_graph_motion(scene, cues, set(LABELS))
    require(importlib.metadata.version("manim") == "0.22.1"
            and importlib.metadata.version("cairosvg") == "2.9.1",
            "Unexpected native motion renderer versions")
    import cairosvg

    tmp = (ROOT / "tmp").resolve(strict=True)
    require(shutil.disk_usage(tmp).free >= 10 * 1024**3, "At least 10 GiB free required")
    require(sha(source / "manifest.json") == manifest_sha, "Catalog changed")
    target = Path(tempfile.mkdtemp(prefix="framepilot-graph-motion-", dir=tmp))
    print("Graph motion evidence:", target, flush=True)
    receipts = stage_assets(scene, target, source, manifest)
    require(all(r["selectionStatus"] == "HOLD" and r["rightsApproval"] is False
                for r in receipts), "Unexpected artwork approval")
    if expected_receipts is not None:
        require(receipts == expected_receipts, "Native artwork differs from retained catalog receipts")
    plan = compile_graph_motion(scene, cues, {r["concept"] for r in receipts})
    require(sha(source / "manifest.json") == manifest_sha, "Catalog changed")
    write_json(target / "asset-receipts.json", receipts)
    write_json(target / "compiled-motion.json", plan)
    artwork = target / "artwork"
    artwork.mkdir(mode=0o700)
    rasters = []
    for receipt in receipts:
        name = receipt["concept"].replace(":", "-")
        svg = target / "icons" / (name + ".svg")
        png = artwork / (name + ".png")
        data = svg.read_bytes()
        require(sha(svg) == receipt["sha256"], "Staged artwork changed")
        cairosvg.svg2png(bytestring=data, write_to=str(png), output_width=600, output_height=600)
        rasters.append({"concept": receipt["concept"], "svgSha256": receipt["sha256"],
                        "pngSha256": sha(png)})
    write_json(target / "raster-receipts.json", rasters)
    template = Path(__file__).with_name("manim_graph_scene.py")
    staged = target / template.name
    shutil.copyfile(template, staged)
    require(sha(staged) == sha(template), "Trusted scene source changed")
    started = time.monotonic()
    run([sys.executable, "-m", "manim", "render", "--renderer", "cairo", "--format", "mp4",
         "--resolution", "1920,1080", "--fps", "30", "--disable_caching",
         "--video-codec", "libx264", "--pixel-format", "yuv420p",
         "--media_dir", target / "media", "-o", "graph-motion", staged, "GraphMotion"],
        cwd=target, timeout=900)
    elapsed = round(time.monotonic() - started, 3)
    files = list((target / "media").rglob("graph-motion.mp4"))
    require(len(files) == 1, "Unexpected native graph output roster")
    raw = files[0]
    partials = sorted(raw.parent.rglob("uncached_*.mp4"))
    actions = plan["actions"]
    require(len(partials) == len(actions), "Unexpected native graph partial roster")
    segments = []
    for i, (part, action) in enumerate(zip(partials, actions)):
        require(part.name == f"uncached_{i:05d}.mp4", "Unexpected partial ordering")
        streams = probe(part)["streams"]
        require(len(streams) == 1 and streams[0]["codec_type"] == "video",
                "Unexpected partial stream roster")
        video = streams[0]
        require((video["width"], video["height"], video["codec_name"]) == (1920, 1080, "h264"),
                "Unexpected partial format")
        segments.append({"kind": action["kind"], "startFrame": action["startFrame"],
                         "endFrame": action["endFrame"], "actualFrames": int(video["nb_read_frames"]),
                         "sha256": sha(part)})
    frames = plan["endFrame"] - plan["startFrame"]
    write_json(target / "segment-qualification.json", {"segments": segments, "expectedFrames": frames})
    require(all(s["actualFrames"] == s["endFrame"] - s["startFrame"] for s in segments),
            "Native graph frame budget mismatch; inspect segment-qualification.json")
    silent = target / "silent.mp4"
    normalize_exact_video_timestamps(raw, silent, RenderSpec(1920, 1080, frames))
    write_json(target / "summary.json", {
        "scope": "private silent graph motion preview", "frames": frames,
        "startFrame": plan["startFrame"], "endFrame": plan["endFrame"], "fps": 30,
        "sceneSha256": scene_sha, "cuesSha256": cues_sha, "manifestSha256": manifest_sha,
        "compiledMotionSha256": sha(target / "compiled-motion.json"),
        "assetReceiptsSha256": sha(target / "asset-receipts.json"),
        "rasterReceiptsSha256": sha(target / "raster-receipts.json"),
        "segmentQualificationSha256": sha(target / "segment-qualification.json"),
        "rendererSourceSha256": sha(staged), "rawVideoSha256": sha(raw),
        "silentVideoSha256": sha(silent), "renderSeconds": elapsed,
        "hostedModelRequests": 0, "newLocalLLMRequests": 0, "newSpeechChunks": 0,
        "editorialApproval": False, "rightsApproval": False, "publicationAllowed": False,
    })
    return target
