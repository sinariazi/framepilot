#!/usr/bin/env python3
"""FP-038 Slice 4d2: isolated Studio source/browser qualification."""
import ast
import difflib
import importlib.util
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
BASE = "f5397ca46e13c501b54f2c33f4ad780acadab286"
PRIOR = ROOT / "tmp/fp038-slice4d1-ztkr8t4i"
REAL = ROOT / "tmp/fp038-slice3d2-tpio5mgi"
SCREENSHOTS = ("FP038-4d2-landscape-burned-in.png", "FP038-4d2-portrait-sidecar.png")
ALLOWED = {
    "e2e/studio-fixture.ts",
    "e2e/studio-brand-playback.spec.ts",
    "docs/brand-presets.md",
    "todo.md",
    "scripts/fp038-studio-brand-playback.py",
}


def command(*args):
    return subprocess.check_output(args, cwd=ROOT, stdin=subprocess.DEVNULL,
                                   text=True).strip()


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def open_folder(folder):
    subprocess.run(["open", str(folder)], cwd=ROOT, check=True)


def format_preview(changed):
    patches = []
    for name in sorted(changed):
        if not name.endswith((".ts", ".tsx", ".css", ".md")):
            continue
        path = ROOT / name
        before = path.read_bytes()
        after = subprocess.check_output(
            ["pnpm", "exec", "prettier", "--stdin-filepath", name],
            cwd=ROOT, input=before, timeout=60)
        if before != after:
            patches.extend(difflib.unified_diff(
                before.decode().splitlines(keepends=True),
                after.decode().splitlines(keepends=True),
                fromfile="a/" + name, tofile="b/" + name))
    if patches:
        folder = Path(tempfile.mkdtemp(prefix="FP038-4d2-FORMATTING-", dir=ROOT / "tmp"))
        patch = folder / "FP038-4d2-formatting.patch"
        patch.write_text("".join(patches))
        require(not command("git", "status", "--porcelain"), "Source changed")
        print("Formatting corrections required. No tracked files modified.", flush=True)
        print("REQUIRED ATTACHMENT:", patch.name, flush=True)
        print("Attachment folder:", folder, flush=True)
        open_folder(folder)
        return False
    return True


