#!/usr/bin/env python3
"""Qualify native silent exports using the accepted FP-057 actual AI plans."""
import hashlib
import importlib.util
import json
import os
import re
import signal
import subprocess
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
BASE = "0bb7d57adb76dd703cb24f0ece6b32747b434da7"
PRIOR = ROOT / "tmp/fp057-slice6b-q9zhhb1u"
PRIOR_HASH = "354207c297b2fd96a0958a9f6f5c29993b7c10c3c2fe3dbc34714991bc0cb6c8"


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def save(path, value):
    with path.open("x", encoding="utf-8") as stream:
        json.dump(value, stream, indent=2)
        stream.write("\n")


def run(*args):
    return subprocess.check_output(
        args, cwd=ROOT, stdin=subprocess.DEVNULL, text=True, timeout=60
    ).strip()


def logged(args, path, timeout):
    print("Running:", " ".join(map(str, args)), flush=True)
    with path.open("xb") as stream:
        child = subprocess.Popen(
            args, cwd=ROOT, stdin=subprocess.DEVNULL, stdout=stream,
            stderr=subprocess.STDOUT, start_new_session=True,
        )
        try:
            code = child.wait(timeout=timeout)
        except BaseException:
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            child.wait(timeout=30)
            raise
    if code:
        print(path.read_text(errors="replace")[-6000:], flush=True)
        raise RuntimeError(f"Command failed ({code}); see {path}")


