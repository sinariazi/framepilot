#!/usr/bin/env python3
"""Read-only evidence for the second real automatic FP-060 run; no inference."""
import json
import os
import subprocess
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
PROJECT = "1cef8f78-ff48-4b36-8d36-93cf501cdf0f"
IMAGES = {
    "studio": "sha256:85699dab8c3c918cd15df1fe4b5feafd4da4645fec8d6581dd8de218e68b11f5",
    "worker": "sha256:64a9d5048c196ee05629eca9972748f3152a2b8332b4ca8e0adead4c66c03be8",
    "db": "sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a",
}
REPLAY = r"""
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  architectureArtworkForDiagram, requiresArchitectureArtwork,
} from "@framepilot/schemas";
import { compileAudioTimeline } from "@framepilot/timeline";
import { COMPONENT_VERSION, validateNarratedManifest } from "@framepilot/video/contracts";
import {
  automaticallyChoreograph, planMeasuredChoreography,
} from "./src/measured-choreography.ts";
const data = JSON.parse(readFileSync("/evidence/project.json", "utf8"));
const board = data.revision.storyboard;
const rows = data.checkpoints;
const report = { scenes: [], providerRequests: 0 };
globalThis.fetch = async () => { throw Error("Network forbidden"); };
try {
  assert.equal(rows.length, board.scenes.length);
  const sources = board.scenes.map((scene, i) => {
    const row = rows.find(item => item.scene_id === scene.id);
    assert.ok(row?.speech?.asset && row?.captions?.cues?.length);
    assert.equal(row.speech.asset.sha256, row.captions.audioSha256);
    assert.equal(row.speech.asset.id, row.captions.audioAssetId);
    assert.equal(row.speech.asset.durationMs, row.captions.audioDurationMs);
    assert.equal(row.speech.narrationHash, row.captions.narrationHash);
    return {
      sceneId: scene.id, asset: row.speech.asset, captions: row.captions.cues,
      pauseAfterMs: i === board.scenes.length - 1 ? 0 : 250,
    };
  });
  const manifest = validateNarratedManifest(compileAudioTimeline(
    board, data.workflow.theme, sources, {
      manifestId: "offline-diagnostic-manifest", projectId: data.projectId,
      revisionId: data.revision.id, componentVersion: COMPONENT_VERSION, seed: 42,
    }
  ), "burned-in");
  report.durationInFrames = manifest.durationInFrames;
  const measured = data.workflow.generation_result?.automaticMeasuredNarration;
  report.preapprovalFrames = measured?.finalFrames ?? null;
  report.preapprovalMatchesTimeline = measured?.finalFrames === manifest.durationInFrames;
  report.preapprovalSpeechMatchesCheckpoints = Array.isArray(measured?.finalSpeech) &&
    measured.finalSpeech.length === rows.length &&
    measured.finalSpeech.every(s => rows.some(r =>
      r.scene_id === s.sceneId && r.speech?.asset?.id === s.assetId &&
      r.speech.asset.sha256 === s.audioSha256 &&
      r.speech.asset.durationMs === s.durationMs));
  report.durationSec = manifest.durationInFrames / manifest.format.fps;
  report.targetDurationSec = data.revision.brief.targetDurationSec;
  report.withinTarget = Math.abs(report.durationSec - report.targetDurationSec) <=
    Math.max(2, report.targetDurationSec * 0.1);
  for (const entry of manifest.scenes) {
    const scene = entry.scene;
    const selected = automaticallyChoreograph(entry);
    const item = { id: scene.id, type: scene.type, selected, audioDurationMs: entry.audioDurationMs };
    if (scene.type === "diagram" && "objectVersion" in scene.props) {
      item.nodes = scene.props.nodes.map(node => ({id: node.id, label: node.label, kind: node.kind}));
      item.animation = scene.props.animation;
      item.artworkRequired = requiresArchitectureArtwork(scene.props);
      item.artwork = architectureArtworkForDiagram(scene.props, 2) ?? null;
    }
    if (selected) {
      // Deliberately stop immediately BEFORE the model request.
      const sentinel = new Error("OFFLINE_PROVIDER_BOUNDARY");
      let reached = false;
      const stub = { async generate() { reached = true; throw sentinel; } };
      try {
        await planMeasuredChoreography(stub, manifest, new AbortController().signal, scene.id);
        item.preflight = "unexpected-completion";
      } catch (error) {
        item.preflight = reached && error === sentinel ? "provider-boundary-reached" : "failed";
        if (item.preflight === "failed") {
          item.error = { name: error.name, code: error.code, message: error.message };
        }
      }
    }
    report.scenes.push(item);
  }
  report.timelineVerified = true;
} catch (error) {
  report.timelineVerified = false;
  report.error = { name: error.name, code: error.code, message: error.message };
}
console.log(JSON.stringify(report, null, 2));
"""


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def run(*args, timeout=90):
    return subprocess.check_output(args, text=True, timeout=timeout).strip()


