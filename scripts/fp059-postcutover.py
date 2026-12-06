#!/usr/bin/env python3
"""Read-only post-FP-061 production boundary for private FP-059 qualification."""
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "cutover", ROOT / "scripts/fp061-controlled-cutover.py")
cutover = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cutover)
b, ready, binding = cutover.b, cutover.ready, cutover.binding
run, require, save, r, old = b.run, b.require, b.save, b.r, b.old

CUTOVER = ROOT / "tmp/fp061-cutover-028690hw"
CUTOVER_HASH = "8f1bcaf1b5633b1eb32aaae2100928c5d17c50957c0a5041432042877325510d"
LIVE = ROOT / "tmp/fp061-live-wfxktdq1"
LIVE_HASH = "c70900019fcc175ecf0f56e55f55cbd9b5f845913ed0a0697dc718cef0881cc5"


def accepted_evidence():
    require(len(b.verify_manifest(CUTOVER, CUTOVER_HASH)) == 8,
            "Cutover evidence inventory differs")
    require(len(b.verify_manifest(LIVE, LIVE_HASH)) == 19,
            "Live evidence inventory differs")
    deployment = r.read(CUTOVER / "outcome.json")
    live = r.read(LIVE / "outcome.json")
    require(deployment["passed"] and deployment["productionDeploymentAccepted"]
            and live["passed"] and live["authorizationConsumed"]
            and live["productionUnchanged"] and not live["productionHostedGenerationEnabled"]
            and not live["editorialApproval"] and live["candidateImages"] == ready.IMAGES,
            "Prior technical acceptance differs")
    require((LIVE / "production-before.json").read_bytes()
            == (LIVE / "production-after.json").read_bytes(),
            "Accepted production fingerprints differ")
    return r.read(CUTOVER / "observed-state.json"), r.read(CUTOVER / "production-after.json")


def production_fingerprint(observed, deployed):
    """Fingerprint current active and retained databases, not the old schema-12 baseline."""
    state = {}
    for service, image in ready.IMAGES.items():
        cid = old.service_id(service)
        obj = old.verify_service(cid, service, image)
        env = old.environment(obj)
        old.safe_runtime(obj, service)
        require(cid == observed[service]["id"] and obj["State"]["Running"]
                and env.get("FRAMEPILOT_ENABLE_HOSTED_GENERATION", "0") == "0"
                and not env.get("AI_GATEWAY_API_KEY")
                and env.get("FRAMEPILOT_ALLOW_REMOTE_OLLAMA", "0") == "0",
                "Production runtime boundary differs")
        state[service] = {"id": cid, "image": image,
                          "started": obj["State"]["StartedAt"],
                          "mounts": old.old_cutover.mounts(obj)}
    cid = deployed["databaseContainer"]
    db = old.verify_service(cid, "db", old.pre.POSTGRES)
    require(old.service_id("db") == cid and db["State"]["Running"]
            and db["State"]["Health"]["Status"] == "healthy",
            "Production DB differs")
    state["db"] = {"id": cid, "image": db["Image"],
                   "started": db["State"]["StartedAt"],
                   "mounts": old.old_cutover.mounts(db)}
    state["oids"] = json.loads(cutover.db_sql(cid, "postgres",
        "SELECT json_object_agg(datname,oid::int) FROM pg_database WHERE datname IN "
        "('framepilot','fp061_previous','fp061_shadow','fp061_migrated')"))
    require(state["oids"] == observed["databaseOids"], "Production database identities changed")
    r.idle(cid, "framepilot")
    old.pre.check_reservations(cid, "framepilot")
    state["active"] = cutover.data(cid, "framepilot")
    state["retained"] = cutover.data(cid, "fp061_previous")
    require(state["retained"] == deployed["retainedOriginalDatabase"]
            and [x["version"] for x in state["active"]["ledger"]] == list(range(1, 18))
            and [x["version"] for x in state["retained"]["ledger"]] == list(range(1, 13)),
            "Database history differs")
    state["media"] = r.media_inventory(ROOT / "data")
    state["configuration"] = r.digest(ROOT / ".env")
    state["models"] = {p: r.digest(ROOT / p) for p in r.MODELS}
    require(state["configuration"] == deployed["configuration"]
            and state["models"] == deployed["models"], "Production configuration/models changed")
    return state
