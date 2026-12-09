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
BASE = "c3dcc57723ad4ff39e1684034015d763e8743b5c"
PREFIX = ROOT / "tmp/fp059-micro-local-gRoBfp"
OUT = ROOT / "tmp/fp059-micro-hosted-section-20261207"
FLAG = "--authorize-hosted-micro-resume-within-original-usd-0.12"
ALLOWED = {
    "packages/ai/src/documentary-micro-hosted-resume.ts",
    "packages/ai/src/documentary-micro-section.ts",
    "packages/ai/src/documentary-micro-section.test.ts",
    "packages/ai/src/documentary-micro.ts",
    "packages/ai/src/documentary-micro.test.ts",
    "packages/ai/src/documentary-micro-usage.ts",
    "packages/ai/src/documentary-micro-usage.test.ts",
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
                    for name in ("resume-binding.json", "resume-usage.jsonl",
                                 "resume-report.json", "resume-result.json",
                                 "micro-writer.lock", "result.json")),
            "Hosted continuation already attempted or writer busy")
    original = {path.name: local.digest(path) for path in OUT.iterdir()}
    require(set(original) == {"binding.json", "report.json", "usage.jsonl"} |
            {f"checkpoint-{index:03d}.json" for index in range(1, 9)},
            "Unexpected original hosted evidence inventory")
    saved = json.loads((OUT / "checkpoint-008.json").read_text())
    require(saved["policy"] == "documentary-micro-v2"
            and saved["input"]["identity"]["provider"] == "vercel-ai-gateway"
            and len(saved["plan"]) == 8 and not saved["scenes"],
            "Expected all eight hosted objectives and no accepted narration")
    initial = json.loads((OUT / "report.json").read_text())
    require(initial["passed"] is False
            and initial["reservedRequests"] == initial["settledRequests"] == 11
            and initial["unknownRequests"] == initial["unresolvedRequests"] == 0
            and initial["usage"]["reservedNanoUsd"] == 23_224_320
            and initial["usage"]["estimatedReportedUsageNanoUsd"] == 602_820,
            "Original hosted report differs")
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
    print("All eight hosted objectives retained; remaining reservation budget $0.09677568.",
          flush=True)
    result = 1
    try:
        process = subprocess.run(
            ["pnpm", "--filter", "@framepilot/ai", "exec", "tsx",
             "src/documentary-micro-hosted-resume.ts", FLAG],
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
                report = json.loads((OUT / "resume-report.json").read_text())
                require(report["passed"] is True
                        and report["retainedObjectives"] == report["retainedNarrations"] ==
                            report["retainedVisuals"] == 8
                        and report["unknownRequests"] == report["unresolvedRequests"] == 0
                        and report["reservedRequests"] == report["settledRequests"]
                        and report["originalBudgetNanoUsd"] == 120_000_000
                        and report["priorReservedNanoUsd"] == 23_224_320
                        and report["usage"]["budgetNanoUsd"] == 96_775_680
                        and report["cumulativeReservedNanoUsd"] ==
                            23_224_320 + report["usage"]["reservedNanoUsd"]
                        and report["cumulativeReservedNanoUsd"] <= 120_000_000
                        and not report["persistedToProduction"]
                        and not report["editorialApproval"]
                        and len(list(OUT.glob("checkpoint-*.json"))) == 24,
                        "Hosted section acceptance differs")
            else:
                print("No further paid continuation is authorized; inspect both journals.", flush=True)
    raise SystemExit(result)


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
