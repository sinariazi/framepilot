#!/usr/bin/env python3
"""Read-only inspection and explicit retirement of the synthetic FP-036 fixture.

Never release a production reservation or signal a recorded process ID.
Actual native failures require manual operator investigation.
"""

import argparse
import hashlib
import json
import os
import re
import subprocess
from pathlib import Path

from fp036_listener import parse_listeners

ROOT = Path(__file__).resolve().parents[1]
COMPOSE = ["docker", "compose", "--project-name", "framepilot",
           "--profile", "app", "--profile", "worker"]


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def run(*args, input_text=None):
    # Never let a child inherit the operator's terminal or shell heredoc.
    # Only the read-only SQL call receives its explicitly supplied input.
    input_options = (
        {"stdin": subprocess.DEVNULL} if input_text is None
        else {"input": input_text}
    )
    result = subprocess.run(
        [str(arg) for arg in args], cwd=ROOT, text=True,
        capture_output=True, timeout=30, **input_options,
    )
    require(result.returncode == 0, "Inspection command failed: " + str(args[0]))
    return result.stdout.strip()


def read(path):
    require(path.is_file() and not path.is_symlink(), "Invalid evidence file")
    return json.loads(path.read_text())


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def listener_clear():
    result = subprocess.run(
        ["lsof", "-nP", "-iTCP:8188", "-sTCP:LISTEN", "-Fpfn"],
        stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=10,
    )
    require(result.returncode in (0, 1) and not result.stderr.strip()
            and (result.returncode == 0) == bool(result.stdout.strip()),
            "Listener inspection failed")
    require(not parse_listeners(result.stdout), "Native listener is still present")


def production_ids():
    result = {}
    for service in ("studio", "worker", "db"):
        cid = run(*COMPOSE, "ps", "-q", service)
        require(re.fullmatch(r"[a-f0-9]{64}", cid), "Missing production service")
        info = json.loads(run("docker", "inspect", cid))[0]
        require(info["State"]["Running"], "Production service stopped")
        result[service] = [cid, info["Image"]]
    return result


def production_snapshot():
    result = production_ids()
    result["aliases"] = {
        tag: run("docker", "image", "inspect", tag, "--format", "{{.Id}}")
        for tag in ("framepilot-studio:latest", "framepilot-worker:latest", "postgres:16")
    }
    sql = "BEGIN READ ONLY; "
    for table in ("assets", "exports", "jobs", "projects", "revisions",
                  "frozen_manifests", "workflow_runs", "render_attempts",
                  "export_artifacts"):
        sql += (
            f"SELECT '{table}',count(*),md5(coalesce(string_agg("
            "row_to_json(t)::text,chr(10) ORDER BY row_to_json(t)::text),'')) "
            f"FROM public.{table} t; "
        )
    sql += ("SELECT 'active',count(*) FROM public.jobs WHERE status::text "
            "NOT IN ('completed','failed','cancelled'); COMMIT;")
    result["database"] = run(
        *COMPOSE, "exec", "-T", "db", "psql", "-X", "-q", "-A", "-t",
        "-U", "framepilot", "-d", "framepilot", "-v", "ON_ERROR_STOP=1",
        "-c", sql,
    )
    require("active|0" in result["database"].splitlines(), "Production queue not idle")
    return result


