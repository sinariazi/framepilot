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

PARENT_SOURCE = "2c16df56ad23e075d3cde36ea2d6b0980156a511"
SOURCE = "f95e15796bd56ca9ec6598a5d61d83cb1e825e4d"
BRANCH = "feat/fp060-private-auto-production"
PARENTS = {
    "studio": "sha256:c5fa740074ef7f06e2981bc9f9bfacd142c73ebcf00e67f940fc1a7ac814e6d1",
    "worker": "sha256:bea2ff8c03516d67d8bd5512fcbd1b86545f910b964caeda6f46fb9b1e946a51",
    "db": "sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a",
}
BUILD = ROOT / "tmp/fp060-auto-docker-candidates-aM3tkQ3z"
QUALIFICATION = ROOT / "tmp/fp060-auto-narration-qualification-ezRNJ1la"
ORIGINAL = ROOT / "tmp/fp060-auto-media-diagnostic-ve2yc72t"
PREVIOUS = ROOT / "tmp/fp060-auto-corrected-candidates-m3bx0bgn"
RETAINED_STUDIO_TAG = "framepilot-studio:fp060-measured-f95e15796bd5-m3bx0bgn"
# The retained Docker Desktop image store exposes the manifest digest as
# image inspect .Id. BuildKit logs both digests but its metadata JSON may
# omit the config digest. Never accept an arbitrary moved tag.
RETAINED_STUDIO_MANIFEST = "sha256:85699dab8c3c918cd15df1fe4b5feafd4da4645fec8d6581dd8de218e68b11f5"
RETAINED_STUDIO_CONFIG = "sha256:742e7240f02ec4c94f998464a394a04b17d85c79b8e93d138bf11a02baacb7d4"
FILES = {
    "apps/worker/src/automatic-narration-preparation.ts",
    "apps/worker/src/automatic-narration-recovery.test.ts",
    "apps/worker/src/automatic-narration-recovery.ts",
    "apps/worker/src/measured-choreography.test.ts",
    "apps/worker/src/measured-choreography.ts",
    "apps/worker/src/production.ts",
    "packages/ai/src/generation.test.ts",
    "packages/ai/src/generation.ts",
    "packages/ai/src/prompts.ts",
    "packages/schemas/src/diagram-objects.ts",
    "packages/storage/src/automatic-private-export-smoke.ts",
    "packages/storage/src/automatic-private-export.test.ts",
    "packages/storage/src/automatic-private-export.ts",
    "packages/storage/src/index.ts",
    "packages/storage/src/workflow.ts",
}
TESTS = [
    "packages/schemas/src/diagram-objects.test.ts",
    "packages/ai/src/generation.test.ts",
    "packages/ai/src/narration-choreography.test.ts",
    "apps/worker/src/measured-choreography.test.ts",
    "apps/worker/src/automatic-narration-recovery.test.ts",
    "packages/storage/src/automatic-private-export.test.ts",
]
RUNTIME_PATHS = ["apps", "packages", "examples", "e2e", "Dockerfile",
                 ".dockerignore", ".npmrc", "package.json", "pnpm-lock.yaml",
                 "pnpm-workspace.yaml", "compose.yaml", "tsconfig.json",
                 "tsconfig.e2e.json", "vitest.config.ts", "playwright.config.ts"]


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
            for name in ("original-storyboard.json", "media-checkpoints.json", "runtime.txt")}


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


