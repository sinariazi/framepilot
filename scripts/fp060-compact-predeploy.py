#!/usr/bin/env python3
"""Fresh verified backup, exact-image security and isolated startup, never deploy."""
import hashlib
import importlib.util
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
SOURCE = "35fb48ec0f606fb404a72cb62b8511a3e565de54"
BRANCH = "feat/fp060-private-auto-production"
PARENTS = {
    "studio": "sha256:85699dab8c3c918cd15df1fe4b5feafd4da4645fec8d6581dd8de218e68b11f5",
    "worker": "sha256:64a9d5048c196ee05629eca9972748f3152a2b8332b4ca8e0adead4c66c03be8",
    "db": "sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a",
}
CANDIDATES = {
    "studio": "sha256:a544dc9a8df638b110090b020c3f86500f4d615225808c2412a82c93bfc6d2b6",
    "worker": "sha256:4530c107a046703418fc7b0f70f77836d5b009f15b9cbfe4363568b049f6bc99",
}
TAGS = {
    "studio": "framepilot-studio:fp060-compact-35fb48ec0f60-q2ryrl_h",
    "worker": "framepilot-worker:fp060-compact-35fb48ec0f60-q2ryrl_h",
}
BUILD = ROOT / "tmp/fp060-compact-release-candidates-q2ryrl_h"
PRIOR_BACKUP = ROOT / "backups/fp060-measured-predeploy-_da57omb"
ACTIVATION = ROOT / "tmp/fp060-measured-activation-5z77o7m7"
CATALOG = ROOT / "local-assets/standard-architecture-v1"
CATALOG_SHA = "bfa787e8cad9f5605057e331b387044dc29e2c5654776e5b7ca589a6ecd767cd"
LABEL = "framepilot.fp060.compact-predeploy"