def group_absent(path):
    record = read(path)
    pid = record["processGroup"]
    require(type(pid) is int and pid > 1, "Invalid process group evidence")
    try:
        os.killpg(pid, 0)
    except ProcessLookupError:
        return True
    # A reused PID is also a reason to refuse; never signal it.
    return False


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("inspect", "retire-synthetic-test"))
    parser.add_argument("evidence")
    args = parser.parse_args()
    evidence = Path(args.evidence)
    require(not evidence.is_symlink(), "Symlink evidence root refused")
    root = evidence.resolve(strict=True)
    require(root.parent == (ROOT / "tmp/fp036").resolve()
            and re.fullmatch(r"native-cli-verification-[a-zA-Z0-9_-]+", root.name),
            "Expected private native qualification evidence")
    require(root.stat().st_uid == os.getuid()
            and root.stat().st_mode & 0o077 == 0,
            "Evidence directory is not owner-only")

    # Read-only, exact manifest verification; do not print secret bytes/hashes.
    manifest = root / "SHA256SUMS"
    require(manifest.is_file() and not manifest.is_symlink(), "Missing manifest")
    verified = set()
    for line in manifest.read_text().splitlines():
        match = re.fullmatch(r"([a-f0-9]{64})  (.+)", line)
        require(match, "Invalid evidence manifest")
        relative = Path(match[2])
        require(not relative.is_absolute() and ".." not in relative.parts,
                "Unsafe manifest path")
        path = root / relative
        require(path.resolve().is_relative_to(root) and not path.is_symlink()
                and path.is_file() and relative not in verified,
                "Unsafe evidence file")
        require(digest(path) == match[1], "Evidence digest mismatch")
        verified.add(relative)
    for name in ("outcome.json", "retained-database.json", "production-before.json",
                 "production-after.json", "database-binding.txt"):
        require(Path(name) in verified, "Required evidence not verified")

    outcome = read(root / "outcome.json")
    retained = read(root / "retained-database.json")
    cid, label = retained["container"], retained["label"]
    require(isinstance(cid, str) and re.fullmatch(r"[a-f0-9]{64}", cid),
            "Invalid retained container ID")
    match = re.fullmatch(r"framepilot\.fp036\.native-cli=([a-f0-9]{16})", label)
    require(match, "Unexpected qualification label")
    nonce = match[1]
    role = "fp036_" + nonce
    ids_before = production_ids()
    baseline = read(root / "production-before.json")
    require(all(baseline[k] == ids_before[k] for k in ids_before),
            "Production identities no longer match recorded baseline")
    require(cid not in [value[0] for value in ids_before.values()],
            "Refusing production container")
    require(run("docker", "ps", "-aq", "--no-trunc", "--filter", "label=" + label) == cid,
            "Retained label does not resolve uniquely")
    info = json.loads(run("docker", "inspect", cid))[0]
    require(info["Id"] == cid and info["Name"] == "/fp036-native-cli-" + nonce
            and info["Config"]["Labels"].get("framepilot.fp036.native-cli") == nonce
            and info["Image"] == ids_before["db"][1] and info["State"]["Running"],
            "Retained container identity mismatch")
    binding = run("docker", "port", cid, "5432/tcp")
    port = re.fullmatch(r"127\.0\.0\.1:(\d+)", binding)
    require(port and 1024 <= int(port[1]) <= 65535 and port[1] != "5433",
            "Unexpected private database binding")
    require(binding == (root / "database-binding.txt").read_text().strip(),
            "Database binding changed")

    sql = """
BEGIN READ ONLY;
SELECT json_build_object(
    'database', current_database(),
    'role', current_user,
    'latestMigration', (SELECT max(version) FROM framepilot_migrations),
    'tokens', (SELECT coalesce(json_agg(token::text),'[]'::json)
               FROM native_workload_reservation),
    'jobs', (SELECT coalesce(json_agg(json_build_object(
                 'id', id, 'status', status, 'attempt', attempt,
                 'progress', progress) ORDER BY id),'[]'::json) FROM jobs),
    'assets', (SELECT count(*) FROM assets));
COMMIT;
"""
    def database_state():
        return json.loads(run(
            "docker", "exec", "-i", cid, "psql", "-X", "-q", "-A", "-t",
            "-U", role, "-d", role, "-v", "ON_ERROR_STOP=1",
            input_text=sql,
        ))

    state = database_state()
    require(state["database"] == role and state["role"] == role
            and state["latestMigration"] == 12, "Unexpected private DB identity")
    operator_mode = outcome.get("operatorMode") is True
    token_path = root / ("operator-owner.json" if operator_mode
                         else "reservation-token.txt")
    require(Path(token_path.name) in verified, "Missing verified ownership evidence")
    require(token_path.stat().st_uid == os.getuid()
            and token_path.stat().st_mode & 0o077 == 0
            and token_path.stat().st_nlink == 1, "Token file is not owner-only")
    if operator_mode:
        owner = read(token_path)
        require(set(owner) == {"schemaVersion", "databaseName", "databaseRole",
                               "databasePort", "dataDir", "token"}
                and owner["schemaVersion"] == 1
                and owner["databaseName"] == owner["databaseRole"] == role
                and owner["databasePort"] == port[1]
                and owner["dataDir"] == str(root / "data"),
                "Ownership record binding mismatch")
        token = owner["token"]
    else:
        token = token_path.read_text().strip()
    require(re.fullmatch(r"[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}", token),
            "Invalid owner token format")
    summary = {
        "readOnlyInspection": True,
        "syntheticRetentionTest": outcome.get("syntheticRetentionTest") is True,
        "reservationCount": len(state["tokens"]),
        "exactOwnerRetained": state["tokens"] == [token],
        "jobs": state["jobs"],
        "assets": state["assets"],
        "verifiedEvidenceFiles": len(verified),
        "productionIdentityUnchanged": True,
        "productionDeploymentAuthorized": False,
    }
    print(json.dumps(summary, indent=2), flush=True)
    if args.action == "inspect":
        return

    # Only a successfully exercised synthetic retention test can be retired.
    # A real native failure is never eligible for this operation.
    require(not operator_mode
            and outcome.get("syntheticRetentionTest") is True
            and outcome.get("syntheticFailureInjected") is True
            and outcome.get("ownedProcessGroupsStopped") is True
            and outcome.get("passed") is False
            and outcome.get("failure") == "Intentional synthetic native supervisor failure."
            and outcome.get("cleanupErrors") ==
                ["Unresolved native reservation; disposable database retained."]
            and outcome.get("reservationAcquired") is True
            and outcome.get("reservationReleasedAfterShutdown") is False
            and outcome.get("managedWorkerDeferred") is True
            and outcome.get("managedWorkerResumed") is False
            and outcome.get("generationElapsedMs") is None
            and outcome.get("registeredAndDiscovered") is False,
            "Not an accepted synthetic retention fixture")
    require((root / "production-before.json").read_bytes() ==
            (root / "production-after.json").read_bytes(),
            "Production fingerprints changed during fixture")
    for name in ("provider-process.json", "probe-process.json",
                 "probe-before-injected-failure.json", "listener-startup.txt",
                 "listener-after.txt", "database-binding.txt", "probe-job.json"):
        require(Path(name) in verified, "Missing verified synthetic evidence")
    require(not (root / "client-process.json").exists(), "Native client was launched")
    require(not list((root / "data").iterdir()) and not list((root / "output").iterdir()),
            "Unexpected native media files")
    require(group_absent(root / "provider-process.json")
            and group_absent(root / "probe-process.json"),
            "Recorded process group still exists; do not signal it")
    listener_clear()
    job = read(root / "probe-job.json")["jobId"]
    require(state["tokens"] == [token] and state["assets"] == 0
            and state["jobs"] == [{"id": job, "status": "queued", "attempt": 0, "progress": 0}],
            "Unexpected retained workload state")
    require(database_state() == state, "Private database changed during inspection")
    require(production_snapshot() == baseline, "Production fingerprint changed")
    # Reject bind mounts or shared/named volumes before retiring a fixture.
    for mount in info.get("Mounts", []):
        require(mount["Type"] == "volume"
                and mount["Destination"] == "/var/lib/postgresql/data"
                and re.fullmatch(r"[a-f0-9]{64}", mount.get("Name", "")),
                "Unexpected retained fixture mount")
        require(run("docker", "ps", "-aq", "--no-trunc",
                    "--filter", "volume=" + mount["Name"]) == cid,
                "Retained fixture volume is not exclusive")
    # Retire only the exact disposable fixture, not the reservation in place.
    run("docker", "rm", "-f", "-v", cid)
    require(not run("docker", "ps", "-aq", "--filter", "label=" + label),
            "Retired fixture still present")
    require(production_snapshot() == baseline, "Production fingerprint changed")
    listener_clear()
    print(json.dumps({
        "syntheticFixtureRetired": True,
        "reservationWasNotReleased": True,
        "productionIdentityUnchanged": True,
        "productionFingerprintsUnchanged": True,
        "additionalInference": False,
        "productionDeploymentAuthorized": False,
    }, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # Never echo subprocess output or secret token values.
        raise SystemExit("Recovery inspection refused: " + (
            str(error) if isinstance(error, RuntimeError) else type(error).__name__
        )) from None
