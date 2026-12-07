#!/usr/bin/env python3
"""Resume a detached, source-qualified local micro benchmark; never deploy."""
import fcntl
import hashlib
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
SOURCE = "d6a1c3f912296593e4e4c1c4e3e66e4c78028dba"
GUIDED_SOURCE = "a047f781d18e858bb81b6e3e352f0ad32548cd56"
GUIDED_FILES = {
    "packages/ai/src/documentary-micro-section.ts",
    "packages/ai/src/documentary-micro-section.test.ts",
    "packages/ai/src/documentary-micro-benchmark.ts",
}
SPEC = importlib.util.spec_from_file_location(
    "release", ROOT / "scripts/fp059-section-worker-release.py")
release = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(release)

run, require = release.run, release.require
MIN_DISK_GIB = 18
MIN_MEMORY_PERCENT = 40
MAX_SWAP_MIB = 8192
FIXTURE = ROOT / "tmp/fp059-hosted-section-corrected-20261207"
FIXTURE_HASH = "b99beacb7197afd05b74f1b3451dfcab22caab24795f58c1ffbf7ccd90c5c4a2"
JOURNAL = ROOT / "data/hosted-generation/300832b0-c440-4b2f-a777-32526901c7cf.jsonl"
JOURNAL_HASH = "ea67b526d2b957b70dd869c2964e520ba978e5fb40937ab1bdae1a62e4dac66d"


def resource_sample():
    disk = shutil.disk_usage(ROOT).free / 2**30
    pressure = run("memory_pressure")
    swap = run("sysctl", "vm.swapusage")
    free = re.search(r"System-wide memory free percentage:\s*(\d+)%", pressure)
    used = re.search(r"used\s*=\s*([\d.]+)\s*([MGT])", swap)
    require(free and used, "Cannot interpret resource diagnostics")
    used_mib = float(used[1]) * {"M": 1, "G": 1024, "T": 1048576}[used[2]]
    return {"diskFreeGiB": round(disk, 2), "memoryFreePercent": int(free[1]),
            "swapUsedMiB": used_mib}


def sufficient(sample):
    return (sample["diskFreeGiB"] >= MIN_DISK_GIB
            and sample["memoryFreePercent"] >= MIN_MEMORY_PERCENT
            and sample["swapUsedMiB"] <= MAX_SWAP_MIB)


def identities():
    result = {}
    for service in ("db", "studio", "worker"):
        cid = release.old.service_id(service)
        info = release.old.info(cid)
        require(info["State"]["Running"], "Production service stopped")
        result[service] = (cid, info["Image"], info["State"]["StartedAt"])
    return result


def digest(path):
    require(path.is_file() and not path.is_symlink(), "Unsafe evidence file")
    return hashlib.sha256(path.read_bytes()).hexdigest()


def manifest():
    require(len(release.b.verify_manifest(FIXTURE, FIXTURE_HASH)) == 14,
            "Hosted fixture evidence differs")
    require(digest(JOURNAL) == JOURNAL_HASH, "Hosted journal differs")


