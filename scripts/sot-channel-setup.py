#!/usr/bin/env python3
"""Create Systems of Tomorrow through the existing local creator API.
No inference, direct database writes, deployment or provider changes.
"""
import argparse
import hashlib
import json
import re
from pathlib import Path
import subprocess
import sys
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
CHANNEL_ID = "systems-of-tomorrow"
THEME_ID = "systems-of-tomorrow-architecture"
CAP = 4_000_000_000
JOBS = (
    "a5cb5ff0-a671-42da-9aa7-1540823e311e",
    "0c565192-54b1-4e08-83aa-742f7bdec82b",
    "ebbebd40-576d-4ae1-92bb-70b4dd381acf",
    "499656b9-bb22-4c4e-9059-837f3829f780",
)
MEDIA = "framepilot-review-dwsj0per-media"
DB = "framepilot-db-1"
FIRST_FILM_PROJECT = "d8c15eef-438c-46bd-a708-062cdb628799"
FIRST_FILM_INITIAL_JOB = "f8d321d6-9b83-418f-82d5-7b39bbc432e1"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError("Unexpected local API redirect")


def api(origin, route, body=None, missing=False):
    request = urllib.request.Request(
        origin + "/api/v1/" + route,
        data=None if body is None else json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "Origin": origin},
        method="GET" if body is None else "POST",
    )
    try:
        with urllib.request.build_opener(
            urllib.request.ProxyHandler({}), NoRedirect()
        ).open(request, timeout=30) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        if missing and error.code == 404:
            return None
        raise RuntimeError(f"Local API {route}: HTTP {error.code}") from error


def setup(origin):
    template = json.loads(
        (ROOT / "examples/channel-systems-of-tomorrow.json").read_text()
    )
    theme = {**template["theme"], "id": THEME_ID, "name": "Systems of Tomorrow — Architecture"}
    preset = {"schemaVersion": 1, "nativeWorkflow": 1, "revision": 1, "theme": theme}
    stored = api(origin, f"creator-native-themes/{THEME_ID}/versions/1", missing=True)
    if stored is None:
        stored = api(origin, "creator-native-themes", {"preset": preset})
    if stored["preset"] != preset:
        raise RuntimeError("Existing native theme differs; do not overwrite it")
    reference = {"presetId": THEME_ID, "presetVersion": 1, "sha256": stored["sha256"]}
    channel = {
        "schemaVersion": 1, "id": CHANNEL_ID, "name": "Systems of Tomorrow",
        "themes": [reference], "defaultPresetId": THEME_ID,
    }
    saved = api(origin, f"creator-channels/{CHANNEL_ID}", missing=True)
    if saved is None:
        saved = api(origin, "creator-channels", {"channel": channel})
    existing = saved["channel"]
    if (existing["name"] != channel["name"] or reference not in existing["themes"]
            or existing["defaultPresetId"] != THEME_ID):
        raise RuntimeError("Existing channel configuration differs; no automatic overwrite")
    print(json.dumps({"origin": origin, "channel": saved, "theme": stored}, indent=2))
    return saved


