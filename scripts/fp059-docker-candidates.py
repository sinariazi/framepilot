#!/usr/bin/env python3
"""Build FP-059 current-source private image candidates; never deploy or migrate."""
import fcntl
import importlib.util
import sys
from datetime import date
import json
import os
import subprocess
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "postcutover", ROOT / "scripts/fp059-postcutover.py")
post = importlib.util.module_from_spec(spec)
spec.loader.exec_module(post)
binding = post.binding
run, require, save = post.run, post.require, post.save
BASE = "4f8a5682dfca77b51a1ce7323c5348691fffc903"
DEPLOYED_SOURCE = "5829348540d6c9d5fc92334cff7b2ac53d64dc4e"
PRIOR = ROOT / "tmp/fp059-visual-policy-retry-VgINGgPW"
MANIFEST = "2b75528dcb784f95cb79b00c54f8c36802e1337914f16d4bc87789675030d579"


def image_id(reference):
    return json.loads(run("docker", "image", "inspect", reference))[0]["Id"]


def protected_images():
    # Preserve exact rollback images and the currently deployed aliases.
    return {
        reference: image_id(reference)
        for reference in (
            "framepilot-studio:latest", "framepilot-worker:latest",
            post.ready.IMAGES["studio"], post.ready.IMAGES["worker"],
            "sha256:c5f6ed3fa80f0e1f6ca6ae22a44a7086de8f98468e2e38763f1aac8142164c88",
            "sha256:cfc1a67ff2db33a147c8527496ee29809c7773265a4de97036ad039facb142da",
        )
    }


