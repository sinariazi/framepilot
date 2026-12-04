#!/usr/bin/env python3
"""Compare the exact old and approved patched static illustration renderers."""
import copy
import importlib.util
import json
import os
import re
import secrets
import sys
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
spec = importlib.util.spec_from_file_location(
    "predeploy", ROOT / "scripts/fp037-predeploy-qualification.py")
pre = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pre)
build, security, compiled, r = pre.build, pre.security, pre.compiled, pre.r
run, require, save, inspect = build.run, build.require, build.save, build.inspect
read, digest = pre.read, pre.digest
BACKUP = ROOT / "backups/fp037-predeploy-3ki61pbx"
NATIVE = compiled.NATIVE
LABEL = "framepilot.fp037.static"
ASSET = "35643cd4-976b-4126-8815-06d37109f69d"
IMAGE_HASH = "0c975c2de037da52354694f0f59cc24d5fdd71892c2160b3a34a218bfa9c7fcf"
ORIENTATIONS = {"landscape": (1920, 1080), "portrait": (1080, 1920)}


def verify_backup(baseline):
    require(compiled.verified_manifest(BACKUP) == 23, "Backup manifest mismatch")
    outcome = read(BACKUP / "outcome.json")
    require(outcome["passed"] is True and outcome["failure"] is None
            and outcome["cleanupErrors"] == [] and outcome["retainedContainers"] == {}
            and outcome["retainedNetwork"] is None
            and outcome["result"]["candidateImages"] == pre.APPROVED
            and outcome["result"]["restoredMigration"] == 12
            and all(outcome[k] is False for k in ("productionMigrationApplied",
                "productionCutoverPerformed", "additionalInference",
                "staticIllustrationParityVerified")), "Backup acceptance mismatch")
    require(baseline == read(BACKUP / "production-before.json")
            == read(BACKUP / "production-after.json"), "Backup production identity changed")
    db = baseline["db"][0]
    r.idle(db, "framepilot")
    pre.check_reservations(db, "framepilot")
    require(r.database_inventory(db, "framepilot") == read(BACKUP / "database-inventory.json")
            == read(BACKUP / "restored-database-inventory.json")
            and r.sequence_inventory(db, "framepilot") == read(BACKUP / "sequence-inventory.json")
            == read(BACKUP / "restored-sequence-inventory.json")
            and r.ledger(db, "framepilot") == read(BACKUP / "migration-ledger.json")
            == read(BACKUP / "restored-ledger.json")
            and r.media_inventory(ROOT / "data") == read(BACKUP / "media-inventory.json")
            and {p: digest(ROOT / p) for p in pre.MODELS} == read(BACKUP / "model-fingerprints.json")
            and digest(ROOT / ".env") == read(BACKUP / "environment-fingerprint.json")["sha256"],
            "Production content changed since backup")
    require(r.media_inventory(BACKUP / "restored-media") == read(BACKUP / "media-inventory.json"),
            "Restored media changed")
    print("PASS: Backup and current production fingerprints match.", flush=True)


def frame_hashes(video, width, height, output):
    probe = json.loads(run("ffprobe", "-v", "error", "-count_frames", "-show_streams",
                           "-show_format", "-of", "json", video, timeout=90))
    streams = probe["streams"]
    require(len(streams) == 1, "Expected silent render")
    v = streams[0]
    require(v["codec_type"] == "video" and v["codec_name"] == "h264"
            and (v["width"], v["height"]) == (width, height)
            and v["avg_frame_rate"] == "30/1" and int(v["nb_read_frames"]) == 60
            and abs(float(probe["format"]["duration"]) - 2) <= .05,
            "Unexpected static render metadata")
    save(output.with_suffix(".probe.json"), probe)
    raw = run("ffmpeg", "-v", "error", "-xerror", "-i", video, "-map", "0:v:0",
              "-pix_fmt", "rgb24", "-f", "framemd5", "-", timeout=120)
    output.write_text(raw + "\n")
    hashes = [line.rsplit(",", 1)[-1].strip() for line in raw.splitlines()
              if line and not line.startswith("#")]
    require(len(hashes) == 60 and all(re.fullmatch(r"[a-f0-9]{32}", h) for h in hashes),
            "Incomplete decoded RGB frame inventory")
    return hashes


def compare(reference, actual):
    require(len(reference) == len(actual) == 60, "Unexpected frame count")
    different = [i for i, (a, b) in enumerate(zip(reference, actual)) if a != b]
    return {"frames": 60, "differentRgbFrames": different,
            "exactDecodedRgbParity": not different}


