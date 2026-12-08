#!/usr/bin/env python3
"""Finalize an already-run FP-059 qualification; never rerun inference or tests."""
import argparse
import hashlib
import json
import pathlib
import re
import subprocess
from collections import Counter

SOURCE_COMMIT = "79d8d4ef2578d23c24db6f3a9b05cbe96c85a599"
JOBS = {
    False: "35f666a3-3a5f-4c32-8422-f2b0f0034997",
    True: "676856d0-05dd-4ce4-a6a7-53b2763e01b4",
}
ANSI = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]")
TABLES = (
    "framepilot_migrations",
    "jobs",
    "revisions",
    "workflow_runs",
    "modular_generation_records",
)
EXPECTED_FILES = {
    "database-contents.txt", "database.dump", "exit-status.txt",
    "integration.log", "production-after.txt", "production-before.txt",
    "source-commit.txt",
}


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verified_reports(text):
    text = ANSI.sub("", text)
    reports = {}
    for line in text.splitlines():
        if not line.strip().startswith("{"):
            continue
        row = json.loads(line.strip())
        if row.get("status") != "verified":
            continue
        enabled = row["activeTimeoutRecovery"]
        require(type(enabled) is bool and enabled not in reports, "Duplicate or invalid mode.")
        expected = {
            "status": "verified",
            "hostedFixtureRequests": 196 if enabled else 195,
            "externalRequests": 0,
            "storyboardScenes": 64,
            "plannedDurationSec": 900,
            "acceptedRecords": 193,
            "independentEpisodeRetry": True,
            "studioSubmissionAndReadback": True,
            "productionDispatch": True,
            "originalCapPreserved": True,
            "activeTimeoutRecovery": enabled,
        }
        require(row == expected, "Unexpected integration result.")
        reports[enabled] = row
    require(set(reports) == {False, True}, "Missing integration mode.")
    require(re.search(r"Test Files\s+1 passed \(1\)", text), "Test-file success not found.")
    require(re.search(r"Tests\s+8 passed \(8\)", text), "Eight passing tests not found.")
    return reports


def copy_unescape(value):
    if value == r"\N":
        return None
    translations = {"b": "\b", "f": "\f", "n": "\n", "r": "\r", "t": "\t", "v": "\v", "\\": "\\"}
    def decode(match):
        token = match.group(1)
        if token.startswith("x") and len(token) > 1:
            return chr(int(token[1:], 16))
        if token[0] in "01234567":
            return chr(int(token, 8))
        return translations.get(token, token)
    return re.sub(r"\\(x[0-9a-fA-F]{1,2}|[0-7]{1,3}|.)", decode, value)


def read_archive(path):
    # pg_restore writes COPY text only: no SQL execution, network or live DB.
    command = [
        "docker", "run", "--rm", "-i", "--network", "none", "--pull", "never",
        "postgres:16", "pg_restore", "--file=-", "--data-only", "--no-owner", "--no-privileges",
    ]
    command.extend("--table=" + table for table in TABLES)
    with path.open("rb") as stream:
        result = subprocess.run(command, stdin=stream, stdout=subprocess.PIPE,
                                stderr=subprocess.PIPE, check=False, timeout=120)
    require(result.returncode == 0, "Archive extraction failed: " + result.stderr.decode("utf-8", errors="replace")[:2000])
    data = {}
    active = None
    columns = []
    for line in result.stdout.decode("utf-8").splitlines():
        if active is not None:
            if line == r"\.":
                active = None
                continue
            values = line.split("\t")
            require(len(values) == len(columns), "Invalid COPY row.")
            data[active].append(dict(zip(columns, map(copy_unescape, values))))
            continue
        match = re.fullmatch(r"COPY public\.([a-z_]+) \(([^)]+)\) FROM stdin;", line)
        if match:
            active = match.group(1)
            require(active in TABLES and active not in data, "Unexpected COPY table.")
            columns = match.group(2).split(", ")
            data[active] = []
    require(active is None and set(data) == set(TABLES), "Incomplete archive extraction.")
    return data


