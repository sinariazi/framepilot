#!/usr/bin/env python3
"""Build private derived application candidates; never deploy or retag production."""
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
sys.path.insert(0, str(ROOT / "scripts"))
spec = importlib.util.spec_from_file_location(
    "native_recovery", ROOT / "scripts/fp036-retained-native-recovery.py")
recovery = importlib.util.module_from_spec(spec)
spec.loader.exec_module(recovery)

PARENTS = {
    "studio": {
        "source": "fc8689884fcca72a3d79a100e07585538a298925",
        "tag": "framepilot-studio:fp051-fp052-incremental-fc86898",
        "id": "sha256:c15625ac39f996af53a9fd3860c1667b4710bcf378c60eb84fff55c2afa361bd",
    },
    "worker": {
        "source": "dfd8e77a1cdfb6e0deeb8d3a6946f963fb2b2b33",
        "tag": "framepilot-worker:fp053-attested-dfd8e77",
        "id": "sha256:ad97645360c810c66b931d7f5c98936e160c4cccd53db4a5f43e1ea17240b36a",
    },
}


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def run(*args, timeout=60, binary=False):
    result = subprocess.run(
        [str(arg) for arg in args], cwd=ROOT, stdin=subprocess.DEVNULL,
        capture_output=True, timeout=timeout,
    )
    if result.returncode:
        # Arguments may contain source file paths, but never DB credentials.
        raise RuntimeError("Command failed: " + str(args[0]) + ": "
                           + result.stderr.decode(errors="replace")[-2000:])
    return result.stdout if binary else result.stdout.decode().strip()


