#!/usr/bin/env python3
"""Read-only FP-061 deployment readiness. Never stop, migrate or retag services."""
import importlib.util
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "binding", ROOT / "scripts/fp038-brand-binding.py")
binding = importlib.util.module_from_spec(spec)
spec.loader.exec_module(binding)
run, require, save, r = binding.run, binding.require, binding.save, binding.r
BASE = "5829348540d6c9d5fc92334cff7b2ac53d64dc4e"
IMAGES = {
    "studio": "sha256:7334ba92b3fffb18676b4edf58edb3a532f9ef934bde3f688047b32779c0608c",
    "worker": "sha256:4d996d0a5a70000d3addba648f7e34b4dddf913ce844cd00ee03c1767362e96a",
}
EVIDENCE = {
    "fp061-candidates-zqs2ojgb": ("67674dc555e6b10a5be58b93380a0514e49f84330f7ad8f61c0854d140b66bc2", BASE),
    "fp061-security-yc7vlc_b": ("43a1dfb978471fa5150fa7d702d0fa7a0a4010e5213d783252c26b7d709af1cc", BASE),
    "fp061-migration-rzk3nb0x": ("18f9df775bbe2085a9a78eba3112684aa2bfff825be2e85ffa27a12541ccc9ac", "ba750a9cb98bb119cdd3a5de03e6208464963be3"),
    "fp061-historical-4161mwna": ("f589457c2c3a5772847dd96a2cbdb0f6089082bc2d20cca4211c18a806558e77", "01fd4c349ee1db45f87e6ae6158437223346dadb"),
}


