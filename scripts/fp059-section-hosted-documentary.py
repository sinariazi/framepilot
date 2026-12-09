#!/usr/bin/env python3
"""One explicitly authorized hosted documentary on the section-qualified Worker; never resubmit."""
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
CAP = ROOT / "tmp/fp059-section-worker-release-c0c39a3"
CAP_HASH = "09e649276eaca8fafd7854ec8c62fd278b4937cf031b3da958952926c957f481"
CAP_COMMIT = "f4d0e780cce1d8a7c37fdcaff40c4982dc905ecb"
SOURCE = "c0c39a3e5b19579b53e32d131fc6042afdb9aa19"
IMAGE = "sha256:c3b2d99f570dada41d3f6feeda815e83f36c3707c17abbb51f917e64979485b5"
OUTLINE_CAP = ROOT / "tmp/fp059-outline-cutover-er18d57f"
OUTLINE_CAP_HASH = "400e6d493299c364f947e36a151494587cf3703fd7ba6d65ae37b7821e8ff277"
OUTLINE_IMAGE = "sha256:37500c0e9f0a6a81570e945326adae0bbfc4bf81712d68e0dabf7a5d6d8aec08"
OUTLINE_TAG = "framepilot-worker:fp059-outline-5d601df78cd6-kgaqfbos"
OUTLINE_ROLLBACK = "framepilot-worker:fp059-outline-rollback-ac3814fcd653"
SECOND = ROOT / "tmp/fp059-hosted-outline-corrected-20261207"
SECOND_HASH = "1f38d9d83a0293900f4bb02b5cb777c25d9fc5751f9fbea7282f9a5b94a1ca8b"
SECOND_JOB = "7f6f34ee-7ae1-4839-8f24-93dd57d4d2c7"
SECOND_JOURNAL = "9f95126c012e67c5d27cd07726c76a2ff99575e68ae923cb719629a1c1913cd3"
IMAGES = dict(live.IMAGES, worker=IMAGE)
PARENT = OUTLINE_IMAGE
TAG = "framepilot-worker:fp059-section-c0c39a3e5b19"
ROLLBACK = "framepilot-worker:fp059-section-rollback-37500c0e9f0a"
BUILD = ROOT / "tmp/fp059-outline-worker-kgaqfbos"
BUILD_HASH = "2a23638c61adeed9f3ff1f8b711a34c85d896cb6353500032df2d0f01d264f2f"
RECON = ROOT / "tmp/fp059-outline-worker-reconciled-7xs9_m1m"
RECON_HASH = "5e3185d4e6888d51e60f267059ba48636a421696cf90e640393c5e510624c7e4"
PRIOR = ROOT / "tmp/fp059-hosted-documentary-20261207"
PRIOR_HASH = "6bc8740cd0a68fcbff6d8435e2569c6648772879fe4520586ab66ca89de5dfd8"
PRIOR_JOB = "ace14c0b-b753-478c-bb4d-b8fa2e840a62"
PRIOR_JOURNAL = "d0d6d2d125f71c264207627f369a4f115bb92097336cc776f8d18d72dc72b665"
LOCAL_HASH = "bc73c0d2f21c78d9a1bbdadcecc4ae5dfd7ddd9c07f6c1befaa7396e40e0d198"
OUT = ROOT / "tmp/fp059-hosted-section-corrected-20261207"
MODEL = "alibaba/qwen4-35b-a3b"
PROFILE = real.PROFILE
BUDGET = 750000000
TITLE = "FP-059 section-qualified hosted documentary — What happens when you open a website"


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


