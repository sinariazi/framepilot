#!/usr/bin/env python3
"""One explicitly authorized hosted documentary; retain usage and never resubmit."""
import fcntl
import importlib.util
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("real", ROOT / "scripts/fp059-real-local-documentary.py")
real = importlib.util.module_from_spec(spec)
spec.loader.exec_module(real)
live, old, r, b = real.live, real.old, real.r, real.b
run, require, save, cutover = real.run, real.require, real.save, real.cutover
CAP = ROOT / "tmp/fp059-hosted-capability-k7vbzuef"
CAP_HASH = "0ff8478b00f126a60e361cb00829ebab640b4c3233649c4eb41ad3b1083ed9a0"
CAP_COMMIT = "04e85330a85962070d64ddb6ab5ba331344d6191"
LOCAL_HASH = "bc73c0d2f21c78d9a1bbdadcecc4ae5dfd7ddd9c07f6c1befaa7396e40e0d198"
OUT = ROOT / "tmp/fp059-hosted-documentary-20261207"
MODEL = "alibaba/qwen4-35b-a3b"
PROFILE = real.PROFILE
BUDGET = 750000000
TITLE = "FP-059 hosted qualification — What happens when you open a website"


def read(name):
    return r.read(OUT / name)


def atomic(name, value):
    path = OUT / name
    temp = OUT / (name + ".next")
    require(not path.is_symlink() and not temp.is_symlink(), "Unsafe evidence file")
    temp.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n")
    temp.replace(path)


def intent(name, value):
    with (OUT / name).open("x") as stream:
        json.dump(value, stream)
        stream.write("\n")
        stream.flush()
        os.fsync(stream.fileno())


def preflight(*, qualified_source=None):
    head, state, before, result = real.preflight(qualified_source=qualified_source)
    require(b.verify_manifest(CAP, CAP_HASH) == {"binding.json", "outcome.json", "worker.json"},
            "Hosted capability evidence differs")
    cap = r.read(CAP / "outcome.json")
    require(cap["commit"] == CAP_COMMIT and cap["passed"] is True
            and cap["hostedCapabilityEnabled"] is True and cap["calibratedPacingEnabled"] is True
            and cap["paidJobSubmitted"] is False and not cap["cleanupErrors"],
            "Hosted capability not accepted")
    worker = r.read(CAP / "worker.json")
    require(worker["image"] == live.IMAGES["worker"] and worker["credentialPresent"] is True,
            "Hosted Worker evidence differs")
    require(len(b.verify_manifest(real.OUT, LOCAL_HASH)) == 12, "Failed local evidence differs")
    local = r.read(real.OUT / "outcome.json")
    require(local["status"] == "failed" and local["passed"] is False, "Local draft differs")
    require(real.http_json(3000, "/api/v1/jobs/" + real.identity(local["jobId"])) ==
            r.read(real.OUT / "terminal-job.json"), "Failed local job changed")
    require(real.http_json(3000, "/api/v1/revisions/" + real.identity(local["revisionId"])) ==
            r.read(real.OUT / "terminal-state.json"), "Failed local draft changed")
    require(not any((ROOT / n).exists() or (ROOT / n).is_symlink() for n in (
        "compose.override.yaml", "compose.override.yml",
        "docker-compose.override.yaml", "docker-compose.override.yml")), "Unexpected Compose override")
    db = old.service_id("db")
    require(db == state["db"]["id"], "DB identity changed")
    obj = old.verify_service(db, "db", state["db"]["image"])
    require(obj["State"]["Running"] and obj["State"]["Health"]["Status"] == "healthy"
            and obj["State"]["StartedAt"] == state["db"]["started"]
            and old.old_cutover.mounts(obj) == state["db"]["mounts"]
            and obj["HostConfig"]["PortBindings"] ==
                {"5432/tcp": [{"HostIp": "127.0.0.1", "HostPort": "5433"}]}, "DB boundary differs")
    networks = set(obj["NetworkSettings"]["Networks"])
    require(len(networks) == 1, "Unexpected network")
    ids = {db}
    for service, image in live.IMAGES.items():
        cid = old.service_id(service)
        obj = old.verify_service(cid, service, image)
        old.safe_runtime(obj, service)
        env = old.environment(obj)
        require(obj["State"]["Running"] and set(obj["NetworkSettings"]["Networks"]) == networks
                and old.old_cutover.mounts(obj) == before[service]["mounts"]
                and env.get("FRAMEPILOT_ALLOW_REMOTE_OLLAMA", "0") == "0",
                "Application boundary differs")
        if service == "worker":
            require(cid == worker["id"] and env.get("FRAMEPILOT_ENABLE_HOSTED_GENERATION") == "1"
                    and env.get("FRAMEPILOT_ENABLE_CALIBRATED_PACING") == "1"
                    and bool(env.get("AI_GATEWAY_API_KEY")), "Hosted Worker differs")
        else:
            require(cid == state["applications"]["studio"]["id"]
                    and obj["State"]["StartedAt"] == state["applications"]["studio"]["started"]
                    and live.deployment.disabled(env), "Studio changed")
        ids.add(cid)
    net = json.loads(run("docker", "network", "inspect", next(iter(networks))))[0]
    require(set(net["Containers"]) == ids and net["Labels"].get("com.docker.compose.project") == "framepilot",
            "Production network changed")
    live.verify_images(result)
    return head, state, db