def main():
    require(run("uname", "-m") == "arm64"
            and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected Docker environment")
    require(not any(os.environ.get(k) for k in (
        "COMPOSE_FILE", "COMPOSE_ENV_FILES", "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES")),
        "Unexpected Compose environment override")
    require(not any((ROOT / n).exists() or (ROOT / n).is_symlink() for n in (
        "compose.override.yaml", "compose.override.yml",
        "docker-compose.override.yaml", "docker-compose.override.yml")),
        "Unexpected Compose override file")
    head = run("git", "rev-parse", "HEAD")
    require(head == run("git", "rev-parse", "origin/main")
            and run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain"), "Expected clean synchronized main")
    require(not run("git", "diff", "--name-only", BASE, head, "--",
                    "apps", "packages", "examples", "Dockerfile", ".dockerignore",
                    "compose.yaml", "package.json", "pnpm-lock.yaml",
                    "pnpm-workspace.yaml", ".npmrc"), "Candidate runtime source changed")
    outcomes = {}
    for name, (digest, commit) in EVIDENCE.items():
        path = ROOT / "tmp" / name
        require(r.digest(path / "SHA256SUMS") == digest, "Evidence manifest changed: " + name)
        subprocess.run(["shasum", "-a", "256", "-c", "SHA256SUMS"], cwd=path,
                       stdin=subprocess.DEVNULL, check=True, timeout=120)
        record = r.read(path / "outcome.json")
        require(record["commit"] == commit and record["passed"] is True
                and record["productionUnchanged"] is True
                and record["productionDeploymentPerformed"] is False
                and record["productionMigrationPerformed"] is False
                and record["realHostedRequests"] == 0, "Prior outcome not accepted")
        outcomes[name] = record
    history = outcomes["fp061-historical-4161mwna"]
    require(history["candidateImages"] == IMAGES and history["historicalApiReadbackPassed"]
            and history["historical"]["exactHistoricalApiMatch"]
            and history["historical"]["restoredDataUnchanged"]
            and history["historical"]["verifiedFiles"] == 120,
            "Historical qualification mismatch")
    before = binding.fingerprint()
    for name in EVIDENCE:
        path = ROOT / "tmp" / name
        require(before == r.read(path / "production-before.json")
                == r.read(path / "production-after.json"),
                "Production baseline changed: " + name)
    binding.build.fixture_clear()
    resources = binding.build.resources(20)
    snap = before["production"]
    for service, image in IMAGES.items():
        candidate = binding.build.inspect(image)
        require(candidate["Id"] == image and candidate["Architecture"] == "arm64"
                and candidate["Os"] == "linux" and candidate["Config"]["User"] == "node"
                and candidate["Config"]["Labels"]["org.opencontainers.image.revision"] == BASE,
                "Exact candidate identity mismatch")
        old = binding.old.info(snap[service][0])
        binding.old.safe_runtime(old, service)
        require(old["Image"] == snap[service][1] and old["State"]["Running"]
                and binding.build.inspect(snap[service][1])["Id"] == snap[service][1],
                "Rollback image unavailable")
    db = binding.old.info(snap["db"][0])
    require(db["State"]["Running"] and db["State"]["Health"]["Status"] == "healthy"
            and len(db["Mounts"]) == 1 and db["Mounts"][0]["Type"] == "volume"
            and db["Mounts"][0]["Destination"] == "/var/lib/postgresql/data",
            "Production database boundary mismatch")
    studio = binding.old.info(snap["studio"][0])
    require(studio["State"]["Health"]["Status"] == "healthy", "Production Studio unhealthy")
    backup = binding.BACKUP
    require(binding.old.compiled.verified_manifest(backup) == 23
            and r.read(backup / "outcome.json")["passed"] is True,
            "Historical backup not accepted")
    fingerprints = r.read(backup / "backup-fingerprints.json")
    require(set(fingerprints) == {"database.dump", "media.tar.gz"}, "Backup inventory mismatch")
    for name, digest in fingerprints.items():
        require(r.digest(backup / name) == digest, "Backup archive changed")
    # A historical backup is a restore fixture, not the current configuration
    # source. A fresh, verified maintenance-window backup remains mandatory.
    expected = {
        "database": r.read(backup / "database-inventory.json"),
        "sequences": r.read(backup / "sequence-inventory.json"),
        "ledger": r.read(backup / "migration-ledger.json"),
        "media": r.read(backup / "media-inventory.json"),
        "configuration": r.read(backup / "environment-fingerprint.json")["sha256"],
        "models": r.read(backup / "model-fingerprints.json"),
    }
    matches = {key: before[key] == value for key, value in expected.items()}
    differences = {}
    for key in ("database", "sequences", "media", "models"):
        old, current = expected[key], before[key]
        differences[key] = {
            "missingCount": len(set(old) - set(current)),
            "addedCount": len(set(current) - set(old)),
            "changedCount": sum(old[k] != current[k] for k in set(old) & set(current)),
        }
    data_matches = all(matches[k] for k in (
        "database", "sequences", "ledger", "media", "models"))
    comparison = {"matches": matches, "inventoryDifferenceCounts": differences,
                  "historicalBackupDataMatchesProduction": data_matches,
                  "historicalBackupMatchesProduction": all(matches.values()),
                  "historicalConfigurationUsedForDeployment": False,
                  "freshMaintenanceBackupRequired": True}
    print("Historical backup comparison:", json.dumps(comparison, indent=2), flush=True)
    require(data_matches, "Historical backup data differs: " +
            ", ".join(k for k in matches if k != "configuration" and not matches[k]))
    if not matches["configuration"]:
        print("Historical configuration fingerprint differs; checking current runtime instead.",
              flush=True)
    # Do not restore or use the historical .env. The accepted FP-061 baseline
    # already binds the current configuration hash; validate effective runtime
    # configuration independently below, including the actual DB endpoint.

    # Only inspect config. Never display resolved environment or credentials.
    proc = subprocess.run(["docker", "compose", "--profile", "app", "--profile", "worker",
                           "config", "--format", "json"], cwd=ROOT,
                          env=dict(os.environ, FRAMEPILOT_ENABLE_HOSTED_GENERATION="0",
                                   AI_GATEWAY_API_KEY="", FRAMEPILOT_ALLOW_REMOTE_OLLAMA="0"),
                          stdin=subprocess.DEVNULL, capture_output=True, timeout=30)
    require(proc.returncode == 0, "Prospective Compose config invalid")
    services = json.loads(proc.stdout)["services"]
    require(set(services) == {"db", "studio", "worker"}, "Unexpected Compose services")
    for service in IMAGES:
        cfg = services[service]
        env = cfg["environment"]
        require(env.get("FRAMEPILOT_ENABLE_HOSTED_GENERATION", "0") == "0"
                and not env.get("AI_GATEWAY_API_KEY")
                and env.get("FRAMEPILOT_ALLOW_REMOTE_OLLAMA", "0") == "0"
                and env.get("OLLAMA_BASE_URL") == "http://host.docker.internal:11434"
                and env.get("FRAMEPILOT_DATA_DIR") == "/app/data"
                and env.get("FRAMEPILOT_RENDER_CONCURRENCY") == "1"
                and env.get("FRAMEPILOT_INFERENCE_CONCURRENCY") == "1"
                and env["DATABASE_URL"] == binding.old.environment(
                    binding.old.info(snap[service][0]))["DATABASE_URL"],
                "Prospective runtime configuration is unsafe")
        require(cfg.get("init") is True and not cfg.get("privileged", False)
                and cfg.get("build", {}).get("target") == service,
                "Prospective runtime boundary mismatch")
        ports = cfg.get("ports", [])
        if service == "studio":
            require(len(ports) == 1 and ports[0]["host_ip"] == "127.0.0.1"
                    and str(ports[0]["published"]) == "3000"
                    and ports[0]["target"] == 3000, "Studio port is not loopback-only")
        else:
            require(not ports, "Worker publishes a port")
    del services, proc
    require(binding.fingerprint() == before and not run("git", "status", "--porcelain"),
            "Production or source changed during readiness")
    out = Path(tempfile.mkdtemp(prefix="fp061-readiness-", dir=ROOT / "tmp"))
    save(out / "outcome.json", {"task": "FP-061", "commit": head,
         "candidateBuildCommit": BASE, "candidateImages": IMAGES,
         "rollbackImages": {k: snap[k][1] for k in IMAGES},
         "passed": True, "historicalBackupMatchesProduction": all(matches.values()),
         "historicalBackupDataMatchesProduction": data_matches,
         "historicalBackupConfigurationMatchesProduction": matches["configuration"],
         "historicalBackupIntegrityVerified": True,
         "freshMaintenanceBackupRequired": True,
         "historicalApiReadbackPassed": True, "resources": resources,
         "prospectiveHostedGenerationDisabled": True,
         "prospectiveGatewayKeyEmpty": True, "prospectiveRemoteOllamaDisabled": True,
         "productionUnchanged": True, "freshBackupCreated": False,
         "riskDispositionApproved": False, "attestationsVerified": False,
         "productionDeploymentAuthorized": False, "productionMigrationPerformed": False,
         "productionDeploymentPerformed": False, "realHostedRequests": 0})
    save(out / "backup-comparison.json", comparison)
    save(out / "production-fingerprint.json", before)
    with (out / "SHA256SUMS").open("x") as stream:
        for path in sorted(out.iterdir()):
            if path.name != "SHA256SUMS":
                stream.write(r.digest(path) + "  " + path.name + "\n")
    print((out / "outcome.json").read_text())
    print("Evidence directory:", out)
    print("Manifest SHA-256:", r.digest(out / "SHA256SUMS"))


if __name__ == "__main__":
    main()
