#!/usr/bin/env python3
"""Build FP-037 private derived candidates from the exact deployed FP-036 parents."""
import hashlib
import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
spec = importlib.util.spec_from_file_location(
    "candidate_build", ROOT / "scripts/fp036-docker-candidates.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)
recovery = build.recovery
run, require, save, inspect = build.run, build.require, build.save, build.inspect
resources, probe = build.resources, build.probe
SOURCE = "0187ac678d34e6e23871ee1fa88e03b38424b0f3"
PARENT_SOURCE = "637d5b42cb45c617461a5a772bc73caa61317cad"
PARENTS = {
    "studio": {
        "source": PARENT_SOURCE,
        "tag": "framepilot-studio:fp036-candidate-637d5b42cb45",
        "id": "sha256:e9b37974b978dd1392a94ca92d23c660468c78aca3bdc22eb28188d65850459b",
    },
    "worker": {
        "source": PARENT_SOURCE,
        "tag": "framepilot-worker:fp036-candidate-637d5b42cb45",
        "id": "sha256:966bdf8f571c52fd344a7015ea3b0d21dcfe8d84a219f12839eba68258e26f8d",
    },
}


def read(path):
    return json.loads(path.read_text())


def verified_manifest(directory, count):
    require(directory.is_dir() and not directory.is_symlink()
            and directory.resolve().is_relative_to(ROOT.resolve()), "Unsafe evidence root")
    manifest = directory / "SHA256SUMS"
    require(manifest.is_file() and not manifest.is_symlink(), "Missing evidence manifest")
    seen = set()
    for line in manifest.read_text().splitlines():
        digest, name = line.split("  ", 1)
        path = directory / name
        require(re.fullmatch(r"[a-f0-9]{64}", digest)
                and not Path(name).is_absolute() and ".." not in Path(name).parts
                and name not in seen and path.is_file() and not path.is_symlink()
                and path.resolve().is_relative_to(directory.resolve()),
                "Unsafe evidence entry")
        require(recovery.digest(path) == digest, "Evidence digest mismatch: " + name)
        seen.add(name)
    require(len(seen) == count and "outcome.json" in seen, "Unexpected evidence inventory")
    return {"directory": str(directory), "files": count,
            "manifestSha256": recovery.digest(manifest)}


def accepted_evidence(baseline):
    integration = ROOT / "tmp/fp037/integration-wD2O182h"
    cutover = ROOT / "tmp/fp036/production-cutover-zq8t9_5r"
    movement = ROOT / "tmp/fp037/movement-fMFUI1"
    result = {
        "integration": verified_manifest(integration, 41),
        "movement": verified_manifest(movement, 29),
        "cutover": verified_manifest(cutover, 14),
    }
    outcome = read(integration / "outcome.json")
    require(outcome["passed"] is True and outcome["expandedBrowserTests"] == 2
            and outcome["fullBrowserTests"] == 44
            and outcome["legacyVisualFrames"] == outcome["legacyVisualFramesPassed"] == 18
            and outcome["productionUnchanged"] is True
            and outcome["compiledCandidateQualified"] is False
            and outcome["realDatabaseIntegrationQualified"] is False
            and outcome["productionDeploymentPerformed"] is False,
            "Slice 8A acceptance mismatch")
    comparison = read(integration / "legacy-visual-comparison.json")
    require(comparison["passed"] == comparison["total"] == len(comparison["results"]) == 18
            and all(item["pass"] and all(item[k] == 0 for k in (
                "mean", "changedFraction", "tileMean", "tileChangedFraction"))
                    for item in comparison["results"]), "Legacy pixel parity mismatch")
    require(baseline == read(integration / "production-before.json")
            == read(integration / "production-after.json")
            == read(cutover / "production-after.json"), "Production differs from accepted baseline")
    db = baseline["db"][0]
    state = run("docker", "exec", db, "psql", "-X", "-qAt",
                "-U", "framepilot", "-d", "framepilot", "-v", "ON_ERROR_STOP=1",
                "-c", "BEGIN READ ONLY; SELECT string_agg(version::text, ',' ORDER BY version) "
                "FROM framepilot_migrations; SELECT count(*) FROM native_workload_reservation; COMMIT;")
    require(state.splitlines() == [",".join(str(v) for v in range(1,13)), "0"],
            "Expected unchanged migration 12 and empty native reservation")
    result["productionMigration"] = 12
    return result


def fixture_clear():
    recovery.listener_clear()
    for port in (3101,3102):
        check = subprocess.run(["lsof","-nP",f"-iTCP:{port}","-sTCP:LISTEN"],
                               stdin=subprocess.DEVNULL,capture_output=True,timeout=10)
        require(check.returncode == 1 and not check.stdout and not check.stderr,
                "Qualification listener present or inspection failed")
    for label in ("framepilot.fp036.native-cli", "framepilot.fp036.publication",
                  "framepilot.fp036.compiled", "framepilot.fp036.rehearsal",
                  "framepilot.fp037.compiled"):
        require(not run("docker","ps","-aq","--filter","label="+label),
                "Retained qualification container: " + label)
        require(not run("docker","network","ls","-q","--filter","label="+label),
                "Retained qualification network: " + label)


def source_overlay(parent, head, context):
    require(parent == PARENT_SOURCE and head == SOURCE, "Unexpected source boundary")
    run("git", "merge-base", "--is-ancestor", parent, head)
    changes = run("git", "diff", "--name-status", "--no-renames", parent, head).splitlines()
    files = {}
    for entry in changes:
        status, path = entry.split("\t", 1)
        require(status in ("A","M") and re.fullmatch(r"[A-Za-z0-9_./\[\]-]+", path)
                and ".." not in Path(path).parts, "Unsafe source change: " + entry)
        if path.startswith(("docs/", "scripts/", "e2e/")) or path == "todo.md":
            continue
        require(path.startswith(("apps/", "packages/", "examples/registry/")),
                "Unexpected non-overlay change: " + path)
        require(not any(part in ("node_modules", ".next", "migrations", "python")
                        for part in Path(path).parts)
                and not path.endswith(("package.json", "pnpm-lock.yaml", ".npmrc",
                                       "requirements.txt", "requirements.lock")),
                "Dependency, generated source or migration change: " + path)
        tree = run("git", "ls-tree", head, "--", path)
        require(tree.startswith(("100644 blob ", "100755 blob ")),
                "Not a regular tracked source file")
        data = run("git", "show", head + ":" + path, binary=True)
        target = context / "overlay" / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        files[path] = hashlib.sha256(data).hexdigest()
    require({"packages/video/src/ComparisonScene.tsx",
             "packages/video/src/WhiteboardScene.tsx", "packages/video/src/QuoteScene.tsx",
             "packages/video/src/walk-cycle.ts", "packages/video/src/illustration-camera.ts",
             "apps/studio/app/projects/[id]/scene-properties.tsx",
             "examples/registry/comparison.json", "examples/registry/whiteboard.json",
             "examples/registry/quote.json"}.issubset(files), "Incomplete expanded registry overlay")
    return files


def main():
    require(sys.argv[1:] == [], "No arguments expected")
    require(run("uname", "-m") == "arm64", "Expected Apple Silicon")
    require(run("git", "branch", "--show-current") == "main", "Expected main")
    require(not run("git", "status", "--porcelain"), "Working tree not clean")
    checkout = run("git", "rev-parse", "HEAD")
    require(checkout == run("git", "rev-parse", "origin/main"), "Source not synchronized")
    head = SOURCE
    run("git", "merge-base", "--is-ancestor", head, checkout)
    require(not run("git", "diff", "--name-only", head, checkout, "--",
                    "apps", "packages", "examples", "Dockerfile", ".dockerignore",
                    "compose.yaml", "package.json", "pnpm-lock.yaml",
                    "pnpm-workspace.yaml", ".npmrc"),
            "Runtime source differs from accepted 8A")
    require(run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST")
            and not os.environ.get("BUILDX_BUILDER"),
            "Expected local Docker Desktop without builder overrides")
    baseline = recovery.production_snapshot()
    evidence_binding = accepted_evidence(baseline)
    fixture_clear()
    initial = resources(20)
    evidence_root = ROOT / "tmp/fp037"
    require(evidence_root.resolve().is_relative_to(ROOT.resolve()), "Unsafe evidence root")
    out = Path(tempfile.mkdtemp(prefix="docker-candidates-", dir=evidence_root))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", baseline)
    save(out / "resources-before.json", initial)
    save(out / "accepted-evidence.json", evidence_binding)
    candidates = {}
    failure = None
    try:
        # Check both parents and all overlay inputs before starting either build.
        prepared = {}
        for service, parent in PARENTS.items():
            parent_image = inspect(parent["tag"])
            require(parent_image["Id"] == parent["id"] == baseline[service][1],
                    "Exact approved parent unavailable: " + service)
            require(baseline["aliases"]["framepilot-" + service + ":latest"] == parent["id"],
                    "Production alias mismatch")
            tag = f"framepilot-{service}:fp037-candidate-{head[:12]}"
            check = subprocess.run(["docker", "image", "inspect", tag],
                                   stdin=subprocess.DEVNULL, capture_output=True, text=True)
            require(check.returncode == 1 and "No such image" in check.stderr,
                    "Candidate tag already exists or inspect failed: " + tag)
            context = out / (service + "-context")
            context.mkdir()
            files = source_overlay(parent["source"], head, context)
            save(out / (service + "-overlay.json"), files)
            prepared[service] = (parent, parent_image, tag, context, files)
        for service, (parent, parent_image, tag, context, files) in prepared.items():
            resources(20 if service == "studio" else 18)
            require(recovery.production_snapshot() == baseline, "Production changed before build")
            require(inspect(parent["tag"])["Id"] == parent["id"], "Parent tag moved")
            command = (
                "RUN rm -rf /app/apps/studio/.next && "
                "pnpm --filter @framepilot/studio build"
                if service == "studio" else
                "RUN pnpm --filter @framepilot/worker typecheck"
            )
            (context / "Dockerfile").write_text(
                "FROM " + parent["tag"] + "\n"
                "WORKDIR /app\n"
                "COPY --chown=node:node overlay/ /app/\n"
                + command + "\n"
                + ("WORKDIR /app/apps/worker\n" if service == "worker" else
                   "WORKDIR /app\n")
            )
            metadata = out / (service + "-build-metadata.json")
            print("Building isolated candidate:", tag, flush=True)
            with (out / (service + "-build.log")).open("w") as log:
                result = subprocess.run(
                    ["docker", "buildx", "build", "--platform", "linux/arm64",
                     "--load", "--pull=false", "--network=none", "--progress=plain",
                     "--provenance=mode=max", "--sbom=true",
                     "--metadata-file", str(metadata),
                     "--label", "org.opencontainers.image.revision=" + head,
                     "--tag", tag, "--file", str(context / "Dockerfile"), str(context)],
                    cwd=ROOT, stdin=subprocess.DEVNULL, stdout=log,
                    stderr=subprocess.STDOUT, timeout=600)
            require(result.returncode == 0, "Candidate build failed; inspect private build log")
            image = inspect(tag)
            require(image["Id"] != parent["id"]
                    and image["RootFS"]["Layers"][:len(parent_image["RootFS"]["Layers"])]
                    == parent_image["RootFS"]["Layers"], "Unexpected parent layer lineage")
            require(image["Config"]["User"] == parent_image["Config"]["User"] == "node"
                    and image["Config"]["Cmd"] == parent_image["Config"]["Cmd"]
                    and image["Config"]["Entrypoint"] == parent_image["Config"]["Entrypoint"]
                    and image["Config"]["WorkingDir"] == parent_image["Config"]["WorkingDir"],
                    "Runtime configuration changed")
            require(image["Config"]["Labels"]["org.opencontainers.image.revision"] == head,
                    "Source revision label mismatch")
            prior = probe(parent["tag"], {})
            current = probe(tag, files)
            require(prior["inventory"] == current["inventory"], "Runtime inventory changed")
            require(current["inventory"]["lockfile"] == hashlib.sha256(
                run("git", "show", head + ":pnpm-lock.yaml", binary=True)).hexdigest(),
                "Installed parent lockfile differs from accepted source")
            if service == "studio":
                require(current["studioBuildId"] and
                        current["studioBuildId"] != prior["studioBuildId"],
                        "Studio build ID missing or unchanged")
            save(out / (service + "-parent-inventory.json"), prior)
            save(out / (service + "-candidate-inventory.json"), current)
            candidates[service] = {
                "tag": tag, "imageId": image["Id"], "parentId": parent["id"],
                "sourceCommit": head, "overlayFiles": len(files),
                "parentLayersPreserved": True, "sourceHashesVerified": True,
                "selectedRuntimeInventoryUnchanged": True,
                "studioBuildId": current["studioBuildId"] if service == "studio" else None,
            }
            save(out / (service + "-candidate.json"), candidates[service])
            print(json.dumps(candidates[service], indent=2), flush=True)
            resources(18)
    except BaseException as error:
        failure = str(error)
        print("CANDIDATE QUALIFICATION FAILED:", failure, flush=True)
    finally:
        try:
            after = recovery.production_snapshot()
            save(out / "production-after.json", after)
            require(after == baseline, "Production changed")
            require(not run("git", "status", "--porcelain"), "Working tree changed")
            fixture_clear()
            save(out / "resources-after.json", resources(18))
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        save(out / "outcome.json", {
            "passed": failure is None and len(candidates) == 2,
            "failure": failure, "candidates": candidates,
            "sourceCommit": head, "qualificationCheckout": checkout,
            "additionalInference": False,
            "productionDeploymentAuthorized": False,
            "canonicalFullBuildQualified": False,
            "attestationsVerified": False, "liveCompiledRuntimeQualified": False,
            "riskDispositionApproved": False, "productionCutoverPerformed": False,
        })
        with (out / "SHA256SUMS").open("w") as manifest:
            for file in sorted(out.rglob("*")):
                if file.name != "SHA256SUMS" and file.is_file() and not file.is_symlink():
                    manifest.write(hashlib.sha256(file.read_bytes()).hexdigest()
                                   + "  " + str(file.relative_to(out)) + "\n")
        print("Evidence directory:", out, flush=True)
    require(failure is None and len(candidates) == 2, "Candidate build not accepted")
    print("FP-037 DERIVED CANDIDATES VERIFIED; NO DEPLOYMENT", flush=True)


if __name__ == "__main__":
    main()