def remaining_budget(recovery=False):
    if subprocess.check_output(["docker", "context", "show"], text=True).strip() != "desktop-linux":
        raise RuntimeError("Unexpected Docker context")
    # The retained journals live on the media volume, not in an old application image.
    # Use the already deployed PostgreSQL image only as a read-only cat utility.
    image = subprocess.check_output(["docker", "inspect", "--format", "{{.Image}}", DB], text=True).strip()
    # Discover every hosted submission for the real first-film project, not
    # only the four historical private jobs. Refuse to authorize while active.
    sql = (
        "SELECT id, status, coalesce(input->>'technicalRecoverySourceJobId','') FROM jobs WHERE project_id = '" + FIRST_FILM_PROJECT
        + "' AND kind = 'generate-storyboard' "
        "AND input->'generationSelection'->>'provider' = 'vercel-ai-gateway' "
        "ORDER BY created_at, id"
    )
    live_rows = subprocess.check_output([
        "docker", "exec", DB, "psql", "-X", "-U", "framepilot", "-d", "framepilot",
        "-v", "ON_ERROR_STOP=1", "-At", "-F", "|", "-c", sql,
    ], text=True, cwd=ROOT).splitlines()
    live_jobs = {}
    for row in live_rows:
        job, status, predecessor = row.split("|")
        if status not in {"completed", "failed", "cancelled"}:
            raise RuntimeError("First-film hosted job still active; no fresh authorization")
        if job in live_jobs or job in JOBS:
            raise RuntimeError("Duplicate first-film job identity")
        live_jobs[job] = predecessor
    if FIRST_FILM_INITIAL_JOB not in live_jobs:
        raise RuntimeError("Known production job missing from first-film accounting")

    total_reserved = total_estimated = 0
    journal_digests = {}
    for job in (*JOBS, *live_jobs):
        if job in live_jobs:
            raw = (ROOT / "data" / "hosted-generation" / f"{job}.jsonl").read_text()
        else:
            raw = subprocess.check_output([
                "docker", "run", "--rm", "--pull=never", "--network", "none",
                "--read-only", "--mount", f"type=volume,source={MEDIA},target=/evidence,readonly",
                "--entrypoint", "cat", image, f"/evidence/hosted-generation/{job}.jsonl",
            ], text=True, cwd=ROOT)
        if not raw.endswith("\n"):
            raise RuntimeError("Incomplete hosted journal line")
        events = [json.loads(line) for line in raw.splitlines()]
        header = events[0]
        if (header["event"] != "authorized" or header["jobId"] != job
                or header["selection"]["model"] != "openai/gpt-5"
                or header["selection"]["rates"]["inputNanoUsd"] != 1250
                or header["selection"]["rates"]["outputNanoUsd"] != 10000):
            raise RuntimeError("Hosted grant identity changed")
        predecessor = live_jobs.get(job)
        if predecessor:
            if len(events) < 2:
                raise RuntimeError("Missing recovery predecessor receipt")
            receipt = events[1]
            if (receipt.get("event") != "technical-recovery-source"
                    or receipt.get("version") != 1
                    or receipt.get("jobId") != predecessor
                    or receipt.get("journalSha256") != journal_digests.get(predecessor)):
                raise RuntimeError("Recovery predecessor journal mismatch")
        journal_digests[job] = hashlib.sha256(raw.encode("utf-8")).hexdigest()
        reservations = {}
        settlements = {}
        for event in events:
            kind = event["event"]
            if kind == "unknown":
                raise RuntimeError("Unsettled request; no additional paid authorization")
            if kind == "reserved":
                request = event["request"]
                if request in reservations or request != len(reservations) + 1:
                    raise RuntimeError("Duplicate or unordered reservation")
                expected = event["inputTokenAllowance"] * 1250 + event["outputTokenAllowance"] * 10000
                if expected != event["reservedNanoUsd"]:
                    raise RuntimeError("Reservation accounting mismatch")
                reservations[request] = event
            elif kind == "settled":
                request = event["request"]
                if request in settlements or request not in reservations:
                    raise RuntimeError("Settlement ordering mismatch")
                reserved = reservations[request]
                expected = event["promptTokens"] * 1250 + event["outputTokens"] * 10000
                if (expected != event["estimatedNanoUsd"]
                        or event["promptTokens"] > reserved["inputTokenAllowance"]
                        or event["outputTokens"] > reserved["outputTokenAllowance"]):
                    raise RuntimeError("Settlement accounting mismatch")
                settlements[request] = event
        if (not reservations and not predecessor) or reservations.keys() != settlements.keys():
            raise RuntimeError("Incomplete hosted journal")
        reserved = sum(e["reservedNanoUsd"] for e in reservations.values())
        estimated = sum(e["estimatedNanoUsd"] for e in settlements.values())
        if reserved > header["selection"]["budgetNanoUsd"]:
            raise RuntimeError("Prior grant exceeded")
        total_reserved += reserved
        total_estimated += estimated
        print(f"{job}: reserved USD {reserved/1e9:.8f}, estimated USD {estimated/1e9:.8f}", file=sys.stderr)
    remaining = CAP - total_reserved
    print(f"Prior film reservations: USD {total_reserved/1e9:.8f}; estimated usage: USD {total_estimated/1e9:.8f}", file=sys.stderr)
    cents = remaining // 10_000_000
    if recovery:
        # This mode is only an accounting limit for the retained draft, not
        # a new grant or a promise to finish within the remaining amount.
        # The Worker independently reconciles the complete accepted-stage lineage.
        revision = header["revisionId"]
        if not isinstance(revision, str) or not re.fullmatch(
                r"[a-f0-9-]{36}", revision):
            raise RuntimeError("Unexpected retained revision identity")
        snapshot = json.loads(subprocess.check_output([
            "docker", "exec", DB, "psql", "-X", "-U", "framepilot", "-d", "framepilot",
            "-v", "ON_ERROR_STOP=1", "-At", "-c",
            "SELECT jsonb_build_object('job',w.generation_job_id,'record',w.generation_result,"
            "'generationVersion',w.generation_version,'editVersion',r.edit_version,"
            "'status',j.status,'revisionStatus',r.status,'hasStoryboard',r.storyboard IS NOT NULL) "
            "FROM workflow_runs w JOIN revisions r ON r.id=w.revision_id "
            "JOIN jobs j ON j.id=w.generation_job_id "
            "WHERE w.project_id='" + FIRST_FILM_PROJECT + "' AND w.revision_id='" + revision + "'"
        ], text=True, cwd=ROOT))
        checkpoints = [e["checkpoint"] for e in events if e["event"] == "documentary-checkpoint"]
        checkpoint = checkpoints[-1] if checkpoints else {}
        record = snapshot.get("record") or {}
        completed = len(checkpoint.get("sections", []))
        planned = len(checkpoint.get("outline", {}).get("sections", []))
        if (snapshot["job"] != job or snapshot["status"] != "failed"
                or snapshot["revisionStatus"] != "draft" or snapshot["hasStoryboard"]
                or snapshot["generationVersion"] != snapshot["editVersion"]
                or record.get("editVersion") != snapshot["editVersion"]
                or record.get("kind") != "documentary-checkpoint"
                or record.get("data") != checkpoint or not checkpoint.get("hybridAuthoring")
                or not 0 < completed < planned):
            raise RuntimeError("Recovery requires a matching incomplete hosted checkpoint")
        if cents <= 0:
            raise RuntimeError("No unreserved budget remains under the original ceiling")
        print(f"Recovery accounting: {completed}/{planned} complete chapters; remaining ceiling only",
              file=sys.stderr)
    elif cents * 10_000_000 < 9 * (32768 * 1250 + 8192 * 10000):
        raise RuntimeError("Remaining original USD 4 reservation cannot fund baseline authoring")
    print(f"Remaining film reservation: USD {cents/100:.2f}", file=sys.stderr)
    return f"{cents/100:.2f}"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--origin", choices=("http://127.0.0.1:3000", "http://127.0.0.1:3100"))
    mode.add_argument("--remaining-budget", action="store_true")
    mode.add_argument("--remaining-recovery-budget", action="store_true")
    args = parser.parse_args()
    if args.remaining_budget or args.remaining_recovery_budget:
        print(remaining_budget(recovery=args.remaining_recovery_budget))
    else:
        setup(args.origin)
