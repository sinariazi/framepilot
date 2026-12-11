"""Stable local CLI for validated, source-backed architecture previews.

No hosted AI, arbitrary generated code, publication, database mutation or
implicit speech synthesis. The caller must explicitly select private review.
"""
import argparse
from collections import Counter
import json
import os
from pathlib import Path
import re
import tempfile

from .architecture import preflight_tools, render, validate_editorial, validate_plan
from .artwork import LABELS, stage_assets
from .narration import synthesize
from .official_index import validate_import
from .runtime import ROOT, checked_json, require, sha, write_json


def exact_catalog(directory, digest):
    directory = directory.resolve(strict=True)
    require(re.fullmatch(r"[a-f0-9]{64}", digest) is not None, "Invalid manifest digest")
    path = directory / "manifest.json"
    require(path.is_file() and not path.is_symlink() and sha(path) == digest,
            "Catalog manifest differs from reviewed fingerprint")
    manifest = validate_import(directory)
    require(sha(path) == digest, "Catalog manifest changed during validation")
    return directory, manifest


def exact_plan(path, digest):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size <= 65536,
            "Invalid bounded architecture plan file")
    plan, _ = checked_json(path.parent, path.name, digest)
    return validate_plan(plan)


def stage_catalog(source, manifest, concepts, target):
    require(len(concepts) == len(set(concepts)) and set(concepts) <= set(LABELS),
            "Unknown or duplicate concept")
    receipts = stage_assets({"nodes": [{"concept": c} for c in concepts]}, target, source, manifest)
    require(all(r["rightsApproval"] is False and r["selectionStatus"] == "HOLD" for r in receipts),
            "Unexpected source approval")
    write_json(target / "asset-receipts.json", receipts)
    return receipts


def parser():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="action", required=True)
    def catalog_options(command):
        command.add_argument("--import-dir", required=True, type=Path)
        command.add_argument("--manifest-sha256", required=True)
    verify = sub.add_parser("verify-catalog", help="Verify retained source identities and file digests")
    catalog_options(verify)
    stage = sub.add_parser("stage-catalog", help="Stage exact private-review artwork by semantic concept")
    catalog_options(stage)
    stage.add_argument("--concept", action="append", choices=sorted(LABELS), required=True)
    stage.add_argument("--private-review-preview", action="store_true", required=True)
    video = sub.add_parser("render-architecture", help="Render an exact reviewed data-only architecture plan")
    catalog_options(video)
    video.add_argument("--plan", type=Path, required=True)
    video.add_argument("--plan-sha256", required=True)
    video.add_argument("--tools", type=Path, required=True)
    video.add_argument("--editorial-plan", type=Path)
    video.add_argument("--editorial-sha256")
    video.add_argument("--narrate", action="store_true", help="Explicitly synthesize local Kokoro speech")
    video.add_argument("--private-review-preview", action="store_true", required=True)
    motion = sub.add_parser("render-graph-motion", help="Render one reviewed measured graph using the optional native Manim backend")
    catalog_options(motion)
    motion.add_argument("--scene", type=Path, required=True)
    motion.add_argument("--scene-sha256", required=True)
    motion.add_argument("--cues", type=Path, required=True)
    motion.add_argument("--cues-sha256", required=True)
    motion.add_argument("--private-review-preview", action="store_true", required=True)
    catalog_motion = sub.add_parser("render-catalog-graph", help="Compare native focused motion to one retained narrated catalog shot")
    catalog_options(catalog_motion)
    catalog_motion.add_argument("--render-dir", type=Path, required=True)
    catalog_motion.add_argument("--summary-sha256", required=True)
    catalog_motion.add_argument("--shot", type=int, required=True)
    catalog_motion.add_argument("--shot-report-sha256", required=True)
    catalog_motion.add_argument("--speech-report-sha256", required=True)
    catalog_motion.add_argument("--browser-report-sha256", required=True)
    catalog_motion.add_argument("--private-review-preview", action="store_true", required=True)
    return p


def main(argv=None):
    args = parser().parse_args(argv)
    os.umask(0o077)
    source, manifest = exact_catalog(args.import_dir, args.manifest_sha256)
    if args.action == "verify-catalog":
        print(json.dumps({"scope": "verified private source catalog",
                          "manifestSha256": args.manifest_sha256,
                          "assets": len(manifest["assets"]),
                          "providers": dict(Counter(r["providerPack"] for r in manifest["assets"])),
                          "rightsApproval": False, "publicationAllowed": False}, indent=2))
        return
    if args.action == "stage-catalog":
        target = Path(tempfile.mkdtemp(prefix="framepilot-catalog-", dir=(ROOT/"tmp").resolve(strict=True)))
        receipts = stage_catalog(source, manifest, args.concept, target)
        write_json(target/"summary.json", {"manifestSha256": args.manifest_sha256,
                   "assetReceiptsSha256": sha(target/"asset-receipts.json"),
                   "assetCount": len(receipts), "publicationAllowed": False})
        print("FRAMEPILOT CATALOG STAGED:", target)
        return
    if args.action == "render-graph-motion":
        from .motion import compile_graph_motion
        from .manim_backend import render_graph_motion
        scene, _ = checked_json(args.scene.parent, args.scene.name, args.scene_sha256)
        cues, _ = checked_json(args.cues.parent, args.cues.name, args.cues_sha256)
        compile_graph_motion(scene, cues, set(LABELS))
        target = render_graph_motion(scene, cues, source, manifest,
                                     manifest_sha=args.manifest_sha256,
                                     scene_sha=args.scene_sha256, cues_sha=args.cues_sha256)
        print("FRAMEPILOT PRIVATE GRAPH MOTION:", target)
        return
    if args.action == "render-catalog-graph":
        from .catalog_motion import render_catalog_graph
        target = render_catalog_graph(args.render_dir, source, manifest,
                                      manifest_sha=args.manifest_sha256, summary_sha=args.summary_sha256,
                                      shot_number=args.shot, shot_report_sha=args.shot_report_sha256,
                                      speech_report_sha=args.speech_report_sha256,
                                      browser_report_sha=args.browser_report_sha256)
        print("FRAMEPILOT PRIVATE CATALOG GRAPH COMPARISON:", target)
        return
    plan = exact_plan(args.plan, args.plan_sha256)
    editorial = None
    require(bool(args.editorial_plan) == bool(args.editorial_sha256), "Supply editorial plan and its fingerprint together")
    if args.editorial_plan:
        editorial, _ = checked_json(args.editorial_plan.parent, args.editorial_plan.name, args.editorial_sha256)
        validate_editorial(plan, editorial)
    tools = args.tools.resolve(strict=True)
    preflight_tools(tools)
    # Verify the exact artwork before generating speech. Do not retain duplicate
    # staged copies when this preflight succeeds.
    with tempfile.TemporaryDirectory(prefix="framepilot-catalog-preflight-", dir=tools) as scratch:
        stage_assets(plan, Path(scratch), source, manifest)
    require(sha(source/"manifest.json") == args.manifest_sha256, "Catalog changed")
    narration = None
    if args.narrate:
        require(plan["version"] == 2, "Measured narration requires a version-2 plan")
        plan, narration = synthesize(plan, tools, args.plan)
    require(sha(args.plan) == args.plan_sha256, "Reviewed plan changed")
    require(sha(source/"manifest.json") == args.manifest_sha256, "Catalog changed")
    target = render(plan, source, tools, narration, editorial)
    print("FRAMEPILOT PRIVATE ARCHITECTURE VIDEO:", target)


if __name__ == "__main__":
    main()
