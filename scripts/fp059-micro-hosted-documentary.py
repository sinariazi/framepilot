#!/usr/bin/env python3
"""One explicitly authorized private hosted documentary; resume monitoring, never resubmit."""
import fcntl
import importlib.util
import json
import os
import sys
import time
from datetime import date, datetime, timezone
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("activation", ROOT / "scripts/fp059-micro-activate.py")
activation = importlib.util.module_from_spec(spec)
spec.loader.exec_module(activation)
candidate, release, local = activation.candidate, activation.release, activation.local
run, require, save, r, old = activation.run, activation.require, activation.save, activation.r, activation.old
real = release.hosted.real
CAP = ROOT / "tmp/fp059-micro-activation-wjy2q0xd"
CAP_HASH = "1f211957835884792a271b0f2ecfda5d66c09f8cacff7ccb0af0ef7f20b7dd68"
CAP_COMMIT = "3ce378d5e2bb4278e32513a052d6b4612d00a5f3"
OUT = ROOT / "tmp/fp059-micro-hosted-documentary-20261207"
MODEL = "alibaba/qwen4-35b-a3b"
PROFILE = real.PROFILE
BUDGET = 750_000_000
SELECTION = {
    "provider": "vercel-ai-gateway", "model": MODEL, "upstream": "alibaba",
    "documentaryEngine": "micro-documentary-v1", "recoverSettledAttempts": True,
    "authorized": True, "budgetNanoUsd": BUDGET,
    "rates": {"inputNanoUsd": 60, "outputNanoUsd": 480, "verifiedDate": "2026-12-07"},
}
TITLE = "FP-059 recoverable hosted documentary — What happens when you open a website"
SUBMIT = "--authorize-one-hosted-micro-documentary-usd-0.75"
MONITOR = "--monitor-existing"
IDENTITY = {"provider": "vercel-ai-gateway", "model": MODEL,
            "upstream": "alibaba", "modelRevision": "unpinned-upstream"}


def read(name):
    return json.loads((OUT / name).read_text())


def atomic(name, value):
    path = OUT / name
    temp = OUT / (name + ".next")
    require(not path.is_symlink() and not temp.is_symlink(), "Unsafe evidence file")
    with temp.open("x") as stream:
        json.dump(value, stream, indent=2, ensure_ascii=False)
        stream.write("\n")
        stream.flush()
        os.fsync(stream.fileno())
    temp.replace(path)


def intent(name, value):
    with (OUT / name).open("x") as stream:
        json.dump(value, stream, indent=2)
        stream.write("\n")
        stream.flush()
        os.fsync(stream.fileno())
    fd = os.open(OUT, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def preflight():
    require(date.today() < date(2027, 1, 5), "Private security exception requires review")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not any(os.environ.get(k) for k in ("DOCKER_HOST", "COMPOSE_FILE", "COMPOSE_ENV_FILES",
                    "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES")), "Unexpected environment")
    head = candidate.check_source()
    require(not run("git", "diff", "--name-only", CAP_COMMIT, head, "--",
                    "compose.fp059-micro.yaml", "compose.fp059-pacing.yaml", "compose.fp059-hosted.yaml"),
            "Activated overlay source changed")
    activation.verify_release()
    release.b.verify_manifest(CAP, CAP_HASH)
    outcome = json.loads((CAP / "outcome.json").read_text())
    require(outcome["commit"] == CAP_COMMIT and outcome["passed"] is True
            and outcome["phase"] == "accepted" and not outcome["cleanupErrors"]
            and outcome["productionDeploymentAccepted"] and outcome["productionMicroDocumentaryActivated"]
            and outcome["hostedRecoveryActivated"] and not outcome["productionMigrationPerformed"]
            and not outcome["paidJobSubmitted"] and outcome["realHostedRequests"] == 0
            and outcome["candidateImages"] == activation.IMAGES, "Activation evidence differs")
    baseline = json.loads((CAP / "production-after.json").read_text())
    services = local.identities()
    require(json.loads(json.dumps(services)) == baseline["services"], "Activated service identity changed")
    for s in activation.SERVICES:
        obj = old.verify_service(services[s][0], s, activation.IMAGES[s])
        old.safe_runtime(obj, s)
        env = old.environment(obj)
        if s == "worker":
            require(all(env.get(flag) == "1" for flag in (
                "FRAMEPILOT_ENABLE_HOSTED_GENERATION", "FRAMEPILOT_ENABLE_CALIBRATED_PACING",
                *activation.FLAGS)) and bool(env.get("AI_GATEWAY_API_KEY")), "Hosted activation changed")
        else:
            require(not env.get("AI_GATEWAY_API_KEY"), "Unexpected Studio credential")
        require(activation.inspect(activation.ALIASES[s])["Id"] == activation.IMAGES[s]
                and activation.inspect(activation.ROLLBACK[s])["Id"] == activation.PARENTS[s],
                "Live or rollback alias changed")
    require(r.digest(ROOT / ".env") == baseline["configuration"], "Configuration changed")
    return head, services["db"][0], baseline