def verify_database(data):
    require(sorted(int(row["version"]) for row in data["framepilot_migrations"]) == list(range(1, 20)), "Migration boundary differs.")
    require(len(data["jobs"]) == 2, "Unexpected jobs in fresh test database.")
    require(len(data["modular_generation_records"]) == 386, "Unexpected accepted record count.")
    results = []
    for enabled, job_id in JOBS.items():
        job = next(row for row in data["jobs"] if row["id"] == job_id)
        require(job["status"] == "completed" and job["attempt"] == "1" and job["max_attempts"] == "1", "Job is not completed in its original attempt.")
        require(job["kind"] == "generate-storyboard" and job["lease_token"] is None, "Unexpected job or lease.")
        revision = next(row for row in data["revisions"] if row["id"] == job["revision_id"])
        workflow = next(row for row in data["workflow_runs"] if row["revision_id"] == job["revision_id"])
        require(revision["status"] == "draft" and workflow["generation_job_id"] == job_id, "Draft binding changed.")
        require(workflow["manifest_id"] is None and workflow["export_id"] is None, "Unexpected media or export publication.")
        board = json.loads(revision["storyboard"])
        require(len(board["scenes"]) == 64, "Storyboard scene count differs.")
        require(round(sum(scene["estimatedDurationSec"] for scene in board["scenes"]) * 10) == 9000, "Planned duration differs.")
        generation = json.loads(workflow["generation_result"])
        require(generation["editorialApproval"] is False and generation["measuredAudioCertified"] is False, "Unexpected approval.")
        usage = generation["hostedUsage"]
        require(usage["requests"] == (196 if enabled else 195) and usage["unknownRequests"] == int(enabled), "Usage counters differ.")
        require(usage["budgetNanoUsd"] == 750000000 and 0 < usage["reservedNanoUsd"] <= usage["budgetNanoUsd"] and usage["blocked"] is False, "Original cap or usage invalid.")
        if enabled:
            recovered = generation["activeTimeoutRecovery"]
            require(recovered["policy"] == "active-job-recorded-timeouts-v1" and recovered["billingReconciled"] is False and 0 < recovered["unknownReservedNanoUsd"] <= usage["reservedNanoUsd"], "Unknown reservation missing.")
        else:
            require("activeTimeoutRecovery" not in generation, "Default mode unexpectedly recovered.")
        rows = [row for row in data["modular_generation_records"] if row["job_id"] == job_id]
        require(len(rows) == 193, "Missing stage records.")
        require(all(row["project_id"] == job["project_id"] and row["revision_id"] == job["revision_id"] for row in rows), "Stage identity differs.")
        keys = Counter((int(row["episode_index"]), int(row["stage"])) for row in rows)
        expected = Counter([(-1, 0)] + [(index, stage) for index in range(8) for stage in range(1, 25)])
        require(keys == expected, "Incomplete stage sequence.")
        results.append({"jobId": job_id, "activeTimeoutRecovery": enabled, "records": 193, "scenes": 64, "requests": usage["requests"], "reservedNanoUsd": usage["reservedNanoUsd"], "unknownRequests": usage["unknownRequests"], "unknownReservedNanoUsd": generation.get("activeTimeoutRecovery", {}).get("unknownReservedNanoUsd", 0)})
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--evidence", required=True, type=pathlib.Path)
    parser.add_argument("--output", required=True, type=pathlib.Path)
    args = parser.parse_args()
    evidence = args.evidence.resolve(strict=True)
    output = args.output.resolve(strict=True)
    require(evidence != output and evidence not in output.parents, "Output must be outside original evidence.")
    require(evidence.is_dir() and output.is_dir() and not any(output.iterdir()), "Expected separate empty output directory.")
    hashes = {}
    for line in (evidence / "SHA256SUMS").read_text().splitlines():
        sha, name = line.split("  ", 1)
        require(name in EXPECTED_FILES and name not in hashes and re.fullmatch(r"[a-f0-9]{64}", sha), "Unexpected checksum member.")
        path = evidence / name
        require(path.is_file() and not path.is_symlink() and digest(path) == sha, "Evidence fingerprint mismatch: " + name)
        hashes[name] = sha
    require(set(hashes) == EXPECTED_FILES, "Missing evidence member.")
    require((evidence / "source-commit.txt").read_text().strip() == SOURCE_COMMIT, "Unexpected qualified source.")
    require((evidence / "exit-status.txt").read_text().strip() == "1", "Expected original finalizer failure.")
    require(hashes["production-before.txt"] == hashes["production-after.txt"], "Production identities changed.")
    reports = verified_reports((evidence / "integration.log").read_text())
    database = verify_database(read_archive(evidence / "database.dump"))
    report = {
        "status": "verified-active-timeout-recovery",
        "qualifiedSourceCommit": SOURCE_COMMIT,
        "originalExitStatus": 1,
        "originalFailure": "ANSI-prefixed JSON ignored by original evidence parser",
        "originalEvidenceManifestSha256": digest(evidence / "SHA256SUMS"),
        "originalEvidencePreserved": True,
        "verifiedEvidenceFiles": len(hashes),
        "migrationVersion": 19,
        "integrationTestsPassed": 8,
        "modes": [reports[False], reports[True]],
        "databaseVerification": database,
        "newHostedRequests": 0,
        "productionDeployment": False,
        "postCrashRecoveryImplemented": False,
    }
    with (output / "integration-report.json").open("x") as stream:
        json.dump(report, stream, indent=2)
        stream.write("\n")
    for name, sha in hashes.items():
        require(digest(evidence / name) == sha, "Original evidence changed.")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