def preflight(*, qualified_source=SOURCE):
    head, state, before, _ = real.preflight(qualified_source=qualified_source)
    require(b.verify_manifest(CAP, CAP_HASH) == {
        "authorization.json", "candidate-fixable-critical-high.txt",
        "candidate-image.json", "candidate-sarif.txt", "candidate-sbom.txt",
        "candidate-tests.log", "candidate.sarif.json", "candidate.spdx.json",
        "command-status.json", "outcome.json", "package-delta.json",
        "parent-sarif.txt", "parent-sbom.txt", "parent.sarif.json",
        "parent.spdx.json", "phase.json", "production-after.json",
        "production-before.json", "scout-version.txt", "source.tar",
        "vulnerability-delta.json", "worker-build.log"}, "Release evidence differs")
    outcome = r.read(CAP / "outcome.json")
    require(outcome["commit"] == CAP_COMMIT and outcome["phase"] == "accepted"
            and outcome["qualifiedSourceCommit"] == SOURCE
            and outcome["passed"] is True and not outcome["cleanupErrors"]
            and outcome["candidateImage"] == IMAGE and outcome["parentImage"] == PARENT
            and outcome["candidateTag"] == TAG and outcome["rollbackTag"] == ROLLBACK
            and outcome["focusedTestsPassed"] == 134 and outcome["scannerCommandsRecorded"] == 5
            and outcome["securityComparisonPassed"] is True
            and outcome["productionDeploymentAccepted"] is True
            and outcome["riskDispositionApproved"] is True
            and not outcome["licensePolicyBlocking"]
            and not outcome["productionMigrationPerformed"]
            and not outcome["paidJobSubmitted"]
            and outcome["realHostedRequests"] == outcome["realLocalModelRequests"] == 0,
            "Release outcome differs")
    authorization = r.read(CAP / "authorization.json")
    require(authorization["qualifiedSourceCommit"] == SOURCE
            and authorization["parentImage"] == PARENT
            and authorization["parentCutoverManifest"] == OUTLINE_CAP_HASH
            and authorization["privateLocalUseOnly"] is True
            and authorization["securityRiskAcceptedByExplicitFlag"] is True
            and authorization["securityReviewBy"] == "2027-01-05"
            and not authorization["publicDeploymentAuthorized"]
            and not authorization["distributionAuthorized"], "Private risk disposition differs")
    require(r.read(CAP / "candidate-image.json") == {"id": IMAGE, "tag": TAG, "source": SOURCE},
            "Candidate binding differs")
    delta = r.read(CAP / "vulnerability-delta.json")
    require(delta == {"parentId": PARENT, "candidateId": IMAGE,
            "parentRecords": 154, "candidateRecords": 154,
            "addedOrChanged": [], "removedOrChanged": []}, "Security comparison differs")
    require(r.read(CAP / "command-status.json") == {
            "parent-sarif": 0, "parent-sbom": 0, "candidate-sarif": 0,
            "candidate-sbom": 0, "candidate-fixable-critical-high": 0},
            "Scanner result differs")
    require(len(b.verify_manifest(BUILD, BUILD_HASH)) == 24
            and len(b.verify_manifest(RECON, RECON_HASH)) == 3
            and len(b.verify_manifest(OUTLINE_CAP, OUTLINE_CAP_HASH)) == 5,
            "Earlier candidate evidence differs")
    prior = r.read(CAP / "production-before.json")
    accepted = r.read(CAP / "production-after.json")
    outline = r.read(OUTLINE_CAP / "production-after.json")
    require(prior["data"] == accepted["data"]
            and prior["historicalHash"] == accepted["historicalHash"]
            and prior["services"] == outline["services"]
            and all(prior["services"][k] == accepted["services"][k] for k in ("db", "studio"))
            and accepted["services"]["worker"]["image"] == IMAGE, "Accepted baseline differs")
    for directory, digest, count in ((real.OUT, LOCAL_HASH, 12), (PRIOR, PRIOR_HASH, 13), (SECOND, SECOND_HASH, 14)):
        require(len(b.verify_manifest(directory, digest)) == count, "Failed evidence changed")
        failure = r.read(directory / "outcome.json")
        require(failure["passed"] is False and failure["status"] == "failed", "Failed outcome differs")
        require(real.http_json(3000, "/api/v1/jobs/" + real.identity(failure["jobId"])) ==
                r.read(directory / "terminal-job.json"), "Failed job changed")
        require(real.http_json(3000, "/api/v1/revisions/" + real.identity(failure["revisionId"])) ==
                r.read(directory / "terminal-state.json"), "Failed draft changed")
    require(r.digest(ROOT / "data/hosted-generation" / (PRIOR_JOB + ".jsonl")) == PRIOR_JOURNAL,
            "Prior hosted journal changed")
    require(r.digest(ROOT / "data/hosted-generation" / (SECOND_JOB + ".jsonl")) == SECOND_JOURNAL,
            "Second hosted journal changed")
    checkpoint = r.read(SECOND / "terminal-generation.json")
    require(checkpoint["kind"] == "documentary-checkpoint"
            and len(checkpoint["data"]["sections"]) == 1, "Second hosted checkpoint differs")
    require(not any((ROOT / n).exists() or (ROOT / n).is_symlink() for n in (
        "compose.override.yaml", "compose.override.yml",
        "docker-compose.override.yaml", "docker-compose.override.yml")), "Unexpected Compose override")
    db = old.service_id("db")
    ids = set()
    networks = None
    for service in ("db", "studio", "worker"):
        expected = accepted["services"][service]
        cid = old.service_id(service)
        obj = old.verify_service(cid, service, expected["image"])
        require(cid == expected["id"] and obj["State"]["Running"]
                and obj["State"]["StartedAt"] == expected["started"], "Service identity changed")
        current_networks = set(obj["NetworkSettings"]["Networks"])
        require(len(current_networks) == 1
                and (networks is None or networks == current_networks), "Unexpected network")
        networks = current_networks
        ids.add(cid)
        if service == "db":
            require(obj["State"]["Health"]["Status"] == "healthy"
                    and old.old_cutover.mounts(obj) == state["db"]["mounts"]
                    and obj["HostConfig"]["PortBindings"] ==
                    {"5432/tcp": [{"HostIp": "127.0.0.1", "HostPort": "5433"}]}, "DB boundary differs")
            continue
        old.safe_runtime(obj, service)
        env = old.environment(obj)
        require(old.old_cutover.mounts(obj) == before[service]["mounts"], "Mounts changed")
        if service == "worker":
            require(env.get("FRAMEPILOT_ENABLE_HOSTED_GENERATION") == "1"
                    and env.get("FRAMEPILOT_ENABLE_CALIBRATED_PACING") == "1"
                    and bool(env.get("AI_GATEWAY_API_KEY")), "Hosted Worker differs")
        else:
            require(live.deployment.disabled(env), "Studio configuration changed")
    net = json.loads(run("docker", "network", "inspect", next(iter(networks))))[0]
    require(set(net["Containers"]) == ids and net["Labels"].get("com.docker.compose.project") == "framepilot",
            "Production network changed")
    protected = r.read(BUILD / "build-boundary.json")["protectedImages"]
    protected.update({"framepilot-worker:latest": IMAGE, TAG: IMAGE, ROLLBACK: PARENT,
                      IMAGE: IMAGE, OUTLINE_TAG: PARENT, PARENT: PARENT,
                      OUTLINE_ROLLBACK: live.IMAGES["worker"]})
    for reference, image in protected.items():
        require(live.post.binding.build.inspect(reference)["Id"] == image, "Protected image changed")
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
    require(sys.argv[1:] in (["--authorize-one-section-hosted-documentary-usd-0.75"], ["--monitor-existing"]),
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
        require(baseline == r.read(CAP / "production-after.json")["data"],
                "Data changed since corrected Worker cutover")
        old.pre.check_reservations(db, "framepilot")
        ids = r.inventory_ids(db, "framepilot")
        history = r.historical(live.deployment.ORIGIN, ids, ROOT / "data")
        require(b.digest_json(history) == r.read(CAP / "production-after.json")["historicalHash"],
                "Accepted historical API changed")
        require(snapshot(db, state) == baseline, "Data changed before submission")
        OUT.mkdir(mode=0o700)
        print("Evidence directory:", OUT, flush=True)
        save(OUT / "binding.json", {"commit": head, "capabilityManifest": CAP_HASH, "selection": selection,
             "profileId": PROFILE, "historicalIds": ids, "historicalHash": b.digest_json(history),
             "media": baseline["media"], "candidateImages": IMAGES})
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
            and binding["candidateImages"] == IMAGES and selection["model"] == MODEL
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
    report = {"task": "FP-059", "slice": "section-corrected-real-hosted-documentary", "commit": binding["commit"],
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
