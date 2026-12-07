#!/usr/bin/env python3
"""One real local calibrated documentary in the deployed workflow; no approval or render."""
import fcntl
import http.client
import importlib.util
import json
import os
import re
import sys
import time
from datetime import date
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("live", ROOT / "scripts/fp059-live-boundary.py")
live = importlib.util.module_from_spec(spec)
spec.loader.exec_module(live)
run, require, save, r, old = live.run, live.require, live.save, live.r, live.old
b, cutover = live.b, live.cutover
ACTIVATION = ROOT / "tmp/fp059-pacing-activation-56vwo5vu"
ACTIVATION_HASH = "eaea2b43d37dffa9c795aac2d3f8c65081398cf00daec8a31dbe356ea19d21e8"
ACTIVATION_COMMIT = "207e5d37d3de37363d0733ced7c18ff8efa0e0d7"
OUT = ROOT / "tmp/fp059-local-documentary-20261206"
PROFILE = "kokoro-af-sarah-en-us-1.0-fp059-v1"
MODEL = "qwen3:4b"
SELECTION = {"provider": "ollama"}
TITLE = "FP-059 qualification — What happens when you open a website"
BRIEF = {"schemaVersion": 1,
         "topic": "What happens when you open a website: from browser and DNS to requests, servers, caches, databases, queues and reliability",
         "audience": "Curious adults and beginner software engineers", "language": "en",
         "tone": "educational", "targetDurationSec": 900,
         "format": {"width": 1920, "height": 1080, "fps": 30}, "themeId": "minimal-ink",
         "instructions": "Build one continuous explanation with distinct sections. Use concrete examples, meaningful visual variety and no invented measurements. Use semantic flow diagrams for explicitly narrated transfers, not every relationship."}


def http_json(port, path, body=None, expected=200):
    require(port in (3000, 11434) and path.startswith("/") and not path.startswith("//"),
            "Unexpected HTTP target")
    require(body is None or port == 3000, "No direct model generation requests allowed")
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
    try:
        headers = {"Accept": "application/json"}
        data = None
        if body is not None:
            headers.update({"Content-Type": "application/json", "Origin": "http://127.0.0.1:3000"})
            data = json.dumps(body).encode()
        connection.request("POST" if body is not None else "GET", path, data, headers)
        response = connection.getresponse()
        raw = response.read(16 * 1024 * 1024 + 1)
        require(response.status == expected and len(raw) <= 16 * 1024 * 1024,
                "Unexpected HTTP status or response size: " + path + " (" + str(response.status) + ")")
        return json.loads(raw)
    finally:
        connection.close()


def model_identity():
    tags = http_json(11434, "/api/tags")
    matches = [m for m in tags["models"] if m.get("name") == MODEL]
    require(len(matches) == 1, "Exact local Ollama model not installed")
    model = matches[0]
    digest = model.get("digest", "").removeprefix("sha256:")
    require(re.fullmatch(r"[a-f0-9]{64}", digest) and model.get("size", 0) > 1024 ** 3
            and not model.get("remote_host") and not model.get("remote_model"),
            "Local model identity or size invalid")
    return {"name": MODEL, "digest": digest, "sizeBytes": model["size"]}


def identity(value):
    require(isinstance(value, str) and re.fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}", value),
            "Unexpected workflow identity")
    return value


