#!/usr/bin/env python3
"""Qualify exact source-only derived FP-060 images. Never deploy or infer."""
import hashlib
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
spec = importlib.util.spec_from_file_location(
    "candidate_helpers", ROOT / "scripts/fp036-docker-candidates.py")
b = importlib.util.module_from_spec(spec)
spec.loader.exec_module(b)
run, require, save = b.run, b.require, b.save

PARENT_SOURCE = "f95e15796bd56ca9ec6598a5d61d83cb1e825e4d"
SOURCE = "35fb48ec0f606fb404a72cb62b8511a3e565de54"
BRANCH = "feat/fp060-private-auto-production"
PARENTS = {
    "studio": "sha256:85699dab8c3c918cd15df1fe4b5feafd4da4645fec8d6581dd8de218e68b11f5",
    "worker": "sha256:64a9d5048c196ee05629eca9972748f3152a2b8332b4ca8e0adead4c66c03be8",
    "db": "sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a",
}
TAGS = {
    "studio": "framepilot-studio:fp060-measured-f95e15796bd5-m3bx0bgn",
    "worker": "framepilot-worker:fp060-measured-f95e15796bd5-v32pod1e",
}
QUALIFICATION = ROOT / "tmp/fp060-compact-motion-qualification-eqp3DIYB"
PREVIOUS = ROOT / "tmp/fp060-compact-release-candidates-lo97d625"
# Host deployment/build-context controls are validated in the source delta,
# not copied into runtime image layers or assumed present in parent images.
HOST_FILES = {".dockerignore", ".gitignore", "compose.yaml"}
REVIEW = ROOT / "tmp/fp060-private-motion-review-hqhcapcy"
ORIGINAL = ROOT / "tmp/fp060-second-live-diagnostic-_fdmkz0x"
CATALOG = ROOT / "local-assets/standard-architecture-v1"
CATALOG_SHA = "bfa787e8cad9f5605057e331b387044dc29e2c5654776e5b7ca589a6ecd767cd"
VIDEO_SHA = "85a4743cd2c78779fd9806bef8f764d22093e02f44a5051b4f65d4a7a203e094"
FILES = {
    ".dockerignore", ".gitignore", "compose.yaml",
    "apps/worker/src/measured-choreography.test.ts",
    "apps/worker/src/measured-choreography.ts",
    "apps/worker/src/production.ts",
    "packages/ai/src/narration-choreography.test.ts",
    "packages/ai/src/narration-choreography.ts",
    "packages/storage/src/automatic-private-export-smoke.ts",
    "packages/storage/src/workflow.ts",
    "packages/video/python/framepilot_video/official_index.py",
    "scripts/framepilot-stage-architecture.py",
    "scripts/framepilot-provision-standard-architecture.py",
}
TESTS = [
    "packages/ai/src/narration-choreography.test.ts",
    "apps/worker/src/measured-choreography.test.ts",
    "apps/worker/src/automatic-narration-recovery.test.ts",
    "packages/storage/src/automatic-private-export.test.ts",
]
RUNTIME_PATHS = ["apps", "packages", "examples", "e2e", "Dockerfile",
                 ".dockerignore", ".gitignore", ".npmrc", "package.json", "pnpm-lock.yaml",
                 "pnpm-workspace.yaml", "compose.yaml", "tsconfig.json",
                 "tsconfig.e2e.json", "vitest.config.ts", "playwright.config.ts",
                 "scripts/framepilot-stage-architecture.py",
                 "scripts/framepilot-provision-standard-architecture.py"]


def snapshot():
    result = {}
    for service, image in PARENTS.items():
        name = "framepilot-" + service + "-1"
        obj = json.loads(run("docker", "inspect", name))[0]
        require(obj["Image"] == image and obj["State"]["Running"],
                "Unexpected production image or state: " + service)
        result[service] = {
            "id": obj["Id"], "image": image,
            "startedAt": obj["State"]["StartedAt"], "mounts": obj["Mounts"],
        }
    return result


def idle():
    require(run("docker", "exec", "framepilot-db-1", "psql", "-X", "-qAt",
                "-v", "ON_ERROR_STOP=1", "-U", "framepilot", "-d", "framepilot",
                "-c", "SELECT count(*) FROM jobs WHERE queue_managed AND status IN ('queued','running')") == "0",
            "Production queue is not idle")


def evidence_hashes():
    return {name: hashlib.sha256((ORIGINAL / name).read_bytes()).hexdigest()
            for name in ("project.json", "runtime.json", "diagnostic-report.json")}