def load_helpers():
    spec = importlib.util.spec_from_file_location(
        "fp060_backup_helpers", ROOT / "scripts/fp036-predeploy-rehearsal.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


r = load_helpers()
run, require, save, digest = r.run, r.require, r.save, r.digest


def inspect(container):
    return json.loads(run("docker", "inspect", container))[0]


def snapshot():
    result = {}
    for service, image in PARENTS.items():
        name = "framepilot-" + service + "-1"
        obj = inspect(name)
        require(obj["Image"] == image and obj["State"]["Running"],
                "Unexpected production image or state: " + service)
        result[service] = {
            "id": obj["Id"], "image": image,
            "startedAt": obj["State"]["StartedAt"],
            "restartCount": obj["RestartCount"], "mounts": obj["Mounts"],
        }
    return result


def compare_existing(before, after, path="root"):
    # Permit additive response fields, but never silently accept changed or
    # missing historical values, reordered arrays, or changed artifact bindings.
    if isinstance(before, dict):
        require(isinstance(after, dict) and set(before) <= set(after),
                "Missing historical field: " + path)
        for key in before:
            compare_existing(before[key], after[key], path + "." + key)
    elif isinstance(before, list):
        require(isinstance(after, list) and len(before) == len(after),
                "Historical array changed: " + path)
        for index, item in enumerate(before):
            compare_existing(item, after[index], path + "[" + str(index) + "]")
    else:
        require(type(before) is type(after) and before == after,
                "Historical value changed: " + path)


READBACK = r"""
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const origin = "http://127.0.0.1:3000";
const out = { projects: {}, revisions: {}, exports: {}, verifiedFiles: 0, verifiedRanges: 0 };
async function get(path, status = 200, headers = {}) {
  const response = await fetch(origin + path, { headers, signal: AbortSignal.timeout(30000) });
  assert.equal(response.status, status, path);
  return response;
}
for (const group of ["projects", "revisions"]) {
  for (const id of ids[group]) {
    out[group][id] = await (await get("/api/v1/" + group + "/" + encodeURIComponent(id))).json();
  }
}
for (const record of ids.exports) {
  const path = "/api/v1/exports/" + encodeURIComponent(record.id);
  const detail = await (await get(path)).json();
  assert.equal(detail.id, record.id);
  assert.deepEqual(detail.artifacts, record.metadata);
  out.exports[record.id] = detail;
  if (!record.metadata) continue;
  assert.equal(Object.keys(record.metadata.files).length, 8);
  for (const [name, fingerprint] of Object.entries(record.metadata.files)) {
    const url = path + "/files/" + encodeURIComponent(name);
    const response = await get(url);
    const etag = '"' + fingerprint.sha256 + '"';
    assert.equal(response.headers.get("etag"), etag);
    const data = Buffer.from(await response.arrayBuffer());
    assert.equal(data.length, fingerprint.sizeBytes);
    assert.equal(createHash("sha256").update(data).digest("hex"), fingerprint.sha256);
    const end = Math.min(63, data.length - 1);
    const partial = await get(url, 206, { Range: "bytes=0-" + end, "If-Range": etag });
    assert.equal(partial.headers.get("content-range"), "bytes 0-" + end + "/" + data.length);
    assert.deepEqual(Buffer.from(await partial.arrayBuffer()), data.subarray(0, end + 1));
    out.verifiedFiles++;
    out.verifiedRanges++;
  }
}
console.log(JSON.stringify(out));
"""


def security_scan(out):
    # Scan only exact locally present image tags. Advisory lookup is not
    # inference. No --exit-code: collect findings rather than hide them.
    scanner = run("docker", "scout", "version", timeout=60)
    summaries = {}
    for service, image in CANDIDATES.items():
        require(json.loads(run("docker", "image", "inspect", TAGS[service]))[0]["Id"] == image,
                "Candidate moved before security scan")
        records = {}
        for variant, filters in (
            ("high-critical", ["--only-severity", "critical,high"]),
            ("critical", ["--only-severity", "critical"]),
            ("fixable-high-critical", ["--only-severity", "critical,high", "--only-fixed"]),
        ):
            target = out / (service + "-" + variant + ".sarif")
            with (out / (service + "-" + variant + ".log")).open("w") as log:
                proc = subprocess.run(
                    ["docker", "scout", "cves", "--format", "sarif", "--output", str(target),
                     *filters, "local://" + TAGS[service]],
                    stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                    timeout=600)
            require(proc.returncode == 0 and target.is_file(),
                    "Scout evidence collection failed: " + service + " " + variant)
            data = json.loads(target.read_text())
            require(data.get("version") == "2.1.0" and isinstance(data.get("runs"), list)
                    and bool(data["runs"]), "Invalid Scout SARIF")
            findings = [item for entry in data["runs"] for item in entry.get("results", [])]
            records[variant] = {
                "totalRecords": len(findings),
                "ruleIds": sorted({item.get("ruleId", "") for item in findings}),
                "cveIds": sorted(set(re.findall(r"CVE-\d{4}-\d{4,}", json.dumps(findings)))),
                "sha256": digest(target),
            }
        require(json.loads(run("docker", "image", "inspect", TAGS[service]))[0]["Id"] == image,
                "Candidate moved during security scan")
        summaries[service] = {"imageId": image, **records}
    result = {"scanner": scanner, "candidates": summaries, "riskAccepted": False}
    save(out / "security-summary.json", result)
    print("Exact candidate security evidence:", json.dumps(result, indent=2), flush=True)
    return result


def main():
    require(sys.argv[1:] == ["--qualify-only"],
            "Explicit qualification-only option required")
    require(run("git", "branch", "--show-current") == BRANCH
            and not run("git", "status", "--porcelain")
            and run("git", "rev-parse", "HEAD") == run("git", "rev-parse", "origin/" + BRANCH),
            "Expected synchronized clean feature branch")
    require(not run("git", "diff", "--name-only", SOURCE, "HEAD", "--",
                    "apps", "packages", "examples", "e2e", "Dockerfile", ".dockerignore",
                    ".gitignore", ".npmrc", "compose.yaml", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml",
                    "tsconfig.json", "tsconfig.e2e.json", "vitest.config.ts", "playwright.config.ts",
                    "scripts/framepilot-stage-architecture.py", "scripts/framepilot-provision-standard-architecture.py"),
            "Qualified runtime source changed")
    require(run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST") and not os.environ.get("DOCKER_CONTEXT"),
            "Expected local Docker Desktop")
    r.build.resources(25)
    for service, image in CANDIDATES.items():
        tag = TAGS[service]
        obj = json.loads(run("docker", "image", "inspect", tag))[0]
        require(obj["Id"] == image
                and obj["Config"]["Labels"]["org.opencontainers.image.revision"] == SOURCE,
                "Candidate identity changed")
    report = json.loads((BUILD / "candidate-report.json").read_text())
    require(report["passed"] and report["qualifiedSource"] == SOURCE
            and not report["productionDeploymentPerformed"]
            and not report["newDependenciesInstalled"] and not report["newMigrations"]
            and report["reusedFullRegression"] and report["priorPrivateRenderVerified"]
            and report["stableArtworkCatalogVerified"]
            and report["candidates"]["worker"]["stableArtworkStagingPassed"],
            "Corrected image qualification missing")
    for service, image in CANDIDATES.items():
        candidate = report["candidates"][service]
        require(candidate["imageId"] == image and candidate["tag"] == TAGS[service]
                and candidate["parentId"] == PARENTS[service]
                and candidate["parentLayersPreserved"] and candidate["sourceHashesVerified"]
                and candidate["selectedRuntimeInventoryUnchanged"] and candidate["offlineFocusedTestsPassed"],
                "Candidate evidence changed")
    previous = json.loads((PRIOR_BACKUP / "predeploy-report.json").read_text())
    require(previous["passed"] and previous["candidateImages"] ==
            {s: PARENTS[s] for s in CANDIDATES}, "Prior backup qualification missing")
    for name, sha in json.loads((PRIOR_BACKUP / "backup-fingerprints.json").read_text()).items():
        require(name in ("database.dump", "media.tar.gz")
                and digest(PRIOR_BACKUP / name) == sha, "Original backup changed")
    baseline = snapshot()
    require(all(baseline[s]["id"] == json.loads((BUILD / "production-after.json").read_text())[s]["id"]
                and baseline[s]["image"] == PARENTS[s]
                and baseline[s]["mounts"] == json.loads((BUILD / "production-after.json").read_text())[s]["mounts"]
                for s in baseline), "Production container or mounts changed since build")
    db = baseline["db"]["id"]
    media = ROOT / "data"
    for service in ("studio", "worker"):
        require(any(m["Type"] == "bind" and m["Destination"] == "/app/data"
                    and Path(m["Source"]).resolve() == media and m["RW"]
                    for m in baseline[service]["mounts"]), "Production media mount mismatch")
    r.idle(db, "framepilot")
    require(r.sql(db, "framepilot", "SELECT count(*) FROM native_workload_reservation") == "0",
            "Native workload reservation present")
    require(not (media / ".native-illustration.lock").exists(), "Native workload lock present")
    old_ledger = r.ledger(db, "framepilot")
    require([entry["version"] for entry in old_ledger] == list(range(1,24)),
            "Production ledger changed")
    prior_ledger = json.loads((PRIOR_BACKUP / "migrated-ledger.json").read_text())
    require([{k:v for k,v in x.items() if k != "applied_at"} for x in old_ledger]
            == [{k:v for k,v in x.items() if k != "applied_at"} for x in prior_ledger],
            "Production migration hashes changed")
    for entry in old_ledger:
        matches = list((ROOT / "packages/storage/migrations").glob(f"{entry['version']:03d}_*.sql"))
        require(len(matches) == 1 and digest(matches[0]) == entry["sha256"],
                "Production migration hash differs from source")
    catalog_receipt = json.loads(run(sys.executable, "-B",
        str(ROOT / "scripts/framepilot-provision-standard-architecture.py"),
        "--provision-private", timeout=300))
    require(catalog_receipt["passed"] and catalog_receipt["reused"]
            and catalog_receipt["assetCount"] == 4489
            and catalog_receipt["catalogSha256"] == CATALOG_SHA
            and not catalog_receipt["publicationAllowed"], "Stable artwork catalog missing or changed")
    backup_root = ROOT / "backups"
    backup_root.mkdir(exist_ok=True, mode=0o700)
    require(backup_root.resolve() == backup_root, "Unsafe backup root")
    out = Path(tempfile.mkdtemp(prefix="fp060-compact-predeploy-", dir=backup_root))
    print("Private backup and evidence:", out, flush=True)
    save(out / "production-before.json", baseline)
    nonce = secrets.token_hex(8)
    network = "fp060-compact-predeploy-" + nonce
    label = LABEL + "=" + nonce
    password = secrets.token_hex(24)
    network_id = None
    failure = None
    cleanup_errors = []
    result = {}
    containers = {}
    tables = sequences = files = models = env_hash = restored_media = config_inventory = None
    production_verified = False
    catalog_files = restored_catalog = None
    security = {}


    def start(kind, image, options, env):
        command = ["docker", "run", "-d", "--pull=never", "--name", network + "-" + kind,
                   "--label", label, "--network", network, *options]
        for key in env:
            command += ["--env", key]
        command.append(image)
        proc = subprocess.run(command, env=dict(os.environ, **env), stdin=subprocess.DEVNULL,
                              capture_output=True, text=True, timeout=90)
        require(proc.returncode == 0, "Isolated container launch failed: " + kind)
        cid = proc.stdout.strip()
        obj = inspect(cid)
        require(obj["Image"] == image and obj["Config"]["Labels"].get(LABEL) == nonce
                and set(obj["NetworkSettings"]["Networks"]) == {network}
                and not obj["HostConfig"]["PortBindings"], "Unexpected fixture boundary")
        containers[kind] = cid
        return cid

    try:
        tables = r.database_inventory(db, "framepilot")
        sequences = r.sequence_inventory(db, "framepilot")
        ids = r.inventory_ids(db, "framepilot")
        files = r.media_inventory(media)
        media_bytes = sum(item.get("sizeBytes", 0) for item in files.values())
        catalog_files = r.media_inventory(CATALOG)
        catalog_bytes = sum(item.get("sizeBytes", 0) for item in catalog_files.values())
        # Keep the existing 25 GiB reserve and budget uncompressed archives
        # plus verified extractions before starting the expensive scans.
        required_bytes = (25 * 2**30 + 2 * (media_bytes + catalog_bytes)
                          + (PRIOR_BACKUP / "database.dump").stat().st_size)
        print("Backup storage preflight:", json.dumps({
            "availableGiB": round(shutil.disk_usage(ROOT).free / 2**30, 2),
            "requiredGiB": round(required_bytes / 2**30, 2),
            "mediaGiB": round(media_bytes / 2**30, 2),
            "catalogGiB": round(catalog_bytes / 2**30, 2),
        }), flush=True)
        require(shutil.disk_usage(ROOT).free >= required_bytes,
                "Insufficient physical disk for archive and verified extraction")
        security = security_scan(out)
        models = {p: digest(ROOT / p) for p in r.MODELS}
        env_hash = digest(ROOT / ".env")
        require(models == json.loads((PRIOR_BACKUP / "model-fingerprints.json").read_text())
                and env_hash == json.loads((PRIOR_BACKUP / "environment-fingerprint.json").read_text())["sha256"],
                "Model or configuration changed since qualification")
        for name, sha in json.loads((PRIOR_BACKUP / "backup-fingerprints.json").read_text()).items():
            require(name in ("database.dump", "media.tar.gz")
                    and digest(PRIOR_BACKUP / name) == sha, "Original backup changed")
        save(out / "database-inventory.json", tables)
        save(out / "sequence-inventory.json", sequences)
        save(out / "media-inventory.json", files)
        save(out / "catalog-inventory.json", catalog_files)
        save(out / "catalog-provision.json", catalog_receipt)
        save(out / "migration-ledger.json", old_ledger)
        save(out / "model-fingerprints.json", models)
        save(out / "environment-fingerprint.json", {"sha256": env_hash})
        history = r.historical("http://127.0.0.1:3000", ids, media)
        save(out / "historical-before.json", history)

        # Always capture the current database; never restore over production.
        archive = out / "database.dump"
        with archive.open("xb") as stream:
            subprocess.run(["docker", "exec", db, "pg_dump", "--format=custom",
                            "--no-owner", "--no-privileges", "--no-password",
                            "-U", "framepilot", "-d", "framepilot"], stdout=stream,
                           stdin=subprocess.DEVNULL, check=True, timeout=300)
        require(archive.stat().st_size > 0, "Empty refreshed database dump")
        with archive.open("rb") as stream:
            listing = subprocess.run(["docker", "exec", "-i", db, "pg_restore", "--list"],
                                     stdin=stream, capture_output=True, check=True, timeout=90).stdout
        (out / "database-archive-list.txt").write_bytes(listing)
        for name in sequences:
            require(re.search(r"(?m)^\d+;\s+\d+\s+\d+\s+SEQUENCE SET public "
                              + re.escape(name) + r"\s", listing.decode()),
                    "Archive missing sequence value: " + name)
        tar = out / "media.tar.gz"
        r.create_archive(media, tar, files)
        restored_media = out / "restored-media"
        r.extract_verified(tar, restored_media, files)
        catalog_tar = out / "standard-architecture.tar.gz"
        r.create_archive(CATALOG, catalog_tar, catalog_files)
        restored_catalog = out / "restored-standard-architecture"
        r.extract_verified(catalog_tar, restored_catalog, catalog_files)
        require(digest(restored_catalog / "manifest.json") == CATALOG_SHA,
                "Restored catalog manifest differs")
        print("PASS: Pinned private artwork catalog backup and restoration", flush=True)
        # Keep credentials private locally, never emit them in a report.
        configuration = out / "private-config"
        configuration.mkdir(mode=0o700)
        shutil.copyfile(ROOT / ".env", configuration / ".env")
        (configuration / ".env").chmod(0o600)
        config_files = inspect(baseline["studio"]["id"])["Config"]["Labels"].get(
            "com.docker.compose.project.config_files", "").split(",")
        require(config_files and all(config_files), "Missing deployed Compose file list")
        config_inventory = []
        for i, raw in enumerate(config_files):
            path = Path(raw).resolve()
            require(path.is_relative_to(ROOT) and path.is_file(), "Missing or unsafe Compose source")
            destination = configuration / (str(i) + "-" + path.name)
            shutil.copyfile(path, destination)
            destination.chmod(0o600)
            config_inventory.append({"source": str(path), "backup": destination.name,
                                     "sha256": digest(destination)})
        previous_configs = json.loads((PRIOR_BACKUP / "compose-inventory.json").read_text())
        binding = json.loads((ACTIVATION / "compose-binding.json").read_text())
        require(config_files == binding["files"]
                and config_inventory[:-1] == previous_configs
                and config_inventory[-1]["sha256"] == binding["overlaySha256"],
                "Accepted deployed Compose configuration changed")
        save(out / "compose-inventory.json", config_inventory)
        save(out / "backup-fingerprints.json", {p.name: digest(p) for p in (archive, tar, catalog_tar)})
        require(r.database_inventory(db, "framepilot") == tables
                and r.sequence_inventory(db, "framepilot") == sequences
                and r.media_inventory(media) == files
                and r.media_inventory(CATALOG) == catalog_files and snapshot() == baseline,
                "Production changed during read-only backup")
        print("PASS: Database/media backup and extracted media fingerprints", flush=True)

        r.build.resources(25)
        network_id = run("docker", "network", "create", "--internal", "--label", label, network)
        net = json.loads(run("docker", "network", "inspect", network_id))[0]
        require(net["Internal"] and net["Labels"].get(LABEL) == nonce, "Network isolation failed")
        fixture = start("db", PARENTS["db"], ["--memory", "1g"], {
            "POSTGRES_DB": "framepilot", "POSTGRES_USER": "framepilot", "POSTGRES_PASSWORD": password})
        deadline = time.monotonic() + 120
        while subprocess.run(["docker", "exec", fixture, "pg_isready", "-h", "127.0.0.1",
                              "-U", "framepilot", "-d", "framepilot"],
                             capture_output=True, timeout=10).returncode:
            require(time.monotonic() < deadline, "Isolated database startup timed out")
            time.sleep(2)
        require(r.sql(fixture, "framepilot", "SELECT count(*) FROM pg_tables WHERE schemaname='public'") == "0",
                "Restore target is not empty")
        with archive.open("rb") as stream:
            subprocess.run(["docker", "exec", "-i", fixture, "pg_restore", "--single-transaction",
                            "--exit-on-error", "--no-owner", "--no-acl", "-U", "framepilot",
                            "-d", "framepilot"], stdin=stream, check=True, timeout=300)
        require(r.database_inventory(fixture, "framepilot") == tables
                and r.sequence_inventory(fixture, "framepilot") == sequences,
                "Restored database or sequence differs from production")
        print("PASS: All historical tables and sequence values restored", flush=True)

        env = {
            "DATABASE_URL": "postgresql://framepilot:" + password + "@" + network + "-db:5432/framepilot",
            "OLLAMA_BASE_URL": "http://127.0.0.1:1", "OLLAMA_MODEL": "gemma4:12b",
            "FRAMEPILOT_ALLOW_HOST_OLLAMA": "0", "FRAMEPILOT_ALLOW_REMOTE_OLLAMA": "0",
            "FRAMEPILOT_ENABLE_HOSTED_GENERATION": "0", "FRAMEPILOT_ENABLE_HOSTED_RECOVERY": "0",
            "AI_GATEWAY_API_KEY": "", "FRAMEPILOT_CONTAINER_STUDIO": "1",
            "FRAMEPILOT_DATA_DIR": "/app/data", "FRAMEPILOT_RENDER_CONCURRENCY": "1",
            "FRAMEPILOT_INFERENCE_CONCURRENCY": "1",
        }
        code = ('import assert from "node:assert/strict";'
                'import {createPool,migrate} from "@framepilot/storage";'
                'const pool=createPool(process.env.DATABASE_URL);'
                'try {assert.deepEqual(await migrate(pool),[]);'
                'console.log("Existing 23 migrations verified; no new migrations");}'
                'finally {await pool.end();}')
        subprocess.run(["docker", "run", "--rm", "--pull=never", "--label", label,
                        "--network", network, "--memory", "1g", "--env", "DATABASE_URL",
                        "--workdir", "/app/apps/worker", "--entrypoint", "node",
                        CANDIDATES["worker"], "--import", "tsx", "--input-type=module", "-e", code],
                       env=dict(os.environ, **env), check=True, timeout=120)
        migrated = r.database_inventory(fixture, "framepilot")
        ledger = r.ledger(fixture, "framepilot")
        require(migrated == tables and ledger == old_ledger
                and r.sequence_inventory(fixture, "framepilot") == sequences,
                "Existing schema verification modified restored data")
        for entry in ledger:
            files_for_version = list((ROOT / "packages/storage/migrations").glob(
                f"{entry['version']:03d}_*.sql"))
            require(len(files_for_version) == 1 and digest(files_for_version[0]) == entry["sha256"],
                    "Migrated ledger hash mismatch")
        save(out / "migrated-ledger.json", ledger)
        mounts = ["--mount", "type=bind,src=" + str(restored_media) + ",dst=/app/data,readonly"]
        for model in r.MODELS:
            mounts += ["--mount", "type=bind,src=" + str(ROOT / model) + ",dst=/app/" + model + ",readonly"]
        studio = start("studio", CANDIDATES["studio"], ["--init", "--memory", "2g", *mounts], env)
        deadline = time.monotonic() + 120
        while True:
            require(inspect(studio)["State"]["Running"], "Candidate Studio stopped")
            probe = subprocess.run(["docker", "exec", studio, "node", "-e",
                "fetch('http://127.0.0.1:3000/projects').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"],
                capture_output=True, timeout=15)
            if probe.returncode == 0:
                break
            require(time.monotonic() < deadline, "Candidate Studio startup timeout")
            time.sleep(2)
        code = "const ids = " + json.dumps(ids) + ";\n" + READBACK
        proc = subprocess.run(["docker", "exec", "-i", studio, "node", "--input-type=module"],
                              input=code, capture_output=True, text=True, timeout=900)
        (out / "studio-readback.log").write_text(proc.stderr)
        require(proc.returncode == 0, "Candidate historical API failed; inspect studio-readback.log")
        candidate_history = json.loads(proc.stdout)
        save(out / "historical-candidate.json", candidate_history)
        compare_existing(history, candidate_history)
        require(r.database_inventory(fixture, "framepilot") == migrated,
                "Historical readback modified isolated data")
        print("PASS: Compiled Studio historical API, artifact hashes and ranges:",
              candidate_history["verifiedFiles"], candidate_history["verifiedRanges"], flush=True)
        run("docker", "stop", "--time", "15", studio, timeout=30)

        # Idle Worker only: no synthetic jobs, no real inference or rendering.
        worker = start("worker", CANDIDATES["worker"], ["--init", "--memory", "2g", *mounts,
            "--mount", "type=bind,src=" + str(restored_catalog)
            + ",dst=/app/local-assets/standard-architecture-v1,readonly"], env)
        require(any(m["Destination"] == "/app/local-assets/standard-architecture-v1"
                    and not m["RW"] for m in inspect(worker)["Mounts"]),
                "Isolated artwork mount is not read-only")
        receipt = json.loads(run("docker", "exec", worker, "/bin/sh", "-ec",
            'd=$(mktemp -d); python3 -B /app/scripts/framepilot-stage-architecture.py "$d" \'["generic:application","generic:server"]\'',
            timeout=180))
        require(receipt == json.loads((BUILD / "worker-artwork-receipt.json").read_text()),
                "Restored artwork staging receipt differs")
        save(out / "restored-artwork-receipt.json", receipt)
        print("PASS: Restored catalog stages exact artwork inside isolated Worker", flush=True)
        deadline = time.monotonic() + 60
        while True:
            require(inspect(worker)["State"]["Running"], "Candidate Worker stopped")
            logs = run("docker", "logs", worker)
            if "Workflow worker ready." in logs:
                break
            require(time.monotonic() < deadline, "Candidate Worker readiness timeout")
            time.sleep(2)
        time.sleep(5)
        require(inspect(worker)["State"]["Running"], "Candidate Worker failed after startup")
        r.idle(fixture, "framepilot")
        require(r.database_inventory(fixture, "framepilot") == migrated
                and r.sequence_inventory(fixture, "framepilot") == sequences,
                "Idle candidate Worker modified restored data")
        print("PASS: Exact candidate Worker started on isolated migrated database", flush=True)
        result = {
            "backupRestorePassed": True, "mediaBackupPassed": True,
            "backupRefreshed": True, "backupFingerprints": {f.name: digest(f) for f in (archive, tar, catalog_tar)},
            "catalogBackupRestorePassed": True, "catalogSha256": CATALOG_SHA,
            "catalogAssetsVerified": 4489, "catalogStagingPassed": True,
            "priorBackup": str(PRIOR_BACKUP),
            "historicalTables": len(tables) - 1, "sequencesVerified": len(sequences),
            "mediaFilesVerified": sum(not item.get("directory") for item in files.values()),
            "migrationsApplied": [], "existingMigrationsVerified": list(range(1,24)),
            "historicalProjects": len(ids["projects"]), "historicalRevisions": len(ids["revisions"]),
            "historicalExports": len(ids["exports"]),
            "verifiedExportFiles": candidate_history["verifiedFiles"],
            "verifiedExportRanges": candidate_history["verifiedRanges"],
            "compiledStudioReadbackPassed": True, "idleWorkerStartupPassed": True,
        }
    except BaseException as error:
        failure = str(error).replace(password, "[REDACTED]") if isinstance(error, RuntimeError) else type(error).__name__
        print("Predeployment qualification stopped:", failure, flush=True)
    finally:
        try:
            for cid in run("docker", "ps", "-aq", "--filter", "label=" + label).splitlines():
                obj = inspect(cid)
                require(obj["Id"] not in [v["id"] for v in baseline.values()]
                        and obj["Config"]["Labels"].get(LABEL) == nonce,
                        "Fixture ownership mismatch")
                run("docker", "rm", "-fv", obj["Id"], timeout=60)
            if network_id:
                obj = json.loads(run("docker", "network", "inspect", network_id))[0]
                require(obj["Labels"].get(LABEL) == nonce, "Network ownership mismatch")
                run("docker", "network", "rm", network_id)
        except BaseException as error:
            cleanup_errors.append(type(error).__name__)
        try:
            after = snapshot()
            save(out / "production-after.json", after)
            require(after == baseline, "Production runtime changed")
            require(r.ledger(db, "framepilot") == old_ledger, "Production migration ledger changed")
            if tables is not None:
                require(r.database_inventory(db, "framepilot") == tables, "Production database changed")
            if sequences is not None:
                require(r.sequence_inventory(db, "framepilot") == sequences, "Production sequences changed")
            if files is not None:
                require(r.media_inventory(media) == files, "Production media changed")
            if catalog_files is not None:
                require(r.media_inventory(CATALOG) == catalog_files, "Production catalog changed")
            if restored_catalog is not None and result:
                require(r.media_inventory(restored_catalog) == catalog_files, "Restored catalog changed")
            if env_hash is not None:
                require(digest(ROOT / ".env") == env_hash, "Environment changed")
            if models is not None:
                require({p: digest(ROOT / p) for p in r.MODELS} == models, "Models changed")
            if restored_media is not None and result:
                require(r.media_inventory(restored_media) == files, "Restored media changed")
            for item in config_inventory or []:
                require(digest(Path(item["source"])) == item["sha256"], "Compose source changed")
            production_verified = all(value is not None for value in (tables, sequences, files, models, env_hash, config_inventory, catalog_files))
        except BaseException as error:
            cleanup_errors.append(str(error) if isinstance(error, RuntimeError) else type(error).__name__)
        passed = failure is None and not cleanup_errors and bool(result)
        final = {
            "passed": passed, "failure": failure, "cleanupErrors": cleanup_errors,
            "qualifiedSource": SOURCE, "candidateImages": CANDIDATES,
            **result, "security": security, "productionUnchangedVerified": production_verified,
            "productionDeploymentPerformed": False, "productionMigrationPerformed": False,
            "newInferenceRequests": 0, "realVideoProductionTested": False,
            "securityRiskAccepted": False, "editorialApproval": False,
        }
        save(out / "predeploy-report.json", final)
        print(json.dumps(final, indent=2), flush=True)
        print("Private evidence:", out, flush=True)
        if not passed:
            raise SystemExit(1)


if __name__ == "__main__":
    main()