def snapshot(db, state):
    oids = json.loads(cutover.db_sql(db, "postgres", "SELECT json_object_agg(datname,oid::int) "
         "FROM pg_database WHERE datname IN ('framepilot','fp061_previous','fp061_shadow','fp061_migrated')"))
    value = {"oids": oids, "active": cutover.data(db, "framepilot"),
             "retained": cutover.data(db, "fp061_previous"), "media": r.media_inventory(ROOT / "data"),
             "configuration": r.digest(ROOT / ".env"), "models": {p: r.digest(ROOT / p) for p in r.MODELS}}
    require(all(value[k] == state[k] for k in ("oids", "retained", "configuration", "models"))
            and value["active"]["ledger"] == state["active"]["ledger"], "Historical boundary changed")
    return value


def usage(job_id, revision, selection):
    path = ROOT / "data" / "hosted-generation" / (real.identity(job_id) + ".jsonl")
    summary = {"journalPresent": False, "providerBillingVerified": False,
               "budgetNanoUsd": BUDGET, "estimatedReportedUsageNanoUsd": None,
               "reservedNanoUsd": None}
    if not path.exists():
        return summary
    require(path.is_file() and not path.is_symlink() and path.resolve() == path
            and path.stat().st_size <= 64 * 1024 * 1024, "Unsafe usage journal")
    lines = [json.loads(line) for line in path.read_text().splitlines()]
    require(lines and lines[0]["event"] == "authorized" and lines[0]["jobId"] == job_id
            and lines[0]["revisionId"] == revision and lines[0]["selection"] == selection
            and lines[0]["pacingProfileId"] == PROFILE, "Journal authorization differs")
    reservations, settled, unknown = {}, {}, set()
    for item in lines:
        kind = item["event"]
        if kind == "reserved":
            n = item["request"]
            amount = item["inputTokenAllowance"] * 60 + item["outputTokenAllowance"] * 480
            require(n == len(reservations) + 1 and amount == item["reservedNanoUsd"]
                    and amount > 0, "Invalid reservation")
            reservations[n] = amount
            require(sum(reservations.values()) <= BUDGET, "Reservation exceeds budget")
        elif kind in ("settled", "unknown"):
            n = item["request"]
            require(n in reservations and n not in settled and n not in unknown, "Invalid disposition")
            if kind == "unknown":
                unknown.add(n)
            else:
                amount = item["promptTokens"] * 60 + item["outputTokens"] * 480
                require(amount == item["estimatedNanoUsd"], "Usage arithmetic differs")
                settled[n] = amount
    unresolved = set(reservations) - set(settled) - unknown
    summary.update(journalPresent=True, reservedRequests=len(reservations), settledRequests=len(settled),
                   unknownRequests=len(unknown), unresolvedReservations=len(unresolved),
                   reservedNanoUsd=sum(reservations.values()),
                   estimatedReportedUsageNanoUsd=sum(settled.values()),
                   journalSha256=r.digest(path), generationReady=lines[-1]["event"] == "generation-ready")
    # Keep full journal locally in the application's private data directory.
    # Only bounded rejection diagnostics and arithmetic are duplicated in evidence.
    atomic("rejections.json", [x["rejection"] for x in lines if x["event"] == "attempt-rejected"])
    return summary


