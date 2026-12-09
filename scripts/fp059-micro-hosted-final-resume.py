#!/usr/bin/env python3
"""Continue one detached hosted micro section within its original reservation budget."""
import fcntl
import importlib.util
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "local_resume", ROOT / "scripts/fp059-micro-local-resume.py")
local = importlib.util.module_from_spec(spec)
spec.loader.exec_module(local)
run, require, release = local.run, local.require, local.release
BASE = "7399cd6df396ede7f438d219af4b8f2d6326ea7b"
PREFIX = ROOT / "tmp/fp059-micro-local-gRoBfp"
OUT = ROOT / "tmp/fp059-micro-hosted-section-20261207"
FLAG = "--authorize-final-scene-within-original-usd-0.12"
ALLOWED = {
    "packages/ai/src/documentary-micro.ts",
    "packages/ai/src/documentary-micro.test.ts",
    "packages/ai/src/documentary-micro-hosted-final-resume.ts",
}


def main():
    raise SystemExit("Historical Qwen4 live execution is retired; existing evidence remains available.")
    require(len(sys.argv) == 4 and sys.argv[1] == FLAG
            and sys.argv[2] == "--qualified-source"
            and re.fullmatch(r"[a-f0-9]{40}", sys.argv[3]),
            "Explicit hosted spend and qualified source required")
    head = sys.argv[3]
    require(run("git", "branch", "--show-current") == "main"
            and run("git", "rev-parse", "HEAD") == head
            and run("git", "rev-parse", "origin/main") == head
            and not run("git", "status", "--porcelain"),
            "Expected clean synchronized qualified source")
    run("git", "merge-base", "--is-ancestor", BASE, head)
    require(set(run("git", "diff", "--name-only", BASE, head, "--",
                    "apps", "packages", "examples", "package.json",
                    "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc",
                    "Dockerfile", ".dockerignore", "compose.yaml",
                    "tsconfig.json", "tsconfig.e2e.json", "vitest.config.ts",
                    "eslint.config.mjs").splitlines()) == ALLOWED,
            "Unexpected runtime delta")
    require(OUT.is_dir() and OUT.resolve() == OUT
            and not OUT.stat().st_mode & 0o077,
            "Original hosted benchmark unavailable")
    require(not any((OUT / name).exists() or (OUT / name).is_symlink()
                    for name in ("final-resume-binding.json", "final-resume-usage.jsonl",
                                 "final-resume-report.json", "final-resume-result.json",
                                 "visual-resume-result.json",
                                 "edit-resume-result.json", "resume-result.json",
                                 "micro-writer.lock", "result.json")),
            "Hosted continuation already attempted or writer busy")
    original = {path.name: local.digest(path) for path in OUT.iterdir()}
    require(set(original) == {"binding.json", "report.json", "usage.jsonl",
                              "resume-binding.json", "resume-report.json", "resume-usage.jsonl",
                              "edit-resume-binding.json", "edit-resume-report.json",
                              "edit-resume-usage.jsonl", "visual-resume-binding.json",
                              "visual-resume-report.json", "visual-resume-usage.jsonl"} |
            {f"checkpoint-{index:03d}.json" for index in range(1, 23)},
            "Unexpected original hosted evidence inventory")
    saved = json.loads((OUT / "checkpoint-022.json").read_text())
    plan = json.loads((OUT / "checkpoint-008.json").read_text())
    require(saved["input"] == plan["input"] and saved["plan"] == plan["plan"]
            and not plan["scenes"], "Frozen plan differs")
    require(saved["policy"] == "documentary-micro-v2"
            and saved["input"]["identity"]["provider"] == "vercel-ai-gateway"
            and len(saved["plan"]) == 8 and len(saved["scenes"]) == 7
            and all(scene["narration"]["pacingPolicy"] == "adaptive-section-v1"
                    and scene.get("visual") for scene in saved["scenes"]),
            "Expected eight objectives and seven complete frozen scenes")
    initial = json.loads((OUT / "report.json").read_text())
    require(initial["passed"] is False
            and initial["reservedRequests"] == initial["settledRequests"] == 11
            and initial["unknownRequests"] == initial["unresolvedRequests"] == 0
            and initial["usage"]["reservedNanoUsd"] == 23_224_320
            and initial["usage"]["estimatedReportedUsageNanoUsd"] == 602_820,
            "Original hosted report differs")
    previous = json.loads((OUT / "resume-report.json").read_text())
    require(previous["passed"] is False
            and previous["reservedRequests"] == previous["settledRequests"] == 2
            and previous["unknownRequests"] == previous["unresolvedRequests"] == 0
            and previous["retainedObjectives"] == 8
            and previous["retainedNarrations"] == previous["retainedVisuals"] == 0
            and previous["cumulativeReservedNanoUsd"] == 27_648_000
            and previous["cumulativeEstimatedNanoUsd"] == 734_340
            and previous["usage"]["reservedNanoUsd"] == 4_423_680
            and previous["usage"]["estimatedReportedUsageNanoUsd"] == 131_520,
            "Previous continuation report differs")
    edit = json.loads((OUT / "edit-resume-report.json").read_text())
    require(edit["passed"] is False
            and edit["reservedRequests"] == edit["settledRequests"] == 3
            and edit["unknownRequests"] == edit["unresolvedRequests"] == 0
            and edit["retainedObjectives"] == 8
            and edit["retainedNarrations"] == 1 and edit["retainedVisuals"] == 0
            and edit["cumulativeReservedNanoUsd"] == 34_283_520
            and edit["cumulativeEstimatedNanoUsd"] == 901_320
            and edit["usage"]["reservedNanoUsd"] == 6_635_520
            and edit["usage"]["estimatedReportedUsageNanoUsd"] == 166_980,
            "Draft-edit continuation report differs")
    visual = json.loads((OUT / "visual-resume-report.json").read_text())
    require(visual["passed"] is False
            and visual["reservedRequests"] == visual["settledRequests"] == 16
            and visual["unknownRequests"] == visual["unresolvedRequests"] == 0
            and visual["retainedObjectives"] == 8
            and visual["retainedNarrations"] == visual["retainedVisuals"] == 7
            and visual["cumulativeReservedNanoUsd"] == 69_672_960
            and visual["cumulativeEstimatedNanoUsd"] == 1_693_560
            and visual["usage"]["reservedNanoUsd"] == 35_389_440
            and visual["usage"]["estimatedReportedUsageNanoUsd"] == 792_240,
            "Visual continuation report differs")
    require(PREFIX.is_dir() and PREFIX.resolve() == PREFIX
            and not PREFIX.stat().st_mode & 0o077
            and not (PREFIX / "micro-writer.lock").exists(),
            "Local checkpoint directory unavailable or busy")
    prefix = {path.name: local.digest(path) for path in PREFIX.iterdir()}
    checkpoints = sorted(PREFIX.glob("checkpoint-*.json"))
    require(len(checkpoints) == 5, "Local checkpoint count differs")
    checkpoint = json.loads(checkpoints[-1].read_text())
    require(checkpoint["policy"] == "documentary-micro-v2"
            and checkpoint["input"]["identity"]["provider"] == "ollama"
            and len(checkpoint["plan"]) == 5 and not checkpoint["scenes"],
            "Unexpected local checkpoint")
    report = json.loads((PREFIX / "report-a275a980-b848-4817-a8f6-3c9c0aeae182.json").read_text())
    require(report["passed"] is False and report["retainedObjectives"] == 5
            and report["generationRequests"] == 3 and report["realHostedRequests"] == 0,
            "Local report differs")
    local.manifest()
    before = local.identities()
    db = before["db"][0]
    release.r.idle(db, "framepilot")
    release.old.pre.check_reservations(db, "framepilot")
    print("Resource sample:", local.resource_sample(), flush=True)
    require(local.resource_sample()["diskFreeGiB"] >= 18, "Insufficient disk space")
    print("Eight objectives and seven complete scenes retained; remaining reservation budget $0.05032704.",
          flush=True)
    result = 1
    try:
        process = subprocess.run(
            ["pnpm", "--filter", "@framepilot/ai", "exec", "tsx",
             "src/documentary-micro-hosted-final-resume.ts", FLAG],
            cwd=ROOT, stdin=subprocess.DEVNULL,
        )
        result = process.returncode
    finally:
        require(all(local.digest(OUT / name) == digest
                    for name, digest in original.items()),
                "Original hosted evidence changed")
        require({path.name: local.digest(path) for path in PREFIX.iterdir()} == prefix,
                "Local benchmark evidence changed")
        require(local.identities() == before, "Production service identities changed")
        release.r.idle(db, "framepilot")
        release.old.pre.check_reservations(db, "framepilot")
        local.manifest()
        require(run("git", "rev-parse", "HEAD") == head
                and not run("git", "status", "--porcelain"), "Repository changed")
        print("Original hosted/local evidence and production identities: UNCHANGED",
              flush=True)
        if OUT.is_dir():
            print("Hosted evidence directory:", OUT, flush=True)
            print("Durable checkpoints:", len(list(OUT.glob("checkpoint-*.json"))), flush=True)
            if result == 0:
                report = json.loads((OUT / "final-resume-report.json").read_text())
                require(report["passed"] is True
                        and report["retainedObjectives"] == report["retainedNarrations"] ==
                            report["retainedVisuals"] == 8
                        and report["unknownRequests"] == report["unresolvedRequests"] == 0
                        and report["reservedRequests"] == report["settledRequests"]
                        and report["originalBudgetNanoUsd"] == 120_000_000
                        and report["priorReservedNanoUsd"] == 69_672_960
                        and report["priorEstimatedNanoUsd"] == 1_693_560
                        and report["priorSettledRequests"] == 32
                        and 2 <= report["reservedRequests"] <= 4
                        and report["usage"]["budgetNanoUsd"] == 50_327_040
                        and report["cumulativeReservedNanoUsd"] ==
                            69_672_960 + report["usage"]["reservedNanoUsd"]
                        and report["cumulativeReservedNanoUsd"] <= 120_000_000
                        and not report["persistedToProduction"]
                        and not report["editorialApproval"]
                        and len(list(OUT.glob("checkpoint-*.json"))) == 24,
                        "Hosted section acceptance differs")
            else:
                print("No further paid continuation is authorized; inspect all five journals.", flush=True)
    raise SystemExit(result)


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