def preflight(*, qualified_source=None):
    require(date.today() < date(2027, 1, 5), "Security exception requires review")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected Docker environment")
    require(not any(os.environ.get(k) for k in ("COMPOSE_FILE", "COMPOSE_ENV_FILES",
                                               "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES")),
            "Unexpected Compose environment")
    head = run("git", "rev-parse", "HEAD")
    require(head == run("git", "rev-parse", "origin/main") and run("git", "branch", "--show-current") == "main"
            and not run("git", "status", "--porcelain"), "Expected synchronized clean main")
    require(qualified_source in (None, "5d601df78cd6f167d39bbd3c5e8ae8ec2d597ffc",
                                 "c0c39a3e5b19579b53e32d131fc6042afdb9aa19"),
            "Unknown source qualification")
    require(not run("git", "diff", "--name-only", qualified_source or live.candidate.BASE, head, "--",
                    "apps", "packages", "examples", "Dockerfile", ".dockerignore", "compose.yaml",
                    "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc"),
            "Candidate application source changed")
    require(b.verify_manifest(ACTIVATION, ACTIVATION_HASH) == {
        "activation-binding.json", "disabled-probe.json", "enabled-probe.json",
        "outcome.json", "phase.json", "production-after.json", "production-before.json",
        "storage-diagnostics.json"}, "Activation evidence differs")
    outcome = r.read(ACTIVATION / "outcome.json")
    require(outcome["commit"] == ACTIVATION_COMMIT and outcome["passed"] is True
            and outcome["productionPacingPolicyActivated"] is True
            and outcome["candidateImages"] == live.IMAGES and outcome["profileId"] == PROFILE
            and not outcome["cleanupErrors"] and outcome["realHostedRequests"] == 0,
            "Activation not accepted")
    enabled = r.read(ACTIVATION / "enabled-probe.json")
    require(enabled["enabled"] is True and enabled["speechFingerprintsVerified"] is True
            and enabled["profileId"] == PROFILE, "Speech preflight not accepted")
    _, before, result = live.accepted_evidence()
    state = r.read(ACTIVATION / "production-after.json")
    return head, state, before, result


def boundary(state, before, result):
    db = old.service_id("db")
    db_obj = old.verify_service(db, "db", state["db"]["image"])
    require(db == state["db"]["id"] and db_obj["State"]["Running"]
            and db_obj["State"]["Health"]["Status"] == "healthy"
            and db_obj["State"]["StartedAt"] == state["db"]["started"]
            and old.old_cutover.mounts(db_obj) == state["db"]["mounts"]
            and db_obj["HostConfig"]["PortBindings"] ==
                {"5432/tcp": [{"HostIp": "127.0.0.1", "HostPort": "5433"}]}, "DB boundary differs")
    for service, image in live.IMAGES.items():
        cid = old.service_id(service)
        obj = old.verify_service(cid, service, image)
        old.safe_runtime(obj, service)
        env = old.environment(obj)
        require(cid == state["applications"][service]["id"]
                and obj["State"]["Running"]
                and obj["State"]["StartedAt"] == state["applications"][service]["started"]
                and old.old_cutover.mounts(obj) == before[service]["mounts"]
                and env.get("FRAMEPILOT_ENABLE_CALIBRATED_PACING", "0") == ("1" if service == "worker" else "0")
                and live.deployment.disabled(dict(env, FRAMEPILOT_ENABLE_CALIBRATED_PACING="0"))
                and env.get("OLLAMA_MODEL") == MODEL, "Application boundary differs")
    oids = json.loads(cutover.db_sql(db, "postgres", "SELECT json_object_agg(datname,oid::int) "
         "FROM pg_database WHERE datname IN ('framepilot','fp061_previous','fp061_shadow','fp061_migrated')"))
    require(oids == state["oids"] and cutover.data(db, "fp061_previous") == state["retained"]
            and cutover.ledger(db, "framepilot") == state["active"]["ledger"]
            and r.digest(ROOT / ".env") == state["configuration"]
            and {p: r.digest(ROOT / p) for p in r.MODELS} == state["models"],
            "Database history, configuration or models changed")
    live.verify_images(result)
    return db


def checkpoint(db, revision, project, job):
    # Only read the new workflow record. Do not copy production data or secrets.
    raw = cutover.db_sql(db, "framepilot",
        "SELECT coalesce(generation_result::text,'null') FROM workflow_runs "
        f"WHERE revision_id='{identity(revision)}' AND project_id='{identity(project)}' "
        f"AND generation_job_id='{identity(job)}'")
    require(raw, "New workflow record unavailable")
    return json.loads(raw)