def main():
    require(not sys.argv[1:], "No arguments expected")
    require(command("uname", "-m") == "arm64"
            and command("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Expected local Apple Silicon Docker Desktop")
    head = command("git", "rev-parse", "HEAD")
    require(command("git", "branch", "--show-current") == "main"
            and head == command("git", "rev-parse", "origin/main")
            and not command("git", "status", "--porcelain"), "Expected clean synchronized main")
    changed = set(command("git", "diff", "--name-only", BASE, head).splitlines())
    require(changed == ALLOWED, "Unexpected qualification scope: " + repr(changed ^ ALLOWED))
    require(len(list((ROOT / "packages/storage/migrations").glob("*.sql"))) == 17,
            "Unexpected migration count")
    for path in (ROOT / "scripts").glob("*.py"):
        ast.parse(path.read_text(), filename=str(path))
    command("git", "diff", "--check")
    if not format_preview(changed):
        return 2

    spec = importlib.util.spec_from_file_location(
        "binding", ROOT / "scripts/fp038-brand-binding.py")
    binding = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(binding)
    r, build, old = binding.r, binding.build, binding.old
    require(old.compiled.verified_manifest(PRIOR) == 32, "Prior evidence count mismatch")
    d = r.read(PRIOR / "outcome.json")
    require(d["passed"] is True and d["commit"] == BASE
            and d["failure"] is None and len(d["checks"]) == 8
            and all(d["checks"].values()) and d["productionUnchanged"] is True
            and r.read(PRIOR / "production-before.json") == r.read(PRIOR / "production-after.json"),
            "Accepted workspace evidence mismatch")
    build.verified_manifest(REAL, 35)
    require(r.digest(REAL / "SHA256SUMS") ==
            "6cfdfe34411b33a3b67d0f64dd34b88f6b78dabe5805c037b617fb64c600d81b",
            "Accepted real media manifest mismatch")
    real = r.read(REAL / "outcome.json")
    fresh = r.read(REAL / "fresh-result.json")
    require(real["passed"] is True and real["result"]["fresh"] == fresh
            and fresh["actualPublication"] is True and fresh["verifiedFrames"] == 610
            and real["qualificationCheckout"] == "e9264b0af35f0dcc3f413d07855067de798edb40",
            "Accepted real publication evidence mismatch")
    print("PASS: Accepted Studio workspace and real media evidence.", flush=True)
    before = binding.fingerprint()
    build.fixture_clear()
    build.resources(20)
    # Never reuse a running Studio instance; Playwright uses its own loopback
    # port and DATABASE_URL='' with every API request intercepted by fixtures.
    with socket.socket() as sock:
        try:
            sock.bind(("127.0.0.1", 3101))
        except OSError:
            raise RuntimeError("Browser fixture port 3101 is unavailable") from None
    out = Path(tempfile.mkdtemp(prefix="fp038-slice4d2-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    binding.save(out / "production-before.json", before)
    cases = fresh["results"]
    require(set(cases) == {"landscape-burned-in", "portrait-sidecar"}, "Unexpected cases")
    import re
    for name, case in cases.items():
        record = case["record"]
        export_id = record["id"]
        require(re.fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}", export_id), "Unsafe export ID")
        files = record["metadata"]["files"]
        require(set(files) == {"video.mp4", "captions.srt", "captions.vtt", "manifest.json", "render-props.json", "approval.json", "verification.json", "ffprobe.json"}, "Unexpected files")
        source = REAL / "data/brand-exports" / export_id
        dest = out / "data/brand-exports" / export_id
        dest.mkdir(parents=True)
        for name, fingerprint in files.items():
            path = source / name
            require(path.is_file() and not path.is_symlink() and path.stat().st_nlink == 1
                    and path.stat().st_size == fingerprint["sizeBytes"]
                    and r.digest(path) == fingerprint["sha256"], "Real source artifact mismatch")
            shutil.copyfile(path, dest / name)
            require(r.digest(dest / name) == fingerprint["sha256"], "Copy mismatch")
    binding.save(out / "playback-input.json", cases)
    generated = ROOT / "apps/studio/next-env.d.ts"
    generated_before = generated.read_bytes()
    checks = {}
    failure = None
    screenshots = {}

    def check(name, args, timeout):
        print("\n=== " + name + " ===", flush=True)
        path = out / (name + ".log")
        with path.open("wb") as stream:
            child = subprocess.Popen(args, cwd=ROOT, stdin=subprocess.DEVNULL,
                                     stdout=stream, stderr=subprocess.STDOUT,
                                     start_new_session=True,
                                     env={**os.environ, "FP038_PLAYBACK_TARGET": str(out)})
            try:
                code = child.wait(timeout=timeout)
            except BaseException:
                try:
                    os.killpg(child.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                child.wait(timeout=30)
                raise
            finally:
                stream.flush()
                print(path.read_text(errors="replace"), flush=True)
        require(code == 0, name + " failed")
        checks[name] = True

    try:
        check("format", ["pnpm", "format:check"], 180)
        check("typecheck", ["pnpm", "typecheck"], 240)
        check("focused", ["pnpm", "exec", "vitest", "run",
                          "apps/studio/lib/local-api.test.ts",
                          "apps/studio/lib/storyboard-editor.test.ts",
                          "apps/studio/lib/workspace-stage.test.ts",
                          "packages/schemas/src/brand-preset.test.ts",
                          "packages/storage/src/brand-presets.test.ts"], 120)
        check("full-tests", ["pnpm", "test"], 180)
        check("lint", ["pnpm", "lint"], 240)
        check("visual-metrics", ["node", "--test",
                                "packages/video/scripts/visual-metrics.test.mjs"], 60)
        check("evidence-tests", ["python3", "-B", "-m", "unittest", "discover",
                                "-s", "scripts", "-p", "test_fp038_source_evidence.py", "-v"], 60)
        check("browser", ["pnpm", "exec", "playwright", "test",
                          "--output", str(out / "browser-results")], 1800)
        for name in SCREENSHOTS:
            matches = list((out / "browser-results").rglob(name))
            require(len(matches) == 1 and matches[0].is_file()
                    and not matches[0].is_symlink(), "Missing browser screenshot: " + name)
            screenshots[name] = {"path": str(matches[0].relative_to(out)),
                                 "sha256": r.digest(matches[0])}
        playback = [json.loads(line.split("FP038_REAL_PLAYBACK ", 1)[1])
                    for line in (out / "browser.log").read_text().splitlines()
                    if line.startswith("FP038_REAL_PLAYBACK ")]
        require(len(playback) == 2 and {p["name"] for p in playback} == set(cases)
                and all(p["decoded"]["frames"] > 0 and p["decoded"]["error"] is None
                        and p["seekVerified"] and p["rangeVerified"]
                        and p["actualArtifactHttpTransport"] is True
                        and p["verifiedDownloads"] == 3
                        for p in playback)
                and next(p for p in playback if p["name"] == "portrait-sidecar")["sidecarCuesVerified"],
                "Incomplete real playback evidence")
        binding.save(out / "playback-verification.json", playback)
    except BaseException as error:
        failure = str(error)
        print("QUALIFICATION FAILED:", failure, flush=True)
    finally:
        try:
            # Next dev rewrites this tracked generated declaration. Restore
            # only that file, after a clean initial checkout.
            if generated.read_bytes() != generated_before:
                require(set(command("git", "diff", "--name-only").splitlines()) ==
                        {"apps/studio/next-env.d.ts"}, "Unexpected source changes")
                generated.write_bytes(generated_before)
            require(not command("git", "status", "--porcelain")
                    and command("git", "rev-parse", "HEAD") == head, "Source changed")
            after = binding.fingerprint()
            binding.save(out / "production-after.json", after)
            require(before == after, "Production fingerprint changed")
            snap = after["production"]
            old.wait_ready(snap["studio"][0], snap["worker"][0])
            old.health()
            build.fixture_clear()
            require(command("git", "rev-parse", "origin/main") == head, "Remote advanced")
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        passed = failure is None and len(checks) == 8 and len(screenshots) == 2
        binding.save(out / "outcome.json", {
            "task": "FP-038", "slice": "4d2", "passed": passed,
            "commit": head, "failure": failure, "checks": checks,
            "acceptedApiEvidence": str(PRIOR), "acceptedApiManifestSha256": r.digest(PRIOR / "SHA256SUMS"),
            "productionUnchanged": (out / "production-after.json").is_file()
                and r.read(out / "production-after.json") == before,
            "productionMigrationPerformed": False,
            "productionDeploymentPerformed": False,
            "additionalInference": False, "browserUsesApiFixtures": True,
            "brandJobSubmissionImplemented": True, "brandExportDeliveryImplemented": True,
            "actualBrowserVideoDecodeVerified": passed, "liveCompositionPreviewImplemented": False,
            "actualFileVerifierUsed": True, "browserTransportIntercepted": True,
            "artifactTransportIntercepted": False,
            "actualArtifactHttpTransportVerified": passed,
            "actualDatabaseApiExercised": False, "verifiedDownloads": 6 if passed else 0,
            "humanVisualReviewCompleted": False, "screenshots": screenshots,
        })
        with (out / "SHA256SUMS").open("w") as manifest:
            for path in sorted(out.rglob("*")):
                if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                    manifest.write(r.digest(path) + "  " + str(path.relative_to(out)) + "\n")
        print(json.dumps(r.read(out / "outcome.json"), indent=2), flush=True)
        print("Evidence directory:", out, flush=True)
    if not passed:
        print("REQUIRED: terminal results only. Do not deploy.", flush=True)
        return 1
    subprocess.run(["shasum", "-a", "256", "-c", "SHA256SUMS"], cwd=out, check=True)
    folder = Path(tempfile.mkdtemp(prefix="FP038-4d2-UPLOAD-", dir=ROOT / "tmp"))
    for name, info in screenshots.items():
        dest = folder / name
        shutil.copyfile(out / info["path"], dest)
        require(r.digest(dest) == info["sha256"], "Screenshot copy mismatch")
    print("\nFP-038 SLICE 4d2 TECHNICALLY VERIFIED; VISUAL REVIEW PENDING", flush=True)
    print("REQUIRED ATTACHMENTS:", *SCREENSHOTS, sep="\n", flush=True)
    print("Attachment folder:", folder, flush=True)
    open_folder(folder)
    return 0


if __name__ == "__main__":
    sys.exit(main())