def main():
    require(sys.argv[1:] == ["--build-private-candidates"], "Explicit candidate build required")
    require(date.today() < date(2027, 1, 5), "Existing local-use exception requires review")
    require(not any(os.environ.get(k) for k in ("COMPOSE_FILE", "COMPOSE_ENV_FILES", "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES", "BUILDX_BUILDER")), "Unexpected environment override")
    require(run("uname", "-m") == "arm64"
            and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected Docker environment")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected clean main")
    require(not run("git", "diff", "--name-only", BASE, head, "--",
                    "apps", "packages", "examples", "Dockerfile", ".dockerignore", "compose.yaml",
                    "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc"),
            "Runtime source differs from accepted visual qualification")
    require(not run("git", "diff", "--name-only", DEPLOYED_SOURCE, head, "--",
                    "Dockerfile", ".dockerignore", "compose.yaml", "package.json",
                    "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc",
                    "packages/storage/migrations", "packages/media/python"),
            "Build, migration or speech adapter configuration changed")
    for path in run("git", "diff", "--name-only", DEPLOYED_SOURCE, head, "--",
                    "apps", "packages").splitlines():
        require(not path.endswith(("package.json", "requirements.txt", "requirements.lock",
                                   "pnpm-lock.yaml", ".npmrc"))
                and "migrations" not in Path(path).parts,
                "Unreviewed dependency or migration change: " + path)
    for name, digest in (
        ("pnpm-workspace.yaml", "f0cf0e4bc6676ecd2c5f0a5a95a7660b1aef9cdbeceb12d24bff3d7c2250b4f5"),
        ("pnpm-lock.yaml", "e3d7b67eabadd215d05e9efe09af53bd40eb5994afe07134b1fe3d6c025c6e2b"),
    ):
        require(binding.r.digest(ROOT / name) == digest, "Unreviewed dependency change: " + name)
    require(post.b.verify_manifest(PRIOR, MANIFEST) == {
        "implementation-stat.txt", "outcome.json", "production-before.json",
        "production-after.json", "source-qualification.log",
    }, "Prior evidence inventory changed")
    prior = post.r.read(PRIOR / "outcome.json")
    require(prior["commit"] == BASE and prior["passed"] is True
            and prior["sourceQualificationExitCode"] == 0
            and prior["focusedTestsPassed"] == 204 and prior["fullTestsPassed"] == 1310
            and prior["productionUnchanged"] and prior["newHostedRequests"] == 0
            and prior["newLanguageModelRequests"] == 0
            and not prior["productionPacingPolicyActivated"], "Source evidence not accepted")
    observed, deployed = post.accepted_evidence()
    binding.build.fixture_clear()
    for label in ("framepilot.fp059.pacing-integration", "framepilot.fp059.speech-holdout",
                  "framepilot.fp061.live", "framepilot.fp061.integration"):
        require(not run("docker", "ps", "-aq", "--filter", "label=" + label)
                and not run("docker", "network", "ls", "-q", "--filter", "label=" + label),
                "Existing qualification fixture: " + label)
    resources = binding.build.resources(25)
    before = post.production_fingerprint(observed, deployed)
    require(before == post.r.read(PRIOR / "production-before.json")
            == post.r.read(PRIOR / "production-after.json"),
            "Production baseline changed since source qualification")
    protected = protected_images()
    for service in ("studio", "worker"):
        require(protected["framepilot-" + service + ":latest"] == before[service]["image"],
                "Production image alias differs")
    out = Path(tempfile.mkdtemp(prefix="fp059-candidates-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    save(out / "build-boundary.json", {
        "qualifiedSourceCommit": BASE, "sourceQualificationManifest": MANIFEST,
        "deployedSourceCommit": DEPLOYED_SOURCE, "protectedImages": protected,
        "resourcePreflight": resources,
        "securityExceptionInherited": False,
    })
    images = {}
    failure = None
    try:
        with tempfile.TemporaryDirectory(prefix="fp059-context-") as directory:
            context = Path(directory)
            archive = out / "source.tar"
            with archive.open("xb") as stream:
                subprocess.run(["git", "archive", "--format=tar", head],
                               cwd=ROOT, stdout=stream, check=True, timeout=120)
            subprocess.run(["tar", "-xf", str(archive), "-C", directory],
                           check=True, timeout=120)
            require(not any((context / name).exists() or (context / name).is_symlink()
                            for name in (".env", "data", "models", "backups", "tmp")),
                    "Private runtime data present in tracked source archive")
            # .env.example is allowed; actual credentials, host mounts and build
            # arguments are never passed to the build. Keep the source archive local.
            for path in context.rglob("*"):
                require(not path.is_symlink() and
                        not (path.name.startswith(".env") and path.name not in (".env.example", ".env.test.example")),
                        "Unexpected tracked symlink or environment file")
            for service in ("studio", "worker"):
                tag = "framepilot-" + service + ":fp059-" + head[:12] + "-" + out.name[-8:]
                require(tag not in run("docker", "image", "ls", "--format", "{{.Repository}}:{{.Tag}}").splitlines(),
                        "Candidate tag already exists")
                print("Building private candidate:", tag, flush=True)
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
                require(image["Id"] not in [before[k]["image"]
                                          for k in ("studio", "worker", "db")],
                        "Candidate aliases a production image")
                version = run("docker", "run", "--rm", "--network", "none",
                              "--entrypoint", "node", image["Id"], "-p",
                              "require('/app/node_modules/.pnpm/cross-spawn@7.1.1/node_modules/cross-spawn/package.json').version")
                require(version == "7.1.1", "Patched dependency missing")
                images[service] = {"tag": tag, "id": image["Id"]}
                save(out / "candidate-images.json", images)
                print(service, image["Id"], flush=True)
                require(protected_images() == protected, "Protected image identity changed")
    except BaseException as error:
        failure = type(error).__name__
        print("Candidate build failed:", failure, flush=True)
    finally:
        try:
            after = post.production_fingerprint(observed, deployed)
            save(out / "production-after.json", after)
            require(after == before, "Production fingerprint changed")
            require(protected_images() == protected, "Protected image identity changed")
            require(len(post.b.verify_manifest(PRIOR, MANIFEST)) == 5, "Prior evidence changed")
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == head, "Source changed")
        except BaseException as error:
            failure = (failure + "; " if failure else "") + str(error)
        passed = failure is None and len(images) == 2
        save(out / "outcome.json", {
            "task": "FP-059", "slice": "current-source-docker-candidates", "commit": head, "passed": passed,
            "failure": failure, "candidateImages": images,
            "productionUnchanged": (out / "production-after.json").is_file()
                and json.loads((out / "production-after.json").read_text()) == before,
            "productionDeploymentPerformed": False,
            "productionMigrationPerformed": False,
            "realHostedRequests": 0,
            "securityQualificationPassed": False,
            "securityExceptionInherited": False,
            "runtimeQualificationPassed": False,
            "productionPacingPolicyActivated": False,
            "editorialApproval": False,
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
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