def main():
    require(len(sys.argv) in (3, 5) and sys.argv[1] == "--resume-local",
            "Use --resume-local DIRECTORY [--qualified-source COMMIT]")
    qualified = SOURCE
    if len(sys.argv) == 5:
        require(sys.argv[3] == "--qualified-source"
                and re.fullmatch(r"[a-f0-9]{64}|[a-f0-9]{40}", sys.argv[4]),
                "Expected full qualified commit identity")
        qualified = sys.argv[4]
        require(run("git", "merge-base", "--is-ancestor", GUIDED_SOURCE, qualified) == "",
                "Guided source is not an ancestor of qualification")
        require(set(run("git", "diff", "--name-only", GUIDED_SOURCE, qualified,
                        "--", "apps", "packages", "examples", "package.json",
                        "pnpm-lock.yaml", "pnpm-workspace.yaml").splitlines()) <= GUIDED_FILES,
                "Unexpected runtime changes after guided source")
        print("Operator-qualified source:", qualified, flush=True)
    raw = Path(sys.argv[2]).absolute()
    directory = raw.resolve()
    require(raw == directory and directory.parent == (ROOT / "tmp").resolve()
            and re.fullmatch(r"fp059-micro-local-[a-zA-Z0-9_-]+", directory.name)
            and directory.is_dir() and not directory.stat().st_mode & 0o077,
            "Expected private existing local benchmark directory")
    require(not (directory / "micro-writer.lock").exists()
            and not (directory / "micro-writer.lock").is_symlink(),
            "Writer lock exists; inspect before recovery")
    require(run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain")
            and run("git", "rev-parse", "HEAD") == run("git", "rev-parse", "origin/main"),
            "Expected clean synchronized main")
    require(not run("git", "diff", "--name-only", qualified, "HEAD", "--",
                    "apps", "packages", "examples", "package.json", "pnpm-lock.yaml",
                    "pnpm-workspace.yaml", ".npmrc", "Dockerfile", ".dockerignore",
                    "compose.yaml", "tsconfig.json", "tsconfig.e2e.json",
                    "vitest.config.ts", "eslint.config.mjs"),
            "Qualified runtime source changed; requalify first")
    require(run("git", "merge-base", "--is-ancestor", qualified, "HEAD") == "",
            "Qualified source is not an ancestor")
    manifest()
    checkpoints = sorted(directory.glob("checkpoint-*.json"))
    require(checkpoints and len(checkpoints) <= 24, "No valid checkpoint prefix")
    latest = json.loads(checkpoints[-1].read_text())
    require(latest["policy"] == "documentary-micro-v2", "Unexpected checkpoint policy")
    prefix = {path.name: digest(path) for path in directory.iterdir()}
    before = identities()
    db = before["db"][0]
    release.r.idle(db, "framepilot")
    release.old.pre.check_reservations(db, "framepilot")
    release.live.post.binding.build.recovery.listener_clear()
    require(run("ollama", "ps").splitlines()[1:] == [], "Ollama model already loaded")
    sample = resource_sample()
    print("Local inference resource preflight:", sample, flush=True)
    require(sufficient(sample),
            "Local inference resource gate failed; close unused applications and retry")
    if sample["swapUsedMiB"] > 6144:
        print("Warning: retained swap exceeds Docker build limit; "
              "only the detached local inference gate is applicable.", flush=True)
    print("Evidence directory:", directory, flush=True)
    print("Retained checkpoints:", len(checkpoints), flush=True)
    result = 1
    try:
        process = subprocess.run(
            ["pnpm", "--filter", "@framepilot/ai", "exec", "tsx",
             "src/documentary-micro-benchmark.ts", "--resume-local", str(directory)],
            cwd=ROOT, stdin=subprocess.DEVNULL,
        )
        result = process.returncode
    finally:
        require(all(digest(directory / name) == value for name, value in prefix.items()),
                "Original benchmark evidence changed")
        require(identities() == before, "Production service identity changed")
        release.r.idle(db, "framepilot")
        release.old.pre.check_reservations(db, "framepilot")
        manifest()
        require(not run("git", "status", "--porcelain"), "Repository changed")
        print("Original benchmark evidence: UNCHANGED", flush=True)
        print("Production identities: UNCHANGED", flush=True)
        print("Hosted evidence: UNCHANGED", flush=True)
        final_sample = resource_sample()
        print("Local inference resource sample after run:", final_sample, flush=True)
        if not sufficient(final_sample):
            print("Warning: resource limits exceeded; do not resume until pressure recovers.",
                  flush=True)
        files = sorted(directory.glob("checkpoint-*.json"))
        latest = json.loads(files[-1].read_text())
        objectives = len(latest["plan"])
        narrations = len(latest["scenes"])
        visuals = sum(bool(scene.get("visual")) for scene in latest["scenes"])
        require(len(files) == objectives + narrations + visuals, "Checkpoint count differs")
        print(json.dumps({"objectives": objectives, "narrations": narrations,
                          "visuals": visuals, "checkpointCount": len(files),
                          "newCheckpoints": len(files) - len(checkpoints)}, indent=2))
        reports = sorted(directory.glob("report-*.json"),
                         key=lambda item: item.stat().st_mtime_ns)
        if reports and reports[-1].name not in prefix:
            print("New invocation report:", reports[-1].name, flush=True)
            print(reports[-1].read_text(), flush=True)
        else:
            print("No new invocation report.", flush=True)
    raise SystemExit(result)


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
