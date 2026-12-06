#!/usr/bin/env python3
"""Build FP-061 private image candidates; never deploy or migrate."""
import importlib.util
import json
import os
import subprocess
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "binding", ROOT / "scripts/fp038-brand-binding.py")
binding = importlib.util.module_from_spec(spec)
spec.loader.exec_module(binding)
run, require, save = binding.run, binding.require, binding.save
BASE = "ad1fec954bd4d2995936d94a3e51e44ac03fbed7"
PRIOR = ROOT / "tmp/fp061-integration-s2ad2b4b"
MANIFEST = "51119ceb7140e0fa92298f71474de8bfd19ba9ef9980083e35de75ddcd690b97"


def main():
    require(run("uname", "-m") == "arm64"
            and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected Docker environment")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected clean main")
    require(not run("git", "diff", "--name-only", BASE, head, "--",
                    "apps", "packages", "Dockerfile", "compose.yaml",
                    "package.json"),
            "Runtime source differs from accepted integration")
    for name, digest in (
        ("pnpm-workspace.yaml", "f0cf0e4bc6676ecd2c5f0a5a95a7660b1aef9cdbeceb12d24bff3d7c2250b4f5"),
        ("pnpm-lock.yaml", "e3d7b67eabadd215d05e9efe09af53bd40eb5994afe07134b1fe3d6c025c6e2b"),
    ):
        require(binding.r.digest(ROOT / name) == digest, "Unreviewed dependency change: " + name)
    require(binding.r.digest(PRIOR / "SHA256SUMS") == MANIFEST,
            "Prior manifest changed")
    subprocess.run(["shasum", "-a", "256", "-c", "SHA256SUMS"],
                   cwd=PRIOR, check=True, stdin=subprocess.DEVNULL, timeout=120)
    prior = json.loads((PRIOR / "outcome.json").read_text())
    require(prior["commit"] == BASE and prior["passed"] is True
            and len(prior["checks"]) == 8 and all(prior["checks"].values())
            and prior["realHostedRequests"] == 0, "Integration evidence not accepted")
    binding.build.fixture_clear()
    binding.build.resources(25)
    before = binding.fingerprint()
    out = Path(tempfile.mkdtemp(prefix="fp061-candidates-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    images = {}
    failure = None
    try:
        with tempfile.TemporaryDirectory(prefix="fp061-context-") as directory:
            context = Path(directory)
            archive = out / "source.tar"
            with archive.open("xb") as stream:
                subprocess.run(["git", "archive", "--format=tar", head],
                               cwd=ROOT, stdout=stream, check=True, timeout=120)
            subprocess.run(["tar", "-xf", str(archive), "-C", directory],
                           check=True, timeout=120)
            require(not (context / ".env").exists(), "Secret in archive")
            for service in ("studio", "worker"):
                tag = "framepilot-" + service + ":fp061-" + head[:12] + "-" + out.name[-8:]
                with (out / (service + "-build.log")).open("xb") as log:
                    subprocess.run(
                        ["docker", "buildx", "build", "--load", "--platform", "linux/arm64",
                         "--target", service, "--tag", tag,
                         "--label", "org.opencontainers.image.revision=" + head,
                         directory], cwd=ROOT, stdin=subprocess.DEVNULL,
                        stdout=log, stderr=subprocess.STDOUT, check=True, timeout=7200)
                image = json.loads(run("docker", "image", "inspect", tag))[0]
                require(image["Architecture"] == "arm64" and image["Os"] == "linux"
                        and image["Config"]["User"] == "node"
                        and image["Config"]["Labels"]["org.opencontainers.image.revision"] == head,
                        "Candidate metadata mismatch")
                require(image["Id"] not in [before["production"][k][1]
                                          for k in ("studio", "worker", "db")],
                        "Candidate aliases a production image")
                version = run("docker", "run", "--rm", "--network", "none",
                              "--entrypoint", "node", image["Id"], "-p",
                              "require('/app/node_modules/.pnpm/cross-spawn@7.1.1/node_modules/cross-spawn/package.json').version")
                require(version == "7.1.1", "Patched dependency missing")
                images[service] = {"tag": tag, "id": image["Id"]}
                save(out / "candidate-images.json", images)
                print(service, image["Id"], flush=True)
    except BaseException as error:
        failure = type(error).__name__
        print("Candidate build failed:", failure, flush=True)
    finally:
        try:
            after = binding.fingerprint()
            save(out / "production-after.json", after)
            require(after == before, "Production fingerprint changed")
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == head, "Source changed")
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        passed = failure is None and len(images) == 2
        save(out / "outcome.json", {
            "task": "FP-061", "commit": head, "passed": passed,
            "failure": failure, "candidateImages": images,
            "productionUnchanged": (out / "production-after.json").is_file()
                and json.loads((out / "production-after.json").read_text()) == before,
            "productionDeploymentPerformed": False,
            "productionMigrationPerformed": False,
            "realHostedRequests": 0,
            "securityQualificationPassed": False,
            "migrationRehearsalPassed": False,
        })
        with (out / "SHA256SUMS").open("x") as manifest:
            for path in sorted(out.iterdir()):
                if path.is_file() and path.name != "SHA256SUMS":
                    manifest.write(binding.r.digest(path) + "  " + path.name + "\n")
        print((out / "outcome.json").read_text(), flush=True)
        print("Evidence directory:", out, flush=True)
        print("Manifest SHA-256:", binding.r.digest(out / "SHA256SUMS"), flush=True)
    if not passed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