def logged(args, path, timeout):
    with path.open("w") as log:
        proc = subprocess.Popen(args, cwd=ROOT, stdin=subprocess.DEVNULL,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                text=True, bufsize=1)
        # Long operations keep full private logs. No command receives credentials.
        # communicate with timeout ensures the process cannot run indefinitely.
        try:
            output, _ = proc.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            proc.kill()
            output, _ = proc.communicate()
            log.write(output)
            raise RuntimeError("Qualification command timed out: " + path.name)
        log.write(output)
    print(output[-9000:], flush=True)
    require(proc.returncode == 0, "Qualification failed: " + path.name)


def main():
    require(sys.argv[1:] in (["--build-only"], ["--resume-build-only"]),
            "Explicit build-only option required")
    resume = sys.argv[1:] == ["--resume-build-only"]
    require(run("uname", "-m") == "arm64", "Expected Apple Silicon")
    require(run("git", "branch", "--show-current") == BRANCH
            and not run("git", "status", "--porcelain")
            and run("git", "rev-parse", "HEAD") == run("git", "rev-parse", "origin/" + BRANCH),
            "Expected synchronized clean feature branch")
    require(not run("git", "diff", "--name-only", SOURCE, "HEAD", "--", *RUNTIME_PATHS),
            "Qualified runtime source changed")
    require(run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST") and not os.environ.get("DOCKER_CONTEXT"),
            "Expected local Docker Desktop")
    require((QUALIFICATION / "qualified-source.txt").read_text().strip()
            == "89d79010146eb727cdcd601309b513642a12b44e",
            "Missing compact-motion source qualification")
    db_report = json.loads((QUALIFICATION / "database-smoke.log").read_text())
    require(db_report["passed"] and db_report["testDatabase"] == "framepilot_test"
            and db_report["measuredPreapprovalCache"] and db_report["measuredPreapprovalHold"]
            and db_report["automaticSameSettingsResume"]
            and db_report["fixtureOnly"] and not db_report["productionChanges"],
            "Compact-motion database qualification missing")
    review = json.loads((REVIEW / "data/preview-report.json").read_text())
    require(review["passed"] and review["privateReviewOnly"] and not review["productionPublished"]
            and review["frames"] == 1750 and review["reusedMotionPlans"] == 2
            and review["verified"]["files"]["video.mp4"]["sha256"] == VIDEO_SHA,
            "Retained real-render evidence missing")
    video = REVIEW / "data" / review["outputRelativePath"] / "video.mp4"
    require(video.resolve().is_relative_to(REVIEW.resolve()) and video.is_file()
            and hashlib.sha256(video.read_bytes()).hexdigest() == VIDEO_SHA,
            "Retained private video differs")
    catalog = json.loads(run(sys.executable, "-B",
                            str(ROOT / "scripts/framepilot-provision-standard-architecture.py"),
                            "--provision-private", timeout=300))
    require(catalog["passed"] and catalog["catalogSha256"] == CATALOG_SHA
            and catalog["assetCount"] == 4489 and not catalog["publicationAllowed"],
            "Private artwork catalog differs")
    delta = run("git", "diff", "--name-status", "--no-renames", PARENT_SOURCE, SOURCE,
                "--", *RUNTIME_PATHS).splitlines()
    require({line.split("\t", 1)[1] for line in delta} == FILES
            and all(line.split("\t", 1)[0] in ("A", "M") for line in delta),
            "Unexpected runtime or dependency source delta")
    before = snapshot()
    idle()
    retained = evidence_hashes()
    out = Path(tempfile.mkdtemp(prefix="fp060-compact-release-candidates-", dir=ROOT / "tmp"))
    print("Evidence:", out, flush=True)
    save(out / "production-before.json", before)
    save(out / "retained-evidence-before.json", retained)
    candidates = {}
    failure = None
    phase = "full-regression"
    reused_regression = False
    try:
        if resume:
            prior = json.loads((PREVIOUS / "candidate-report.json").read_text())
            require(prior["qualifiedSource"] == SOURCE and not prior["passed"]
                    and prior["phase"] == "resource-preflight"
                    and prior["failure"] == "Build resource gate failed"
                    and prior["candidates"] == {}
                    and prior["priorPrivateRenderVerified"]
                    and prior["stableArtworkCatalogVerified"]
                    and not prior["productionDeploymentPerformed"]
                    and prior["newInferenceRequests"] == 0,
                    "Unexpected retained qualification report")
            old_before = json.loads((PREVIOUS / "production-before.json").read_text())
            old_after = json.loads((PREVIOUS / "production-after.json").read_text())
            # A machine/Docker restart may change StartedAt without replacing
            # any container or mount. The retained regression is source-bound.
            # Require the original run was nonmutating and the same exact
            # containers, images and mounts are active now.
            def identity(snapshot):
                return {service: {k: v for k, v in state.items() if k != "startedAt"}
                        for service, state in snapshot.items()}

            require(old_before == old_after and identity(old_after) == identity(before),
                    "Production container, image or mount identity changed since retained regression")
            save(out / "retained-runtime-comparison.json", {
                "original": old_after, "current": before,
                "sameContainerImageAndMountIdentity": True,
                "startTimesChanged": old_after != before,
            })
            require(json.loads((PREVIOUS / "retained-evidence-before.json").read_text()) == retained,
                    "Original diagnostic evidence changed")
            previous_log = PREVIOUS / "full-regression.log"
            raw = previous_log.read_bytes()
            clean = re.sub(r"\x1b\[[0-9;]*m", "", raw.decode())
            require(re.search(r"Test Files\s+179 passed \(179\)", clean)
                    and re.search(r"Tests\s+1937 passed\s*\|\s*2 skipped \(1939\)", clean),
                    "Retained successful full regression not found")
            shutil.copyfile(previous_log, out / "full-regression.log")
            save(out / "retained-regression.json", {
                "sourceCommit": SOURCE, "priorEvidence": str(PREVIOUS),
                "sha256": hashlib.sha256(raw).hexdigest(),
                "passedTests": 1937, "skippedTests": 2, "passedFiles": 179,
            })
            reused_regression = True
            print("Retained full regression: VERIFIED (1937 passed, 2 skipped)", flush=True)
        else:
            print("=== Full workspace regression ===", flush=True)
            logged(["pnpm", "exec", "vitest", "run"], out / "full-regression.log", 900)
        require(not run("git", "status", "--porcelain"), "Source changed during regression")
        phase = "resource-preflight"
        save(out / "resources-before.json", b.resources(25))
        require(re.search(r"(?m)^Driver:\s+docker\s*$", run("docker", "buildx", "inspect")),
                "Local-image build requires the Docker driver")
        context = out / "context"
        context.mkdir()
        hashes = {}
        old_hashes = {}
        host_hashes = {}
        for line in delta:
            status, name = line.split("\t", 1)
            tree = run("git", "ls-tree", SOURCE, "--", name)
            require(tree.startswith("100644 blob "), "Nonregular source file")
            data = run("git", "show", SOURCE + ":" + name, binary=True)
            if name in HOST_FILES:
                require((ROOT / name).read_bytes() == data, "Host deployment file changed: " + name)
                host_hashes[name] = hashlib.sha256(data).hexdigest()
                continue
            dest = context / "overlay" / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            hashes[name] = hashlib.sha256(data).hexdigest()
            if status == "M":
                old_hashes[name] = hashlib.sha256(
                    run("git", "show", PARENT_SOURCE + ":" + name, binary=True)).hexdigest()
        require(set(host_hashes) == HOST_FILES and set(hashes) == FILES - HOST_FILES,
                "Unexpected host/runtime overlay split")
        save(out / "host-config-fingerprints.json", host_hashes)
        save(out / "overlay-fingerprints.json", hashes)
        for service in ("studio", "worker"):
            phase = service + "-build"
            idle()
            require(snapshot() == before, "Production changed before candidate build")
            b.resources(25)
            parent_tag = TAGS[service]
            parent = b.inspect(parent_tag)
            require(parent["Id"] == PARENTS[service]
                    and parent["Config"]["Labels"]["org.opencontainers.image.revision"] == PARENT_SOURCE,
                    "Exact parent image missing")
            parent_probe = b.probe(parent_tag, old_hashes)
            tag = "framepilot-" + service + ":fp060-compact-" + SOURCE[:12] + "-" + out.name.split("-")[-1]
            (context / "Dockerfile").write_text(
                "FROM " + parent_tag + "\n"
                "WORKDIR /app\n"
                "COPY --chown=node:node overlay/ /app/\n"
                + ("RUN rm -rf /app/apps/studio/.next && pnpm --filter @framepilot/studio build\n"
                   if service == "studio" else
                   "WORKDIR /app/apps/worker\n"))
            print("=== Build source-only", service, "candidate ===", flush=True)
            logged(["docker", "buildx", "build", "--platform", "linux/arm64",
                    "--load", "--pull=false", "--network=none", "--progress=plain",
                    "--provenance=false", "--sbom=false",
                    "--metadata-file", str(out / (service + "-build-metadata.json")),
                    "--label", "org.opencontainers.image.revision=" + SOURCE,
                    "--tag", tag, str(context)], out / (service + "-build.log"), 900)
            candidate = b.inspect(tag)
            require(candidate["Id"] != parent["Id"]
                    and candidate["RootFS"]["Layers"][:len(parent["RootFS"]["Layers"])]
                    == parent["RootFS"]["Layers"], "Parent image layer lineage changed")
            for key in ("User", "Cmd", "Entrypoint", "WorkingDir", "Env", "Healthcheck"):
                require(candidate["Config"].get(key) == parent["Config"].get(key),
                        "Runtime config changed: " + key)
            require(candidate["Config"]["Labels"]["org.opencontainers.image.revision"] == SOURCE,
                    "Candidate source label changed")
            phase = service + "-verification"
            current = b.probe(tag, hashes)
            require(current["inventory"] == parent_probe["inventory"],
                    "Selected installed dependency inventory changed")
            if service == "studio":
                require(current["studioBuildId"] and current["studioBuildId"] != parent_probe["studioBuildId"],
                        "Studio compilation missing or unchanged")
            save(out / (service + "-parent-inventory.json"), parent_probe)
            save(out / (service + "-candidate-inventory.json"), current)
            logged(["docker", "run", "--rm", "--pull=never", "--network", "none",
                    "--memory", "2g", "--workdir", "/app", "--entrypoint", "/bin/sh",
                    candidate["Id"], "-ec", 'pnpm exec vitest run "$@"', "fp060-tests", *TESTS],
                   out / (service + "-regression.log"), 180)
            if service == "worker":
                # Real stable-path staging in the candidate itself, with only
                # the exact private artwork catalog mounted read-only.
                receipt = json.loads(run("docker", "run", "--rm", "--pull=never",
                    "--network", "none", "--mount",
                    "type=bind,src=" + str(CATALOG) + ",dst=/app/local-assets/standard-architecture-v1,readonly",
                    "--entrypoint", "/bin/sh", candidate["Id"], "-ec",
                    'd=$(mktemp -d); python3 -B /app/scripts/framepilot-stage-architecture.py "$d" \'["generic:application","generic:server"]\'',
                    timeout=180))
                require(receipt == json.loads((REVIEW / "artwork-preflight.json").read_text()),
                        "Candidate stable artwork receipt differs from successful review")
                save(out / "worker-artwork-receipt.json", receipt)
                print("Candidate stable artwork staging: VERIFIED", flush=True)
            candidates[service] = {
                "tag": tag, "imageId": candidate["Id"], "parentId": parent["Id"],
                "sourceCommit": SOURCE, "overlayFiles": len(hashes),
                "parentLayersPreserved": True, "sourceHashesVerified": True,
                "selectedRuntimeInventoryUnchanged": True,
                "offlineFocusedTestsPassed": True,
                "stableArtworkStagingPassed": service == "worker",
            }
            save(out / (service + "-candidate.json"), candidates[service])
            print(json.dumps(candidates[service], indent=2), flush=True)
        phase = "qualified"
    except BaseException as error:
        failure = str(error) if isinstance(error, RuntimeError) else type(error).__name__
        print("Candidate qualification stopped:", failure, flush=True)
    finally:
        try:
            after = snapshot()
            save(out / "production-after.json", after)
            require(after == before and evidence_hashes() == retained,
                    "Original runtime or diagnostic evidence changed")
            idle()
            require(not run("git", "status", "--porcelain"), "Working tree changed")
        except BaseException as error:
            failure = (failure or "") + "; " + str(error)
        report = {
            "passed": failure is None and len(candidates) == 2,
            "phase": phase, "failure": failure, "qualifiedSource": SOURCE,
            "candidates": candidates, "priorPrivateRenderVerified": True,
            "reusedFullRegression": reused_regression,
            "stableArtworkCatalogVerified": True,
            "newDependenciesInstalled": False,
            "newMigrations": False, "productionDeploymentPerformed": False,
            "newInferenceRequests": 0, "realVideoProductionTested": False,
            "newImageSecurityRiskAccepted": False, "editorialApproval": False,
        }
        save(out / "candidate-report.json", report)
        print(json.dumps(report, indent=2), flush=True)
        print("Evidence:", out, flush=True)
    require(report["passed"], "Corrected candidates not qualified")


if __name__ == "__main__":
    main()