def atomic(name, value):
    path = OUT / name
    temporary = OUT / (name + ".next")
    require(not path.is_symlink() and not temporary.is_symlink(), "Unsafe evidence file")
    temporary.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n")
    temporary.replace(path)


def main():
    require(sys.argv[1:] in (["--submit-one-local-documentary"], ["--monitor-existing-documentary"]),
            "Explicit submission or read-only monitor mode required")
    submit = sys.argv[1] == "--submit-one-local-documentary"
    head, state, before, result = preflight()
    db = boundary(state, before, result)
    if submit:
        require(not OUT.exists() and not OUT.is_symlink(), "Submission already attempted; use monitor only")
        live.fingerprint(state, before, result, worker_pacing_enabled=True)
        live.post.binding.build.resources(18)
        live.storage_diagnostics(state)
        model = model_identity()
        ids = r.inventory_ids(db, "framepilot")
        history = r.historical(live.deployment.ORIGIN, ids, ROOT / "data")
        require(history == r.read(live.CUTOVER / "readback-before.json")["history"],
                "Historical projects differ")
        OUT.mkdir(mode=0o700)
        print("Evidence directory:", OUT, flush=True)
        save(OUT / "binding.json", {"activationManifest": ACTIVATION_HASH, "commit": head,
             "candidateImages": live.IMAGES, "model": model, "selection": SELECTION,
             "profileId": PROFILE, "historicalIds": ids, "historicalHash": b.digest_json(history),
             "productionWritesAuthorized": "one new draft and one generation job",
             "hostedGenerationAuthorized": False})
        save(OUT / "brief.json", BRIEF)
        # Record intent before POST; an ambiguous response must never be retried.
        with (OUT / "submission-intent.json").open("x") as stream:
            json.dump({"title": TITLE, "startIntent": True}, stream)
            stream.flush()
            os.fsync(stream.fileno())
        project = http_json(3000, "/api/v1/projects",
            {"title": TITLE, "brief": BRIEF, "theme": r.read(ROOT / "examples/theme.json")}, 201)
        pid, rid = identity(project["projectId"]), identity(project["revisionId"])
        save(OUT / "project.json", project)
        print("Project:", "http://127.0.0.1:3000/projects/" + pid, flush=True)
        new_state = http_json(3000, "/api/v1/revisions/" + rid)
        require(new_state["revision"]["status"] == "draft" and new_state["generation"] is None,
                "New draft is not empty")
        with (OUT / "job-intent.json").open("x") as stream:
            json.dump({"projectId": pid, "revisionId": rid, "startIntent": True}, stream)
            stream.flush()
            os.fsync(stream.fileno())
        job = http_json(3000, "/api/v1/revisions/" + rid + "/jobs",
            {"kind": "generate-storyboard", "generationSelection": SELECTION,
             "pacingProfileId": PROFILE}, 202)
        require(job["revisionId"] == rid and job["kind"] == "generate-storyboard", "Job response differs")
        identity(job["jobId"])
        save(OUT / "job.json", job)
    else:
        require(OUT.is_dir() and not OUT.is_symlink() and (OUT / "project.json").is_file(),
                "No recorded project; inspect submission intent, do not resubmit")
    binding = r.read(OUT / "binding.json")
    require(binding["activationManifest"] == ACTIVATION_HASH and binding["profileId"] == PROFILE
            and binding["candidateImages"] == live.IMAGES and binding["selection"] == SELECTION,
            "Evidence binding differs")
    project = r.read(OUT / "project.json")
    pid, rid = identity(project["projectId"]), identity(project["revisionId"])
    if (OUT / "job.json").exists():
        job_id = identity(r.read(OUT / "job.json")["jobId"])
    else:
        # A lost response can commit a job; recover only its durable readback.
        require((OUT / "job-intent.json").is_file(), "No recorded job submission intent")
        current = http_json(3000, "/api/v1/revisions/" + rid)
        require(current["generation"] is not None, "No durable job found; do not resubmit")
        job_id = identity(current["generation"]["id"])
        save(OUT / "job.json", {"jobId": job_id, "revisionId": rid, "kind": "generate-storyboard"})
    print("Evidence directory:", OUT, flush=True)
    print("Project:", "http://127.0.0.1:3000/projects/" + pid, flush=True)
    print("Job:", job_id, flush=True)
    if (OUT / "outcome.json").exists():
        require(b.verify_manifest(OUT, None), "Existing evidence invalid")
        outcome = r.read(OUT / "outcome.json")
        print(json.dumps(outcome, indent=2), flush=True)
        require(outcome["passed"], "Existing generation did not pass; do not resubmit")
        return
    deadline = time.monotonic() + 7200
    last = None
    while True:
        job = http_json(3000, "/api/v1/jobs/" + job_id)
        require(job["id"] == job_id and job["projectId"] == pid and job["revisionId"] == rid
                and job["kind"] == "generate-storyboard", "Job identity differs")
        current = http_json(3000, "/api/v1/revisions/" + rid)
        require(current["generation"]["id"] == job_id and current["generationSelection"] == SELECTION
                and current["pacingProfileId"] == PROFILE, "Durable selection differs")
        value = checkpoint(db, rid, pid, job_id)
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
        require(time.monotonic() < deadline, "Monitor timeout; job remains on host, use monitor mode")
        time.sleep(20)
    # Capture terminal evidence before acceptance checks. No retries or approval.
    atomic("terminal-state.json", current)
    atomic("terminal-job.json", job)
    atomic("terminal-generation.json", value)
    report = {"task": "FP-059", "slice": "real-local-documentary", "commit": binding["commit"],
              "projectId": pid, "revisionId": rid, "jobId": job_id, "status": job["status"],
              "attempt": job["attempt"], "maxAttempts": job["maxAttempts"], "model": binding["model"],
              "profileId": PROFILE, "hostedGenerationAuthorized": False,
              "productionNewDraftCreated": True, "editorialApproval": False,
              "measuredAudioCertified": False, "fullAudiovisualQualification": False}
    failure = None
    try:
        require(boundary(state, before, result) == db, "Production boundary changed")
        require(model_identity() == binding["model"], "Local model identity changed")
        historical = r.historical(live.deployment.ORIGIN, binding["historicalIds"], ROOT / "data")
        require(b.digest_json(historical) == binding["historicalHash"], "Historical API changed")
        require(r.media_inventory(ROOT / "data") == state["media"], "Media changed unexpectedly")
        report["historicalDataVerified"] = True
        require(job["status"] == "completed" and job["progress"] == 100
                and current["revision"]["status"] == "draft", "Real generation did not complete")
        board = current["revision"]["storyboard"]
        documentary = value["documentary"]
        scenes = board["scenes"]
        sections = documentary["sections"]
        require(value["storyboard"] == board and len(scenes) == 64 and len(sections) == 8
                and round(sum(s["estimatedDurationSec"] for s in scenes), 1) == 900
                and documentary["pacingProfile"]["id"] == PROFILE
                and documentary["modelDigest"].removeprefix("sha256:") == binding["model"]["digest"]
                and "fp059-pacing-v1" in value["promptVersion"], "Final documentary provenance differs")
        require(len(value["script"]["segments"]) == len(scenes)
                and all(scene["id"] == segment["id"] and scene["narration"] == segment["narration"]
                        for scene, segment in zip(scenes, value["script"]["segments"])),
                "Script and storyboard differ")
        types = {}
        for scene in scenes:
            types[scene["type"]] = types.get(scene["type"], 0) + 1
        report.update(scenes=len(scenes), sections=len(sections), plannedDurationSec=900,
                      words=sum(s["words"] for s in sections), visualTypes=types,
                      promptVersion=value["promptVersion"])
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
    require(report["passed"], "Generation not accepted; review retained evidence without automatic retry")


if __name__ == "__main__":
    with (ROOT / "tmp/fp061-maintenance.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