def usage(job_id, revision, edit_version, checkpoint):
    directory = ROOT / "data/hosted-generation"
    paths = sorted(directory.glob(job_id + ".attempt-*.jsonl"))
    require(len(paths) <= 3, "Too many attempt journals")
    reserved, settled, unknown = {}, {}, set()
    hashes, seals, diagnostics = [], [], []
    replay = None
    stage = previous_stage_request = 0
    pending = None
    ready = None
    binding = {"jobId": job_id, "revisionId": revision, "editVersion": edit_version,
               "brief": real.BRIEF, "identity": IDENTITY,
               "selection": {"budgetNanoUsd": BUDGET, "rates": SELECTION["rates"]}}
    for index, path in enumerate(paths, 1):
        require(path.name == job_id + ".attempt-" + str(index).zfill(3) + ".jsonl"
                and path.is_file() and not path.is_symlink() and path.resolve() == path
                and not path.stat().st_mode & 0o077 and path.stat().st_size <= 32 * 1024**2,
                "Invalid attempt journal")
        raw = path.read_text()
        require(raw.endswith("\n"), "Incomplete attempt journal")
        lines = [json.loads(line) for line in raw.splitlines()]
        require(lines and lines[0] == {"event": "attempt-opened", "version": 1,
                "binding": binding, "attempt": index, "previousSha256": hashes[-1] if hashes else None},
                "Attempt binding or predecessor hash differs")
        require(pending is None and not unknown and ready is None, "Unsafe continuation")
        for position, event in enumerate(lines[1:], 1):
            kind = event["event"]
            if kind == "reserved":
                n = event["request"]
                amount = event["inputTokenAllowance"] * 60 + event["outputTokenAllowance"] * 480
                require(pending is None and n == len(reserved) + 1 and
                        event["inputTokenAllowance"] >= 32768 and 0 < event["outputTokenAllowance"] <= 16384
                        and amount == event["reservedNanoUsd"], "Invalid reservation")
                reserved[n] = event
                pending = n
                require(sum(item["reservedNanoUsd"] for item in reserved.values()) <= BUDGET,
                        "Reservation cap exceeded")
            elif kind in ("settled", "unknown"):
                n = event["request"]
                require(n == pending and n not in settled and n not in unknown, "Invalid disposition")
                pending = None
                if kind == "unknown":
                    unknown.add(n)
                else:
                    amount = event["promptTokens"] * 60 + event["outputTokens"] * 480
                    require(0 <= event["promptTokens"] <= reserved[n]["inputTokenAllowance"]
                            and 0 <= event["outputTokens"] <= reserved[n]["outputTokenAllowance"]
                            and 0 <= event.get("reasoningTokens", 0) <= event["outputTokens"]
                            and amount == event["estimatedNanoUsd"], "Settlement arithmetic differs")
                    settled[n] = amount
            elif kind == "micro-documentary-checkpoint":
                require(pending is None and not unknown and len(settled) > previous_stage_request
                        and event["stage"] == stage + 1, "Stage sequence differs")
                if replay is None:
                    replay = event["outline"]
                    require(replay["sections"] == [], "Outline contains sections")
                else:
                    section = event["section"]
                    i = section["input"]["sectionIndex"]
                    sections = replay["sections"]
                    if i == len(sections):
                        sections.append(section)
                    else:
                        require(i == len(sections) - 1, "Section order differs")
                        previous = sections[i]
                        require(previous["input"] == section["input"]
                                and section["plan"][:len(previous["plan"])] == previous["plan"],
                                "Accepted plan changed")
                        for j, scene in enumerate(previous["scenes"]):
                            require(scene["narration"] == section["scenes"][j]["narration"]
                                    and ("visual" not in scene or scene["visual"] == section["scenes"][j].get("visual")),
                                    "Accepted scene changed")
                        sections[i] = section
                stage += 1
                require(stage == 1 + sum(len(s["plan"]) + len(s["scenes"]) +
                        sum("visual" in scene for scene in s["scenes"]) for s in replay["sections"]),
                        "Checkpoint stage count differs")
                previous_stage_request = len(settled)
            elif kind in ("attempt-rejected", "micro-attempt-rejected"):
                diagnostics.append(event)
            elif kind in ("retryable-failure", "generation-ready"):
                require(position == len(lines) - 1 and pending is None and not unknown,
                        "Invalid terminal journal marker")
                if kind == "generation-ready":
                    ready = event["usage"]
                else:
                    require(event["code"] in ("SCHEMA_INVALID", "INVALID_JSON", "GENERATION_FAILED"),
                            "Invalid retry seal")
            else:
                raise RuntimeError("Unexpected journal event")
        if index < len(paths):
            require(lines[-1]["event"] == "retryable-failure", "Unsealed preceding attempt")
        seals.append(lines[-1]["event"])
        hashes.append(r.digest(path))
    summary = {"attemptJournals": len(paths), "journalSha256": hashes, "terminalEvents": seals,
               "reservedRequests": len(reserved), "settledRequests": len(settled),
               "unknownRequests": len(unknown), "unresolvedReservations": len(set(reserved) - set(settled) - unknown),
               "reservedNanoUsd": sum(item["reservedNanoUsd"] for item in reserved.values()),
               "estimatedReportedUsageNanoUsd": sum(settled.values()), "acceptedStages": stage,
               "generationReady": ready is not None, "checkpointMatches": replay == checkpoint,
               "budgetNanoUsd": BUDGET, "providerBillingVerified": False}
    atomic("rejections.json", diagnostics)
    atomic("usage-summary.json", summary)
    return summary, ready, paths