def save(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n")


def runtime():
    objects = json.loads(run("docker", "inspect", *(
        "framepilot-" + service + "-1" for service in IMAGES)))
    result = {}
    for service, obj in zip(IMAGES, objects):
        require(obj["Image"] == IMAGES[service] and obj["State"]["Running"],
                "Unexpected active runtime: " + service)
        result[service] = {"id": obj["Id"], "image": obj["Image"],
                           "startedAt": obj["State"]["StartedAt"]}
    return result


def snapshot():
    query = """
SELECT json_build_object(
 'projectId', p.id,
 'revision', (SELECT row_to_json(r) FROM
   (SELECT id,status,brief,storyboard FROM revisions WHERE project_id=p.id) r),
 'jobs', (SELECT coalesce(json_agg(row_to_json(j) ORDER BY j.created_at),'[]'::json)
   FROM (SELECT id,revision_id,kind,status,progress,attempt,max_attempts,error_code,
                created_at,updated_at,finished_at,
                input->'generationSelection' AS provider,
                input->'automaticPrivateExport' AS automatic
         FROM jobs WHERE project_id=p.id) j),
 'events', (SELECT coalesce(json_agg(row_to_json(e) ORDER BY e.id),'[]'::json)
   FROM (SELECT id,job_id,attempt,event,status,progress,error_code,created_at
         FROM job_events WHERE job_id IN (SELECT id FROM jobs WHERE project_id=p.id)) e),
 'workflow', (SELECT row_to_json(w) FROM
   (SELECT revision_id,generation_job_id,media_job_id,render_job_id,manifest_id,
           export_id,theme,generation_result FROM workflow_runs WHERE project_id=p.id) w),
 'checkpoints', (SELECT coalesce(json_agg(row_to_json(m) ORDER BY m.scene_id),'[]'::json)
   FROM (SELECT revision_id,scene_id,speech,captions FROM workflow_scene_media
         WHERE revision_id IN (SELECT id FROM revisions WHERE project_id=p.id)) m))
FROM projects p WHERE p.id='""" + PROJECT + """'
"""
    result = run("docker", "exec", "framepilot-db-1", "psql", "-X", "-qAt",
                 "-v", "ON_ERROR_STOP=1", "-U", "framepilot", "-d", "framepilot",
                 "-c", "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; " + query + "; COMMIT;")
    return json.loads(result)


def main():
    require(run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST") and not os.environ.get("DOCKER_CONTEXT"),
            "Expected local Docker Desktop")
    before = runtime()
    target = Path(tempfile.mkdtemp(prefix="fp060-second-live-diagnostic-", dir=ROOT / "tmp"))
    print("Evidence:", target, flush=True)
    data = snapshot()
    require(data["projectId"] == PROJECT and data["revision"]["status"] == "approved",
            "Unexpected project or revision")
    jobs = data["jobs"]
    require(len(jobs) == 2 and [j["kind"] for j in jobs] == ["generate-storyboard", "prepare-media"]
            and [j["status"] for j in jobs] == ["completed", "failed"]
            and all(j["automatic"] is True for j in jobs), "Unexpected job state")
    save(target / "project.json", data)
    save(target / "runtime.json", before)
    print("Jobs:", json.dumps(jobs, indent=2), flush=True)
    workflow = data["workflow"]
    generation = workflow["generation_result"] or {}
    measured = generation.get("automaticMeasuredNarration")
    if measured:
        print("Measured preapproval:", json.dumps({
            k: v for k, v in measured.items() if k not in ("originalScript", "originalStoryboard")
        }, indent=2), flush=True)
    else:
        print("Measured preapproval record: MISSING", flush=True)
    print("Publication pointers:", json.dumps({k: v for k,v in workflow.items()
          if k not in ("theme", "generation_result")}, indent=2), flush=True)
    print("Media checkpoints:", json.dumps([
        {"sceneId": row["scene_id"], "speech": row["speech"] is not None,
         "captions": row["captions"] is not None,
         "durationMs": (row["speech"] or {}).get("asset", {}).get("durationMs")}
        for row in data["checkpoints"]
    ], indent=2), flush=True)
    identities = {PROJECT, data["revision"]["id"], *(j["id"] for j in jobs)}
    logs = subprocess.run(["docker", "logs", "--since", jobs[0]["created_at"],
                           "framepilot-worker-1"], capture_output=True, text=True,
                          check=True, timeout=90)
    matched = []
    # Only structured events tied to the project. Never dump env or secrets.
    for line in (logs.stdout + "\n" + logs.stderr).splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if not isinstance(event, dict):
            continue
        if any(event.get(k) in identities for k in ("projectId", "revisionId", "jobId")
               if isinstance(event.get(k), str)):
            matched.append(event)
    save(target / "worker-events.json", matched)
    print("Project worker events:", json.dumps(matched, indent=2), flush=True)
    proc = subprocess.run(
        ["docker", "run", "--rm", "-i", "--pull=never", "--network", "none",
         "--memory", "1g", "--workdir", "/app/apps/worker",
         "--mount", "type=bind,src=" + str(target) + ",dst=/evidence,readonly",
         "--entrypoint", "node", IMAGES["worker"], "--import", "tsx", "--input-type=module"],
        input=REPLAY, capture_output=True, text=True, timeout=90)
    (target / "offline-replay.log").write_text(proc.stdout + "\n" + proc.stderr)
    print("Offline preflight:", proc.stdout, proc.stderr, flush=True)
    require(runtime() == before and snapshot() == data,
            "Production identity or project data changed during diagnostic")
    report = {
        "projectPreserved": True, "runtimeUnchanged": True,
        "offlineReplayProcessPassed": proc.returncode == 0,
        "newInferenceRequests": 0, "newRendering": 0, "databaseWrites": 0,
        "evidence": str(target),
    }
    save(target / "diagnostic-report.json", report)
    print(json.dumps(report, indent=2))
    print("Evidence:", target)
    require(proc.returncode == 0, "Offline replay could not execute; see retained log")


if __name__ == "__main__":
    main()