def save(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n")


def inspect(image):
    return json.loads(run("docker", "image", "inspect", image))[0]


def resources(min_disk):
    disk = shutil.disk_usage(ROOT).free / 2**30
    pressure = run("memory_pressure")
    swap = run("sysctl", "vm.swapusage")
    free = re.search(r"System-wide memory free percentage:\s*(\d+)%", pressure)
    used = re.search(r"used\s*=\s*([\d.]+)\s*([MGT])", swap)
    require(free and used, "Cannot interpret resource diagnostics")
    used_mib = float(used[1]) * {"M": 1, "G": 1024, "T": 1048576}[used[2]]
    result = {"diskFreeGiB": round(disk, 2), "memoryFreePercent": int(free[1]),
              "swapUsedMiB": used_mib}
    print("Resource preflight:", result, flush=True)
    require(disk >= min_disk and int(free[1]) >= 25 and used_mib <= 6144,
            "Build resource gate failed")
    require(run("ollama", "ps").splitlines()[1:] == [], "Ollama model loaded")
    recovery.listener_clear()
    return result


def source_overlay(parent, head, context):
    # Reject dependency changes. The only approved manifest change is a
    # source export in the video workspace, not a dependency modification.
    names = run("git", "diff", "--name-only", parent, head, "--",
                "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml",
                ".npmrc", "apps", "packages").splitlines()
    for path in names:
        if path.endswith("package.json"):
            require(path == "packages/video/package.json", "Unexpected package manifest change")
            old = json.loads(run("git", "show", parent + ":" + path))
            new = json.loads(run("git", "show", head + ":" + path))
            old["exports"]["./narrated-illustration-contracts"] = (
                "./src/narrated-illustration-contracts.ts")
            require(old == new, "Video package dependency or other metadata changed")
        else:
            require(not (path in ("pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc")
                         or path.endswith(("requirements.txt", "requirements.lock",
                                           "pnpm-lock.yaml", ".npmrc"))),
                    "Dependency configuration changed")
    delta = run("git", "diff", "--name-status", "--no-renames",
                parent, head, "--", "apps", "packages").splitlines()
    files = {}
    for entry in delta:
        status, path = entry.split("\t", 1)
        require(status in ("A", "M") and re.fullmatch(r"[A-Za-z0-9_./\[\]-]+", path)
                and ".." not in Path(path).parts, "Unsafe source overlay: " + entry)
        require(path.startswith(("apps/", "packages/"))
                and "node_modules" not in Path(path).parts
                and ".next" not in Path(path).parts, "Generated source overlay refused")
        tree = run("git", "ls-tree", head, "--", path)
        require(tree.startswith("100644 blob ") or tree.startswith("100755 blob "),
                "Not a regular tracked source file")
        data = run("git", "show", head + ":" + path, binary=True)
        target = context / "overlay" / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        files[path] = hashlib.sha256(data).hexdigest()
    require(files and "packages/storage/migrations/012_native_workload_reservation.sql"
            in files, "Missing migration-012 source overlay")
    return files


# Runtime inspection never runs the Studio server or managed Worker.
PROBE = r"""
const fs = require('node:fs');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const files = JSON.parse(process.argv[1]);
const hashes = {};
for (const path of Object.keys(files)) {
  const stat = fs.lstatSync('/app/' + path);
  if (!stat.isFile()) throw Error('Not a regular tracked file');
  hashes[path] = crypto.createHash('sha256').update(
    fs.readFileSync('/app/' + path)).digest('hex');
}
function exec(command, args) {
  return cp.execFileSync(command, args, {encoding:'utf8', timeout:30000,
    stdio:['ignore','pipe','pipe']}).trim();
}
function hash(path) {
  return crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
}
const inventory = {
  uid: process.getuid(), gid: process.getgid(), platform: process.platform,
  arch: process.arch, node: process.version,
  pnpm: exec('pnpm', ['--version']),
  dpkg: exec('dpkg-query', ['-W','-f=${Package}\t${Version}\n']).split('\n').sort(),
  python: exec('/opt/kokoro/bin/python', ['-c',
    'import importlib.metadata as m,json; print(json.dumps(sorted((d.metadata["Name"],d.version) for d in m.distributions())))']),
  ffmpeg: hash('/usr/bin/ffmpeg'), ffprobe: hash('/usr/bin/ffprobe'),
  whisper: hash('/usr/local/bin/whisper-cli'), lockfile: hash('/app/pnpm-lock.yaml'),
  chromium: fs.existsSync('/usr/bin/chromium') ? hash('/usr/bin/chromium') : null
};
const buildIdPath = '/app/apps/studio/.next/BUILD_ID';
const studioBuildId = fs.existsSync(buildIdPath)
  ? fs.readFileSync(buildIdPath, 'utf8').trim() : null;
console.log(JSON.stringify({hashes, inventory, studioBuildId}));
"""


def probe(image, files):
    result = json.loads(run(
        "docker", "run", "--rm", "--pull=never", "--network", "none",
        "--read-only", "--entrypoint", "node", image, "-e", PROBE,
        json.dumps(files), timeout=120))
    require(result["hashes"] == files, "Source overlay byte mismatch")
    require(result["inventory"]["uid"] == result["inventory"]["gid"] == 1000
            and result["inventory"]["arch"] == "arm64"
            and result["inventory"]["platform"] == "linux"
            and result["inventory"]["pnpm"] == "12.25.1", "Unexpected runtime identity")
    return result


def main():
    require(sys.argv[1:] == [], "No arguments expected")
    require(run("uname", "-m") == "arm64", "Expected Apple Silicon")
    require(run("git", "branch", "--show-current") == "main", "Expected main")
    require(not run("git", "status", "--porcelain"), "Working tree not clean")
    head = run("git", "rev-parse", "HEAD")
    require(head == run("git", "rev-parse", "origin/main"), "Source not synchronized")
    require(run("docker", "context", "show") == "desktop-linux", "Unexpected Docker context")
    baseline = recovery.production_snapshot()
    expected = json.loads((ROOT / "tmp/fp036/native-cli-verification-feany6f6"
                           / "production-after.json").read_text())
    require(baseline == expected, "Production differs from accepted 4j6 baseline")
    require(not run("docker", "ps", "-aq", "--filter",
                    "label=framepilot.fp036.native-cli"), "Retained native fixture")
    require(not run("docker", "ps", "-aq", "--filter",
                    "label=framepilot.fp036.publication"), "Retained publication fixture")
    initial = resources(18)
    evidence_root = ROOT / "tmp/fp036"
    require(evidence_root.resolve().is_relative_to(ROOT.resolve()), "Unsafe evidence root")
    out = Path(tempfile.mkdtemp(prefix="docker-candidates-", dir=evidence_root))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", baseline)
    save(out / "resources-before.json", initial)
    candidates = {}
    failure = None
    try:
        # Check both parents and all overlay inputs before starting either build.
        prepared = {}
        for service, parent in PARENTS.items():
            parent_image = inspect(parent["tag"])
            require(parent_image["Id"] == parent["id"] == baseline[service][1],
                    "Exact approved parent unavailable: " + service)
            tag = f"framepilot-{service}:fp036-candidate-{head[:12]}"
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
            resources(18 if service == "studio" else 12)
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
            resources(12)
    except BaseException as error:
        failure = str(error)
        print("CANDIDATE QUALIFICATION FAILED:", failure, flush=True)
    finally:
        try:
            after = recovery.production_snapshot()
            save(out / "production-after.json", after)
            require(after == baseline, "Production changed")
            require(not run("git", "status", "--porcelain"), "Working tree changed")
            save(out / "resources-after.json", resources(12))
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        save(out / "outcome.json", {
            "passed": failure is None and len(candidates) == 2,
            "failure": failure, "candidates": candidates,
            "sourceCommit": head, "additionalInference": False,
            "productionDeploymentAuthorized": False,
            "canonicalFullBuildQualified": False,
            "attestationsVerified": False, "liveCompiledRuntimeQualified": False,
        })
        with (out / "SHA256SUMS").open("w") as manifest:
            for file in sorted(out.rglob("*")):
                if file.name != "SHA256SUMS" and file.is_file() and not file.is_symlink():
                    manifest.write(hashlib.sha256(file.read_bytes()).hexdigest()
                                   + "  " + str(file.relative_to(out)) + "\n")
        print("Evidence directory:", out, flush=True)
    require(failure is None and len(candidates) == 2, "Candidate build not accepted")
    print("FP-036 DERIVED CANDIDATES VERIFIED; NO DEPLOYMENT", flush=True)


if __name__ == "__main__":
    main()