def retained_studio(out):
    metadata = json.loads((PREVIOUS / "studio-build-metadata.json").read_text())
    build_log = (PREVIOUS / "studio-build.log").read_text()
    logged_manifests = re.findall(r"exporting manifest (sha256:[a-f0-9]{64})", build_log)
    logged_configs = re.findall(r"exporting config (sha256:[a-f0-9]{64})", build_log)
    actual = b.inspect(RETAINED_STUDIO_TAG)
    evidence = {
        "tag": RETAINED_STUDIO_TAG,
        "actualImageId": actual["Id"],
        "expectedManifestDigest": RETAINED_STUDIO_MANIFEST,
        "expectedConfigDigest": RETAINED_STUDIO_CONFIG,
        "metadataManifestDigest": metadata.get("containerimage.digest"),
        "metadataConfigDigest": metadata.get("containerimage.config.digest"),
        "loggedManifestDigests": logged_manifests,
        "loggedConfigDigests": logged_configs,
        "architecture": actual.get("Architecture"),
        "sourceRevision": actual["Config"]["Labels"].get("org.opencontainers.image.revision"),
    }
    save(out / "retained-studio-identity.json", evidence)
    print("Retained Studio identity:", json.dumps(evidence, indent=2), flush=True)
    require(evidence["metadataManifestDigest"] == RETAINED_STUDIO_MANIFEST,
            "Retained Studio metadata manifest differs from original export")
    require(set(logged_manifests) == {RETAINED_STUDIO_MANIFEST}
            and set(logged_configs) == {RETAINED_STUDIO_CONFIG},
            "Retained Studio build log export digests differ")
    require("containerimage.config.digest" not in metadata
            or metadata["containerimage.config.digest"] == RETAINED_STUDIO_CONFIG,
            "Retained Studio metadata config digest conflicts with original export")
    # The latest actual inspection established that this store uses the
    # manifest digest. Require that exact ID, not merely a matching tag.
    require(actual["Id"] == RETAINED_STUDIO_MANIFEST
            and actual["Architecture"] == "arm64"
            and actual["Os"] == "linux"
            and evidence["sourceRevision"] == SOURCE,
            "Retained Studio image identity differs from exact exported manifest")
    return actual["Id"]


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
    require((QUALIFICATION / "qualified-source.txt").read_text().strip() == SOURCE,
            "Missing measured source qualification")
    db_report = json.loads((QUALIFICATION / "database-smoke.log").read_text())
    require(db_report["passed"] and db_report["testDatabase"] == "framepilot_test"
            and db_report["measuredPreapprovalCache"] and db_report["measuredPreapprovalHold"]
            and db_report["fixtureOnly"] and not db_report["productionChanges"],
            "Measured database qualification missing")
    delta = run("git", "diff", "--name-status", "--no-renames", PARENT_SOURCE, SOURCE,
                "--", *RUNTIME_PATHS).splitlines()
    require({line.split("\t", 1)[1] for line in delta} == FILES
            and all(line.split("\t", 1)[0] in ("A", "M") for line in delta),
            "Unexpected runtime or dependency source delta")
    before = snapshot()
    idle()
    retained = evidence_hashes()
    out = Path(tempfile.mkdtemp(prefix="fp060-auto-corrected-candidates-", dir=ROOT / "tmp"))
    print("Evidence:", out, flush=True)
    save(out / "production-before.json", before)
    save(out / "retained-evidence-before.json", retained)
    candidates = {}
    failure = None
    phase = "full-regression"
    reused_regression = False
    reused_studio = False
    retained_studio_id = None
    try:
        if resume:
            prior = json.loads((PREVIOUS / "candidate-report.json").read_text())
            require(prior["qualifiedSource"] == SOURCE and not prior["passed"]
                    and prior["phase"] == "studio-verification"
                    and prior["failure"] == "Qualification failed: studio-regression.log"
                    and prior["candidates"] == {}
                    and not prior["productionDeploymentPerformed"],
                    "Unexpected retained failure report")
            require(json.loads((PREVIOUS / "production-before.json").read_text())
                    == json.loads((PREVIOUS / "production-after.json").read_text())
                    == before, "Production runtime changed since retained build")
            require(json.loads((PREVIOUS / "retained-evidence-before.json").read_text())
                    == retained, "Original diagnostic evidence changed")
            previous_log = PREVIOUS / "full-regression.log"
            log = re.sub(r"\x1b\[[0-9;]*m", "", previous_log.read_text())
            require(re.search(r"Test Files\s+179 passed \(179\)", log)
                    and re.search(r"Tests\s+1933 passed\s*\|\s*2 skipped \(1935\)", log),
                    "Retained full regression result missing")
            require("exec /usr/local/bin/pnpm: exec format error"
                    in (PREVIOUS / "studio-regression.log").read_text(),
                    "Unexpected retained launcher error")
            shutil.copyfile(previous_log, out / "full-regression.log")
            save(out / "retained-regression.json", {
                "sourceCommit": SOURCE, "priorEvidence": str(PREVIOUS),
                "sha256": hashlib.sha256(previous_log.read_bytes()).hexdigest(),
                "passedTests": 1933, "skippedTests": 2, "passedFiles": 179,
            })
            reused_regression = True
            print("Retained full regression: VERIFIED (1933 passed, 2 skipped)", flush=True)
            phase = "retained-studio-identity"
            retained_studio_id = retained_studio(out)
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
        for line in delta:
            status, name = line.split("\t", 1)
            tree = run("git", "ls-tree", SOURCE, "--", name)
            require(tree.startswith("100644 blob "), "Nonregular source file")
            data = run("git", "show", SOURCE + ":" + name, binary=True)
            dest = context / "overlay" / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            hashes[name] = hashlib.sha256(data).hexdigest()
            if status == "M":
                old_hashes[name] = hashlib.sha256(
                    run("git", "show", PARENT_SOURCE + ":" + name, binary=True)).hexdigest()
        save(out / "overlay-fingerprints.json", hashes)
        for service in ("studio", "worker"):
            phase = service + "-build"
            idle()
            require(snapshot() == before, "Production changed before candidate build")
            b.resources(25)
            parent_tag = (BUILD / (service + "-tag.txt")).read_text().strip()
            parent = b.inspect(parent_tag)
            require(parent["Id"] == PARENTS[service]
                    and parent["Config"]["Labels"]["org.opencontainers.image.revision"] == PARENT_SOURCE,
                    "Exact parent image missing")
            parent_probe = b.probe(parent_tag, old_hashes)
            tag = "framepilot-" + service + ":fp060-measured-" + SOURCE[:12] + "-" + out.name.split("-")[-1]
            if resume and service == "studio":
                tag = RETAINED_STUDIO_TAG
                require(b.inspect(tag)["Id"] == retained_studio_id,
                        "Retained Studio candidate identity changed after preflight")
                require(hashes == json.loads((PREVIOUS / "overlay-fingerprints.json").read_text()),
                        "Retained overlay differs from exact source")
                for name in ("studio-build.log", "studio-build-metadata.json"):
                    shutil.copyfile(PREVIOUS / name, out / name)
                print("Reusing exact previously built Studio candidate:", tag, flush=True)
            else:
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
                if resume:
                    require(current == json.loads((PREVIOUS / "studio-candidate-inventory.json").read_text())
                            and parent_probe == json.loads((PREVIOUS / "studio-parent-inventory.json").read_text()),
                            "Retained Studio compilation or runtime fingerprint differs from original probe")
                    reused_studio = True
            save(out / (service + "-parent-inventory.json"), parent_probe)
            save(out / (service + "-candidate-inventory.json"), current)
            logged(["docker", "run", "--rm", "--pull=never", "--network", "none",
                    "--memory", "2g", "--workdir", "/app", "--entrypoint", "/bin/sh",
                    candidate["Id"], "-ec", 'pnpm exec vitest run "$@"', "fp060-tests", *TESTS],
                   out / (service + "-regression.log"), 180)
            candidates[service] = {
                "tag": tag, "imageId": candidate["Id"], "parentId": parent["Id"],
                "sourceCommit": SOURCE, "overlayFiles": len(hashes),
                "parentLayersPreserved": True, "sourceHashesVerified": True,
                "selectedRuntimeInventoryUnchanged": True,
                "offlineFocusedTestsPassed": True,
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
            "candidates": candidates, "reusedFullRegression": reused_regression,
            "reusedStudioImage": reused_studio,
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