def main():
    require(not sys.argv[1:], "No arguments expected")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Expected local Apple Silicon Docker Desktop")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain")
            and head == run("git", "rev-parse", "origin/main"), "Expected clean synchronized main")
    require(not run("git", "diff", "--name-only", build.SOURCE, head, "--",
                    "apps", "packages", "examples", "Dockerfile", ".dockerignore", "compose.yaml",
                    "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc"),
            "Runtime source changed")
    baseline = build.recovery.production_snapshot()
    candidates = security.verify_source(baseline)
    require(security.EXPECTED == pre.APPROVED, "Approval binding differs")
    for service in ("studio", "worker"):
        require(baseline[service][1] == build.PARENTS[service]["id"]
                == inspect(build.PARENTS[service]["tag"])["Id"]
                == inspect("framepilot-" + service + ":latest")["Id"],
                "Original image or rollback identity changed")
    verify_backup(baseline)
    build.accepted_evidence(baseline)
    for orientation, directory in pre.RUNTIME.items():
        compiled.verified_manifest(directory)
        pre.check_runtime_outcome(read(directory / "outcome.json"), orientation)
    build.verified_manifest(compiled.SECURITY, 9)
    build.verified_manifest(NATIVE, 94)
    build.fixture_clear()
    security.scout_idle()
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
            and not run("docker", "ps", "-aq", "--filter", "label=" + pre.LABEL),
            "Retained qualification container")
    build.resources(25)
    out = Path(tempfile.mkdtemp(prefix="static-parity-", dir=ROOT / "tmp/fp037"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", baseline)
    inputs = out / "inputs"
    inputs.mkdir(mode=0o755)
    nonce = secrets.token_hex(8)
    containers = {}
    cleanup = []
    failure = None
    comparisons = {}
    parent = build.PARENTS["worker"]["id"]
    candidate = candidates["worker"]["imageId"]
    images = {"parent": parent, "candidate": candidate}

    def owned(cid, image):
        obj = json.loads(run("docker", "inspect", cid))[0]
        require(cid not in [baseline[k][0] for k in ("db", "studio", "worker")]
                and obj["Id"] == cid and obj["Image"] == image
                and obj["Config"]["Labels"].get(LABEL) == nonce,
                "Disposable container ownership mismatch")
        return obj

    def remove(name):
        cid, image = containers[name]
        owned(cid, image)
        run("docker", "rm", "-f", cid, timeout=90)
        del containers[name]

    def render(name, image, props, width, height):
        build.resources(18)
        require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL),
                "Previous static container retained")
        name_on_docker = "fp037-static-" + nonce + "-" + name
        command = (
            'exec pnpm --filter @framepilot/video exec remotion render src/entry.ts '
            'FramePilotIllustrated /tmp/result.mp4 --props=/fixture/"$1" '
            '--public-dir=/fixture/public --codec=h264 --pixel-format=yuv420p '
            '--concurrency=1 --disallow-parallel-encoding --muted '
            '--browser-executable=/usr/bin/chromium'
        )
        cid = run("docker", "create", "--pull=never", "--name", name_on_docker,
                  "--label", LABEL + "=" + nonce, "--network", "none", "--init",
                  "--memory", "6g", "--shm-size", "1g", "--workdir", "/app",
                  "--mount", f"type=bind,src={inputs},dst=/fixture,readonly",
                  "--entrypoint", "/bin/sh", image, "-c", command, "render", props.name)
        require(re.fullmatch(r"[a-f0-9]{64}", cid), "Invalid private container ID")
        containers[name] = (cid, image)
        obj = owned(cid, image)
        require(obj["Config"]["User"] == "node"
                and obj["HostConfig"]["NetworkMode"] == "none"
                and not obj["HostConfig"]["Privileged"]
                and not obj["HostConfig"]["PortBindings"]
                and len(obj["Mounts"]) == 1 and not obj["Mounts"][0]["RW"]
                and Path(obj["Mounts"][0]["Source"]).resolve() == inputs
                and obj["Mounts"][0]["Destination"] == "/fixture",
                "Unsafe static render boundary")
        print("Rendering:", name, flush=True)
        try:
            run("docker", "start", "-a", cid, timeout=300)
        finally:
            (out / (name + ".log")).write_text(run("docker", "logs", cid, timeout=30))
        require(owned(cid, image)["State"]["ExitCode"] == 0, "Static renderer failed")
        video = out / (name + ".mp4")
        run("docker", "cp", cid + ":/tmp/result.mp4", video, timeout=90)
        require(video.is_file() and not video.is_symlink() and video.stat().st_size > 0,
                "Missing static render")
        remove(name)
        hashes = frame_hashes(video, width, height, out / (name + ".rgb.framemd5"))
        require(digest(inputs / "public/illustrations" / (ASSET + ".png")) == IMAGE_HASH,
                "Illustration bytes changed")
        return hashes

    try:
        # The existing host staging helper validates registered asset metadata and bytes.
        # No model invocation, production database or production asset mount.
        import subprocess
        env = dict(os.environ, FP036_SOURCE=str(NATIVE), FP036_TARGET=str(inputs),
                   FP036_ASSET_ID=ASSET, FFMPEG_PATH="ffmpeg")
        result = subprocess.run(["pnpm", "--filter", "@framepilot/media", "exec", "tsx",
                                 "src/illustration-render-smoke.ts"], cwd=ROOT, env=env,
                                stdin=subprocess.DEVNULL, capture_output=True, timeout=90)
        (out / "staging.log").write_bytes(result.stdout + result.stderr)
        require(result.returncode == 0, "Verified illustration staging failed")
        png = inputs / "public/illustrations" / (ASSET + ".png")
        require(png.stat().st_size == 443624 and digest(png) == IMAGE_HASH,
                "Retained image bytes differ")
        for orientation, (width, height) in ORIENTATIONS.items():
            original = inputs / (orientation + ".json")
            props = read(original)
            manifest = props["manifest"]
            require(manifest["format"] == {"width": width, "height": height, "fps": 30}
                    and manifest["durationInFrames"] == 60
                    and len(manifest["scenes"]) == len(manifest["assets"]) == 1
                    and manifest["assets"][0]["id"] == ASSET
                    and manifest["assets"][0]["sha256"] == IMAGE_HASH
                    and manifest["scenes"][0]["illustration"] == {"assetId": ASSET, "fit": "contain"},
                    "Unexpected legacy-compatible static fixture")
            explicit = copy.deepcopy(props)
            explicit["manifest"]["scenes"][0]["illustration"]["motion"] = "static"
            save(inputs / (orientation + "-explicit.json"), explicit)
        inputs.chmod(0o755)
        for path in inputs.rglob("*"):
            require(not path.is_symlink(), "Unexpected input symlink")
            path.chmod(0o755 if path.is_dir() else 0o644)
        input_hashes = {str(p.relative_to(inputs)): digest(p)
                        for p in sorted(inputs.rglob("*")) if p.is_file()}
        save(out / "inputs.json", input_hashes)
        for orientation, (width, height) in ORIENTATIONS.items():
            original = inputs / (orientation + ".json")
            explicit = inputs / (orientation + "-explicit.json")
            a = render(orientation + "-parent", parent, original, width, height)
            b = render(orientation + "-candidate", candidate, original, width, height)
            c = render(orientation + "-explicit", candidate, explicit, width, height)
            comparisons[orientation] = {"legacyAbsentMotion": compare(a, b),
                                        "explicitStatic": compare(a, c)}
            save(out / "comparisons.json", comparisons)
            print(json.dumps({orientation: comparisons[orientation]}), flush=True)
            require(all(v["exactDecodedRgbParity"] for v in comparisons[orientation].values()),
                    "Exact decoded RGB parity failed: " + orientation)
        require({str(p.relative_to(inputs)): digest(p) for p in sorted(inputs.rglob("*"))
                 if p.is_file()} == input_hashes, "Fixture inputs changed")
    except BaseException as error:
        failure = str(error)
        print("STATIC PARITY FAILED:", failure, flush=True)
    finally:
        for name in list(containers):
            try:
                remove(name)
            except BaseException as error:
                cleanup.append(str(error))
        try:
            after = build.recovery.production_snapshot()
            save(out / "production-after.json", after)
            require(after == baseline, "Production identity changed")
            verify_backup(after)
            for service in ("studio", "worker"):
                require(inspect(candidates[service]["tag"])["Id"] == pre.APPROVED[service]
                        and inspect(build.PARENTS[service]["tag"])["Id"] == baseline[service][1]
                        and inspect("framepilot-" + service + ":latest")["Id"] == baseline[service][1],
                        "Image alias changed")
            require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL),
                    "Static fixture retained")
            save(out / "resources-after.json", build.resources(18))
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == head, "Source changed")
        except BaseException as error:
            cleanup.append(str(error))
        passed = failure is None and not cleanup and set(comparisons) == set(ORIENTATIONS)
        save(out / "outcome.json", {"passed": passed, "failure": failure, "cleanupErrors": cleanup,
             "retainedContainers": containers, "images": images, "candidateImages": pre.APPROVED,
             "sourceCommit": build.SOURCE, "qualificationCheckout": head,
             "backup": str(BACKUP), "backupManifestSha256": digest(BACKUP / "SHA256SUMS"),
             "comparisons": comparisons, "tolerance": "zero differing decoded RGB frame hashes",
             "additionalInference": False, "productionCutoverPerformed": False,
             "productionMigrationApplied": False, "staticIllustrationParityVerified": passed})
        with (out / "SHA256SUMS").open("w") as manifest:
            for path in sorted(out.rglob("*")):
                if path.name != "SHA256SUMS" and path.is_file() and not path.is_symlink():
                    manifest.write(digest(path) + "  " + str(path.relative_to(out)) + "\n")
        print("Evidence directory:", out, flush=True)
    require(passed, "Static illustration parity incomplete")
    print("FP-037 STATIC ILLUSTRATION PARITY VERIFIED; NO DEPLOYMENT", flush=True)


if __name__ == "__main__":
    main()