def main():
    require(sys.argv[1:] in (["--authorize-one-hosted-documentary-usd-0.75"], ["--monitor-existing"]),
            "Explicit one-job spend/data-processing authorization or read-only monitor required")
    submit = sys.argv[1].startswith("--authorize")
    require(not submit, "Historical Qwen4 submission is retired; use --monitor-existing for readback.")
    head, state, db = preflight()
    if submit:
        require(not OUT.exists() and not OUT.is_symlink(), "Submission already attempted; monitor only")
        today = datetime.now(timezone.utc).date().isoformat()
        require(today in ("2026-12-06", "2026-12-07"), "Pricing verification date expired; recheck first")
        selection = {"provider": "vercel-ai-gateway", "model": MODEL, "upstream": "alibaba",
                     "authorized": True, "budgetNanoUsd": BUDGET,
                     "rates": {"inputNanoUsd": 60, "outputNanoUsd": 480, "verifiedDate": today}}
        r.idle(db, "framepilot")
        live.post.binding.build.resources(18)
        live.post.binding.build.fixture_clear()
        require(not (ROOT / "data/.native-illustration.lock").exists()
                and not (ROOT / "data/.native-illustration.lock").is_symlink(), "Native writer lock present")
        baseline = snapshot(db, state)
        require(b.digest_json(baseline) == r.read(CAP / "binding.json")["dataFingerprint"],
                "Data changed since hosted activation")
        ids = r.inventory_ids(db, "framepilot")
        history = r.historical(live.deployment.ORIGIN, ids, ROOT / "data")
        require(snapshot(db, state) == baseline, "Data changed before submission")
        OUT.mkdir(mode=0o700)
        print("Evidence directory:", OUT, flush=True)
        save(OUT / "binding.json", {"commit": head, "capabilityManifest": CAP_HASH, "selection": selection,
             "profileId": PROFILE, "historicalIds": ids, "historicalHash": b.digest_json(history),
             "media": baseline["media"], "candidateImages": live.IMAGES})
        save(OUT / "brief.json", real.BRIEF)
        intent("submission-intent.json", {"title": TITLE, "selection": selection, "startIntent": True})
        project = real.http_json(3000, "/api/v1/projects", {"title": TITLE,
            "brief": real.BRIEF, "theme": r.read(ROOT / "examples/theme.json")}, 201)
        pid, rid = real.identity(project["projectId"]), real.identity(project["revisionId"])
        save(OUT / "project.json", project)
        print("Project:", "http://127.0.0.1:3000/projects/" + pid, flush=True)
        draft = real.http_json(3000, "/api/v1/revisions/" + rid)
        require(draft["revision"]["status"] == "draft" and draft["generation"] is None,
                "Fresh draft required")
        # No retry of an ambiguous POST. The queue enforces one hosted attempt.
        intent("job-intent.json", {"projectId": pid, "revisionId": rid, "selection": selection})
        job = real.http_json(3000, "/api/v1/revisions/" + rid + "/jobs",
            {"kind": "generate-storyboard", "generationSelection": selection, "pacingProfileId": PROFILE}, 202)
        require(job["revisionId"] == rid and job["kind"] == "generate-storyboard", "Job response differs")
        real.identity(job["jobId"])
        save(OUT / "job.json", job)
    else:
        require(OUT.is_dir() and not OUT.is_symlink() and (OUT / "project.json").is_file(),
                "No recorded project; inspect intent rather than resubmit")
    binding = read("binding.json")
    selection = binding["selection"]
    require(binding["capabilityManifest"] == CAP_HASH and binding["profileId"] == PROFILE
            and binding["candidateImages"] == live.IMAGES and selection["model"] == MODEL
            and selection["provider"] == "vercel-ai-gateway" and selection["upstream"] == "alibaba"
            and selection["authorized"] is True and selection["budgetNanoUsd"] == BUDGET
            and selection["rates"]["inputNanoUsd"] == 60 and selection["rates"]["outputNanoUsd"] == 480,
            "Run binding differs")
    project = read("project.json")
    pid, rid = real.identity(project["projectId"]), real.identity(project["revisionId"])
    if (OUT / "job.json").exists():
        job_id = real.identity(read("job.json")["jobId"])
    else:
        require((OUT / "job-intent.json").is_file(), "No recorded job intent")
        current = real.http_json(3000, "/api/v1/revisions/" + rid)
        require(current["generation"] is not None, "No durable job found; do not resubmit")
        job_id = real.identity(current["generation"]["id"])
        save(OUT / "job.json", {"jobId": job_id, "revisionId": rid, "kind": "generate-storyboard"})
    print("Evidence directory:", OUT, flush=True)
    print("Project:", "http://127.0.0.1:3000/projects/" + pid, flush=True)
    print("Job:", job_id, flush=True)
    if (OUT / "outcome.json").exists():
        require(b.verify_manifest(OUT, None), "Existing manifest invalid")
        print(json.dumps(read("outcome.json"), indent=2), flush=True)
        require(read("outcome.json")["passed"], "Existing qualification failed; do not resubmit")
        return
    deadline, last = time.monotonic() + 7200, None
    while True:
        job = real.http_json(3000, "/api/v1/jobs/" + job_id)
        require(job["id"] == job_id and job["projectId"] == pid and job["revisionId"] == rid
                and job["kind"] == "generate-storyboard" and job["maxAttempts"] == 1,
                "Hosted job identity or attempt limit differs")
        current = real.http_json(3000, "/api/v1/revisions/" + rid)
        require(current["generation"]["id"] == job_id and current["generationSelection"] == selection
                and current["pacingProfileId"] == PROFILE, "Durable selection differs")
        value = real.checkpoint(db, rid, pid, job_id)
        count = len(value["data"]["sections"]) if isinstance(value, dict) and value.get("kind") == "documentary-checkpoint" else None
        status = (job["status"], job["attempt"], job["progress"], count)
        if status != last:
            print("Generation:", json.dumps({"status": status[0], "attempt": status[1],
                  "progress": status[2], "completedSections": status[3]}), flush=True)
            atomic("latest-job.json", job)
            if value is not None:
                atomic("latest-generation.json", value)
            last = status
        if job["status"] in ("completed", "failed", "cancelled"):
            break
        require(time.monotonic() < deadline, "Monitor timeout; use monitor-only command, no new job")
        time.sleep(20)
    atomic("terminal-state.json", current)
    atomic("terminal-job.json", job)
    atomic("terminal-generation.json", value)
    report = {"task": "FP-059", "slice": "real-hosted-documentary", "commit": binding["commit"],
              "projectId": pid, "revisionId": rid, "jobId": job_id, "status": job["status"],
              "attempt": job["attempt"], "model": MODEL, "profileId": PROFILE,
              "budgetNanoUsd": BUDGET, "providerBillingVerified": False,
              "editorialApproval": False, "measuredAudioCertified": False,
              "fullAudiovisualQualification": False}
    failure = None
    try:
        # Usage remains reviewable even if creative validation fails.
        summary = usage(job_id, rid, selection)
        atomic("usage-summary.json", summary)
        report["usage"] = summary
        _, _, final_db = preflight()
        require(final_db == db, "Database identity changed")
        r.idle(db, "framepilot")
        after = snapshot(db, state)
        ids = binding["historicalIds"]
        now = r.inventory_ids(db, "framepilot")
        require(set(now["projects"]) == set(ids["projects"]) | {pid}
                and set(now["revisions"]) == set(ids["revisions"]) | {rid}
                and now["exports"] == ids["exports"], "Unexpected project/revision/export change")
        require(b.digest_json(r.historical(live.deployment.ORIGIN, ids, ROOT / "data"))
                == binding["historicalHash"], "Historical API changed")
        media = dict(after["media"])
        journal = "hosted-generation/" + job_id + ".jsonl"
        media.pop(journal, None)
        if "hosted-generation" not in binding["media"]:
            media.pop("hosted-generation", None)
        require(media == binding["media"], "Unexpected media change")
        report["historicalDataVerified"] = True
        require(job["status"] == "completed" and job["attempt"] == 1 and job["progress"] == 100
                and current["revision"]["status"] == "draft", "Hosted generation did not complete")
        require(summary["journalPresent"] and summary["generationReady"] and summary["reservedRequests"] > 0
                and not summary["unknownRequests"] and not summary["unresolvedReservations"],
                "Hosted usage incomplete")
        board = current["revision"]["storyboard"]
        documentary = value["documentary"]
        scenes, sections = board["scenes"], documentary["sections"]
        require(value["storyboard"] == board and len(scenes) == 64 and len(sections) == 8
                and round(sum(s["estimatedDurationSec"] for s in scenes), 1) == 900
                and documentary["pacingProfile"]["id"] == PROFILE
                and documentary["hostedIdentity"]["provider"] == "vercel-ai-gateway"
                and documentary["hostedIdentity"]["upstream"] == "alibaba"
                and documentary["hostedIdentity"]["modelRevision"] == "unpinned-upstream"
                and value["generationSelection"] == selection, "Final documentary provenance differs")
        require(len(value["script"]["segments"]) == len(scenes)
                and all(scene["id"] == segment["id"] and scene["narration"] == segment["narration"]
                        for scene, segment in zip(scenes, value["script"]["segments"])), "Script and board differ")
        hosted = value["hostedUsage"]
        require(hosted["requests"] == summary["reservedRequests"]
                and hosted["reservedNanoUsd"] == summary["reservedNanoUsd"]
                and hosted["estimatedReportedUsageNanoUsd"] == summary["estimatedReportedUsageNanoUsd"]
                and hosted["budgetNanoUsd"] == BUDGET and not hosted["blocked"]
                and hosted["unknownRequests"] == 0 and hosted["model"] == MODEL
                and hosted["rates"] == selection["rates"], "Published usage differs")
        types = {}
        for scene in scenes:
            types[scene["type"]] = types.get(scene["type"], 0) + 1
        report.update(scenes=len(scenes), sections=len(sections), plannedDurationSec=900,
                      words=sum(s["words"] for s in sections), visualTypes=types)
        atomic("storyboard.json", board)
        atomic("script.json", value["script"])
    except BaseException as error:
        # Do not echo arbitrary command stderr or possible credentials.
        failure = type(error).__name__
        if isinstance(error, RuntimeError) and str(error) == "Hosted generation did not complete":
            failure = str(error)
    report.update(passed=failure is None, failure=failure)
    atomic("outcome.json", report)
    with (OUT / "SHA256SUMS").open("x") as manifest:
        for path in sorted(OUT.iterdir()):
            if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                manifest.write(r.digest(path) + "  " + path.name + "\n")
    print(json.dumps(report, indent=2), flush=True)
    print("Evidence directory:", OUT, flush=True)
    print("Manifest SHA-256:", r.digest(OUT / "SHA256SUMS"), flush=True)
    require(report["passed"], "Hosted qualification not accepted; review evidence, no automatic retry")


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