def main():
    require(sys.argv[1:] in ([SUBMIT], [MONITOR]), "Explicit one-job spend/data-processing authorization or monitor required")
    submit = sys.argv[1] == SUBMIT
    require(not submit, "Historical Qwen4 submission is retired; use --monitor-existing for readback.")
    head, db, baseline = preflight()
    if submit:
        require(not OUT.exists() and not OUT.is_symlink(), "Submission already attempted; monitor only")
        today = datetime.now(timezone.utc).date()
        require(0 <= (today - date.fromisoformat(SELECTION["rates"]["verifiedDate"])).days < 7,
                "Pricing verification expired; recheck first")
        r.idle(db, "framepilot")
        release.live.post.binding.build.fixture_clear()
        sample = local.resource_sample()
        print("Resource sample:", sample, flush=True)
        # Hosted generation writes only text/checkpoints, not rendered media.
        # Avoid requiring another Docker-build-sized disk reserve.
        require(sample["diskFreeGiB"] >= 8 and sample["memoryFreePercent"] >= 40
                and sample["swapUsedMiB"] <= 8192, "Hosted generation resource gate failed")
        require(not (ROOT / "data/.native-illustration.lock").exists()
                and run("ollama", "ps").splitlines()[1:] == [], "Other native work is active")
        require(json.loads(json.dumps(candidate.snapshot())) == baseline, "Production changed since activation")
        ids = r.inventory_ids(db, "framepilot")
        historical = r.historical(release.live.deployment.ORIGIN, ids, ROOT / "data")
        OUT.mkdir(mode=0o700)
        intent("binding.json", {"commit": head, "activationManifest": CAP_HASH, "selection": SELECTION,
              "profileId": PROFILE, "historicalIds": ids, "historicalHash": release.b.digest_json(historical),
              "media": baseline["media"], "candidateImages": activation.IMAGES})
        save(OUT / "brief.json", real.BRIEF)
        intent("submission-intent.json", {"title": TITLE, "selection": SELECTION})
        project = real.http_json(3000, "/api/v1/projects", {"title": TITLE, "brief": real.BRIEF,
                    "theme": r.read(ROOT / "examples/theme.json")}, 201)
        pid, rid = real.identity(project["projectId"]), real.identity(project["revisionId"])
        save(OUT / "project.json", project)
        draft = real.http_json(3000, "/api/v1/revisions/" + rid)
        require(draft["revision"]["status"] == "draft" and draft["generation"] is None
                and isinstance(draft["editVersion"], int), "Fresh draft required")
        intent("job-intent.json", {"projectId": pid, "revisionId": rid, "selection": SELECTION,
                                   "editVersion": draft["editVersion"]})
        job = real.http_json(3000, "/api/v1/revisions/" + rid + "/jobs",
                    {"kind": "generate-storyboard", "generationSelection": SELECTION, "pacingProfileId": PROFILE}, 202)
        require(job["revisionId"] == rid and job["kind"] == "generate-storyboard", "Job response differs")
        real.identity(job["jobId"])
        save(OUT / "job.json", job)
    else:
        require(OUT.is_dir() and not OUT.is_symlink() and (OUT / "project.json").is_file(),
                "No recorded project; inspect submission intent, never resubmit")
    binding = read("binding.json")
    require(binding["activationManifest"] == CAP_HASH and binding["selection"] == SELECTION
            and binding["profileId"] == PROFILE and binding["candidateImages"] == activation.IMAGES,
            "Run binding differs")
    project = read("project.json")
    pid, rid = real.identity(project["projectId"]), real.identity(project["revisionId"])
    if (OUT / "job.json").exists():
        job_id = real.identity(read("job.json")["jobId"])
    else:
        require((OUT / "job-intent.json").is_file(), "No recorded job intent")
        current = real.http_json(3000, "/api/v1/revisions/" + rid)
        require(current["generation"] is not None and current["generationSelection"] == SELECTION,
                "No matching durable job; never resubmit")
        job_id = real.identity(current["generation"]["id"])
        save(OUT / "job.json", {"jobId": job_id, "revisionId": rid, "kind": "generate-storyboard"})
    print("Evidence directory:", OUT, flush=True)
    print("Project: http://127.0.0.1:3000/projects/" + pid, flush=True)
    print("Job:", job_id, flush=True)
    if (OUT / "outcome.json").exists():
        release.b.verify_manifest(OUT, None)
        print(json.dumps(read("outcome.json"), indent=2), flush=True)
        require(read("outcome.json")["passed"], "Existing qualification failed; do not resubmit")
        return
    deadline, last = time.monotonic() + 7200, None
    while True:
        job = real.http_json(3000, "/api/v1/jobs/" + job_id)
        require(job["id"] == job_id and job["projectId"] == pid and job["revisionId"] == rid
                and job["kind"] == "generate-storyboard" and job["maxAttempts"] == 3, "Job identity differs")
        current = real.http_json(3000, "/api/v1/revisions/" + rid)
        require(current["generation"]["id"] == job_id and current["generationSelection"] == SELECTION
                and current["pacingProfileId"] == PROFILE, "Durable selection differs")
        value = real.checkpoint(db, rid, pid, job_id)
        checkpoint = (value.get("data") if value.get("kind") == "micro-documentary-checkpoint"
                      else value.get("checkpoint")) if isinstance(value, dict) else None
        sections = checkpoint["sections"] if checkpoint else []
        stages = (1 + sum(len(s["plan"]) + len(s["scenes"]) +
                  sum("visual" in x for x in s["scenes"]) for s in sections)) if checkpoint else 0
        status = (job["status"], job["attempt"], job["progress"], stages)
        if status != last:
            print("Generation:", json.dumps({"status": status[0], "attempt": status[1],
                        "progress": status[2], "acceptedStages": stages, "targetStages": 193}), flush=True)
            atomic("latest-job.json", job)
            if value is not None:
                atomic("latest-generation.json", value)
            last = status
        if job["status"] in ("completed", "failed", "cancelled"):
            # Re-read after the terminal job is observed.
            current = real.http_json(3000, "/api/v1/revisions/" + rid)
            value = real.checkpoint(db, rid, pid, job_id)
            checkpoint = (value.get("data") if value.get("kind") == "micro-documentary-checkpoint"
                          else value.get("checkpoint")) if isinstance(value, dict) else None
            break
        require(time.monotonic() < deadline, "Monitor timeout; use monitor-only command, no new job")
        time.sleep(20)
    atomic("terminal-state.json", current)
    atomic("terminal-job.json", job)
    atomic("terminal-generation.json", value)
    report = {"task": "FP-059", "slice": "real-hosted-micro-documentary",
              "commit": binding["commit"], "projectId": pid, "revisionId": rid, "jobId": job_id,
              "status": job["status"], "attempt": job["attempt"], "model": MODEL,
              "profileId": PROFILE, "budgetNanoUsd": BUDGET, "providerBillingVerified": False,
              "editorialApproval": False, "measuredAudioCertified": False,
              "fullAudiovisualQualification": False}
    failure = None
    try:
        # Bind to the actual submission edit version, not a guessed default.
        summary, ready, paths = usage(job_id, rid, read("job-intent.json")["editVersion"], checkpoint)
        report["usage"] = summary
        _, final_db, _ = preflight()
        require(final_db == db, "Database identity changed")
        after = candidate.snapshot()
        require(after["retained"] == baseline["retained"]
                and after["active"]["ledger"] == baseline["active"]["ledger"], "Database schema or retained history changed")
        ids = binding["historicalIds"]
        now = r.inventory_ids(db, "framepilot")
        require(set(now["projects"]) == set(ids["projects"]) | {pid}
                and set(now["revisions"]) == set(ids["revisions"]) | {rid}
                and now["exports"] == ids["exports"], "Unexpected project/revision/export change")
        require(release.b.digest_json(r.historical(release.live.deployment.ORIGIN, ids, ROOT / "data"))
                == binding["historicalHash"], "Historical API changed")
        media = dict(after["media"])
        for path in paths:
            media.pop(str(path.relative_to(ROOT / "data")), None)
        if "hosted-generation" not in binding["media"]:
            media.pop("hosted-generation", None)
        require(media == binding["media"], "Unexpected media change")
        report["historicalDataVerified"] = True
        require(job["status"] == "completed" and job["progress"] == 100
                and current["revision"]["status"] == "draft", "Hosted generation did not complete")
        require(summary["checkpointMatches"] and summary["generationReady"]
                and summary["acceptedStages"] == 193 and summary["reservedRequests"] >= 193
                and summary["attemptJournals"] == job["attempt"]
                and not summary["unknownRequests"] and not summary["unresolvedReservations"],
                "Hosted usage or checkpoint history incomplete")
        board = current["revision"]["storyboard"]
        scenes = board["scenes"]
        sections = checkpoint["sections"]
        require(value["policy"] == "micro-documentary-v1" and value["storyboard"] == board
                and value["generationSelection"] == SELECTION and value["editorialApproval"] is False
                and checkpoint["identity"] == IDENTITY and checkpoint["runId"] == job_id
                and checkpoint["brief"] == real.BRIEF and len(sections) == 8 and len(scenes) == 64
                and all(len(s["plan"]) == len(s["scenes"]) == 8 and
                        all("visual" in x for x in s["scenes"]) for s in sections)
                and round(sum(s["estimatedDurationSec"] for s in scenes), 1) == 900
                and value["documentary"]["pacingProfile"]["id"] == PROFILE
                and value["documentary"]["identity"] == IDENTITY, "Final documentary provenance differs")
        require(len(value["script"]["segments"]) == len(scenes) and len({s["id"] for s in scenes}) == 64
                and all(scene["id"] == segment["id"] and scene["narration"] == segment["narration"]
                        for scene, segment in zip(scenes, value["script"]["segments"])), "Script and board differ")
        hosted = value["hostedUsage"]
        require(hosted == ready and hosted["requests"] == summary["reservedRequests"]
                and hosted["reservedNanoUsd"] == summary["reservedNanoUsd"]
                and hosted["estimatedReportedUsageNanoUsd"] == summary["estimatedReportedUsageNanoUsd"]
                and hosted["budgetNanoUsd"] == BUDGET and not hosted["blocked"]
                and hosted["unknownRequests"] == 0 and hosted["model"] == MODEL
                and hosted["rates"] == SELECTION["rates"], "Published usage differs")
        types = {}
        for scene in scenes:
            types[scene["type"]] = types.get(scene["type"], 0) + 1
        report.update(scenes=len(scenes), sections=len(sections), plannedDurationSec=900, visualTypes=types)
        atomic("storyboard.json", board)
        atomic("script.json", value["script"])
    except BaseException as error:
        failure = str(error) if isinstance(error, RuntimeError) else type(error).__name__
    report.update(passed=failure is None, failure=failure)
    atomic("outcome.json", report)
    with (OUT / "SHA256SUMS").open("x") as manifest:
        for path in sorted(OUT.iterdir()):
            if path.is_file() and not path.is_symlink() and path.name != "SHA256SUMS":
                manifest.write(r.digest(path) + "  " + path.name + "\n")
    print(json.dumps(report, indent=2), flush=True)
    print("Evidence directory:", OUT, flush=True)
    print("Manifest SHA-256:", r.digest(OUT / "SHA256SUMS"), flush=True)
    require(report["passed"], "Hosted qualification not accepted; review evidence, no automatic new job")


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
