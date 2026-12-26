#!/usr/bin/env python3
"""Isolated actual-renderer motion qualification; never grants publication approval."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import os

ROOT = Path(__file__).resolve().parents[1]

def run(args, cwd=ROOT):
    subprocess.run(args, cwd=cwd, check=True)

def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("request", type=Path)
    parser.add_argument("--portrait", action="store_true")
    args = parser.parse_args()
    request = json.loads(args.request.read_text())
    scenes = request["authoredStoryboard"]["scenes"]
    cases = []
    for scene in scenes:
        props = scene["props"]
        direction = props.get("storybook", {}).get("direction", {})
        plan = direction.get("compositionPlan", {})
        if plan.get("coordinated") is not True:
            continue
        cases.append((scene, scene["id"] if plan.get("performance") else plan.get("activity", direction.get("shot"))))
    if not cases:
        raise SystemExit("No coordinated illustrated cases found")
    (ROOT / "tmp").mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix="editorial-capability-", dir=ROOT / "tmp"))
    report = {"status":"HOLD", "timing":"synthetic caption anchors; not measured narration", "requestSha256":digest(args.request), "cases":[], "unsupportedOrUnqualified":["profile anatomy", "three-quarter anatomy", "sitting", "sleeping", "cinematic camera", "production audio synchronisation"], "editorialApproval":False}
    def save():
        (out / "report.json").write_text(json.dumps(report,indent=2)+"\n")
    save()
    print("Evidence:", out, flush=True)
    for i,(scene,activity) in enumerate(cases,1):
        name = f"{i:02d}-{activity}"
        folder = out / name
        folder.mkdir()
        fmt = {"width":1080 if args.portrait else 1920,"height":1920 if args.portrait else 1080,"fps":30}
        props = folder / "props.json"
        props.write_text(json.dumps({"composition":scene["props"],"format":fmt,"frames":240}))
        physical = subprocess.check_output(["pnpm","--filter","@framepilot/ai","exec","tsx",str(ROOT / "packages/video/src/editorial-physical-validation-cli.ts"),str(props)], cwd=ROOT, text=True)
        physical_report = json.loads(physical)
        (folder / "physical-report.json").write_text(json.dumps(physical_report,indent=2)+"\n")
        clip = folder / "motion.mp4"
        cmd = ["pnpm","--filter","@framepilot/video","exec","remotion","render","src/editorial-qualification-entry.tsx","EditorialCapabilityProbe",str(clip),"--props="+str(props),"--codec=h264","--concurrency=1","--muted"]
        browser = os.environ.get("REMOTION_BROWSER_EXECUTABLE")
        if browser:
            cmd.append("--browser-executable="+browser)
        run(cmd)
        run(["ffmpeg","-v","error","-xerror","-i",str(clip),"-f","null","-"])
        run(["ffmpeg","-v","error","-i",str(clip),"-vf","fps=4,scale=480:-2",str(folder / "frame-%03d.png")])
        report["cases"].append({"case":name,"scene":scene["id"],"clip":str(clip),"sha256":digest(clip),"decoded":True,"visualReview":"PENDING","physical":physical_report})
        save()
    report["status"]="RENDERED_AWAITING_VISUAL_REVIEW"
    save()
    print("Review every clip at normal speed and inspect extracted frames:",out)

if __name__ == "__main__":
    main()