def main():
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected clean synchronized main")
    run("git", "merge-base", "--is-ancestor", BASE, head)
    allowed = {"todo.md", "docs/object-animations.md", "scripts/fp057-native-exports.py"}
    require(set(run("git", "diff", "--name-only", BASE, head).splitlines()) <= allowed,
            "Unexpected change to accepted runtime source")
    require(run("uname", "-m") == "arm64"
            and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected local environment")
    require(PRIOR.is_dir() and PRIOR.resolve() == PRIOR, "Missing or unsafe AI evidence")
    manifest = PRIOR / "SHA256SUMS"
    require(manifest.is_file() and not manifest.is_symlink()
            and digest(manifest) == PRIOR_HASH, "Accepted evidence manifest mismatch")
    seen = set()
    for line in manifest.read_text().splitlines():
        sha, name = line.split("  ", 1)
        require(re.fullmatch(r"[a-f0-9]{64}", sha)
                and Path(name).name == name and name not in seen
                and name not in (".", "..", "SHA256SUMS"), "Unsafe evidence entry")
        path = PRIOR / name
        require(path.is_file() and not path.is_symlink() and digest(path) == sha,
                "Evidence checksum mismatch: " + name)
        seen.add(name)
    require({"ai-agent.json", "ai-distributed.json", "ai-report.json", "outcome.json",
             "production-before.json", "production-after.json", "actual-local-ai.log"} <= seen,
            "Incomplete accepted evidence")
    prior = read(PRIOR / "outcome.json")
    require(prior["commit"] == BASE and prior["task"] == "FP-057"
            and prior["slice"] == "6b" and prior["passed"] is True
            and set(prior["checks"]) == {"priorEvidence", "actualProvider",
                                         "orderedPacketFlows", "modelReleased", "productionUnchanged"}
            and all(value is True for value in prior["checks"].values())
            and prior["syntheticFallback"] is False
            and prior["productionDeploymentPerformed"] is False, "Prior outcome not accepted")
    report = read(PRIOR / "ai-report.json")
    require(report["promptVersion"] == "object-animation-1.2.0"
            and report["actualProvider"] is True and report["syntheticFallback"] is False
            and report["installed"]["name"] == "qwen3:4b"
            and len(report["outcomes"]) == 2, "Unexpected AI report")
    cases = {}
    for name, dimensions in (("agent", (1920, 1080)), ("distributed", (1080, 1920))):
        data = read(PRIOR / f"ai-{name}.json")
        record = data["record"]
        require(record in report["outcomes"] and record["name"] == name
                and record["passed"] is True and record["orderedCoverage"] is True
                and record["relevantPackets"] is True and record["model"] == "qwen3:4b",
                "Unqualified AI plan: " + name)
        board = data["applied"]
        expected = data["storyboard"]
        animation = data["result"]["objectAnimation"]
        require(len(expected["scenes"]) == 1, "Expected one fixture scene")
        expected["scenes"][0]["objectAnimation"] = animation
        require(board == expected, "Applied storyboard changed beyond animation")
        events = animation["plan"]["events"]
        require(animation["fps"] == 30 and animation["plan"]["durationInFrames"] == 450
                and board["format"]["fps"] == 30
                and (board["format"]["width"], board["format"]["height"]) == dimensions
                and board["scenes"][0]["estimatedDurationSec"] == 15
                and all(event["type"] == "packet" for event in events)
                and [e["from"] + ":" + e["to"] for e in events] == record["packetEdges"]
                and record["packetEdges"] == record["requiredEdges"], "Unexpected fixture plan")
        cases[name] = (board, events)

    spec = importlib.util.spec_from_file_location("binding", ROOT / "scripts/fp038-brand-binding.py")
    require(spec is not None and spec.loader is not None, "Missing production checks")
    binding = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(binding)
    binding.build.fixture_clear()
    binding.build.resources(20)
    before = binding.fingerprint()
    require(before == read(PRIOR / "production-after.json"), "Production baseline changed")
    out = Path(tempfile.mkdtemp(prefix="fp057-native-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)

    # Reuse the production CLI's manifest and ffprobe validators without writing data/cli.
    helper = out / "native-verify.mts"
    helper.write_text('''import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { prepareRender, verifyProbe } from "../../apps/cli/src/workflow.ts";
const [mode, dir, root, name] = process.argv.slice(2);
if (!dir || !root || !name) throw new Error("Missing arguments");
const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const write = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value, null, 2) + "\\n", {flag: "wx"});
if (mode === "prepare") {
  const prepared = prepareRender("fp057-" + name, read(resolve(dir, "storyboard.json")), read(resolve(root, "examples/theme.json")));
  write(resolve(dir, "manifest.json"), prepared.manifest);
  writeFileSync(resolve(dir, "render-props.json"), prepared.propsJson, {flag: "wx"});
} else if (mode === "probe") {
  write(resolve(dir, "verified-probe.json"), verifyProbe(read(resolve(dir, "ffprobe.json")), read(resolve(dir, "manifest.json"))));
} else throw new Error("Unsupported mode");
''', encoding="utf-8")

    checks = {"priorEvidence": True}
    results = {}
    failure = None
    try:
        for name, (board, events) in cases.items():
            directory = out / name
            directory.mkdir()
            save(directory / "storyboard.json", board)
            cli = ["pnpm", "--filter", "@framepilot/cli", "exec", "tsx", str(helper)]
            logged(cli + ["prepare", str(directory), str(ROOT), name], directory / "prepare.log", 120)
            frozen = read(directory / "manifest.json")
            require(frozen["durationInFrames"] == 450 and frozen["format"] == board["format"]
                    and len(frozen["scenes"]) == 1 and frozen["scenes"][0]["scene"] == board["scenes"][0]
                    and frozen["scenes"][0]["startFrame"] == 0
                    and frozen["scenes"][0]["durationInFrames"] == 450, "Compiled manifest changed plan")
            props = directory / "render-props.json"
            props_sha = digest(props)
            video = directory / "video.mp4"
            logged(["pnpm", "--filter", "@framepilot/video", "exec", "remotion", "render",
                    "src/entry.ts", "FramePilot", str(video), "--props=" + str(props),
                    "--codec=h264", "--pixel-format=yuv420p", "--concurrency=1",
                    "--disallow-parallel-encoding", "--muted"], directory / "render.log", 900)
            require(video.is_file() and video.stat().st_size > 0
                    and digest(props) == props_sha, "Missing video or changed props")
            logged(["ffprobe", "-v", "error", "-show_entries",
                    "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames:format=duration",
                    "-of", "json", str(video)], directory / "ffprobe.json", 30)
            logged(cli + ["probe", str(directory), str(ROOT), name], directory / "verify.log", 120)
            logged(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", str(video),
                    "-map", "0:v:0", "-f", "null", "-"], directory / "decode.log", 180)
            samples = []
            for index, event in enumerate(events, 1):
                frame = (event["startFrame"] + event["endFrame"] - 1) // 2
                png = directory / f"packet-{index:02d}-frame-{frame:03d}.png"
                logged(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", str(video),
                        "-vf", f"select=eq(n\\,{frame})", "-frames:v", "1",
                        "-update", "1", "-n", str(png)], directory / f"packet-{index:02d}.log", 90)
                require(png.is_file() and png.stat().st_size > 0, "Missing packet sample")
                samples.append({"edge": event["from"] + ":" + event["to"], "frame": frame,
                                "file": png.name, "sha256": digest(png)})
            require(len({sample["sha256"] for sample in samples}) == len(samples),
                    "Packet sample frames are not distinct")
            results[name] = {"probe": read(directory / "verified-probe.json"),
                             "videoSha256": digest(video), "propsSha256": props_sha,
                             "packetSamples": samples, "decodePassed": True}
            checks[name + "NativeExport"] = True
    except BaseException as error:
        failure = type(error).__name__ + ": " + str(error)
        print("Native qualification interrupted:", failure, flush=True)
    finally:
        try:
            after = binding.fingerprint()
            save(out / "production-after.json", after)
            require(after == before, "Production fingerprint changed")
            snap = after["production"]
            binding.old.wait_ready(snap["studio"][0], snap["worker"][0])
            binding.old.health()
            binding.build.fixture_clear()
            checks["productionUnchanged"] = True
            run("git", "fetch", "origin", "main")
            require(run("git", "rev-parse", "HEAD") == head
                    and run("git", "rev-parse", "origin/main") == head
                    and not run("git", "status", "--porcelain"), "Source changed")
            checks["sourceUnchanged"] = True
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        passed = failure is None and len(checks) == 5 and all(checks.values())
        summary = {"task": "FP-057", "commit": head, "technicalNativeExportPassed": passed,
                   "failure": failure, "checks": checks, "results": results,
                   "additionalInference": False, "syntheticFallback": False,
                   "narrationAudioIncluded": False, "manualPlaybackReviewed": False,
                   "workflowIntegrationCertified": False, "productionDeploymentPerformed": False}
        save(out / "outcome.json", summary)
        with (out / "SHA256SUMS").open("x") as stream:
            for path in sorted(out.rglob("*")):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    stream.write(digest(path) + "  " + path.relative_to(out).as_posix() + "\n")
        print(json.dumps(summary, indent=2), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", digest(out / "SHA256SUMS"), flush=True)
        if not passed:
            raise SystemExit(1)
        print("FP-057 NATIVE EXPORT TECHNICAL CHECKS PASSED", flush=True)
        for name in cases:
            print("Review:", out / name / "video.mp4", flush=True)


if __name__ == "__main__":
    main()
