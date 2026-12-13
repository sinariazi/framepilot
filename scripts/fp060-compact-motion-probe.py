#!/usr/bin/env python3
"""Qualify compact local motion planning on the retained second live project.
No project/job mutations, new speech, caption generation, rendering or deployment.
"""
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "diagnostic", ROOT / "scripts/fp060-second-live-diagnostic.py")
d = importlib.util.module_from_spec(spec)
spec.loader.exec_module(d)
EVIDENCE = ROOT / "tmp/fp060-second-live-diagnostic-_fdmkz0x"

REPLAY = r"""
import assert from "node:assert/strict";
import { OllamaProvider } from "@framepilot/ai";
import { loadRuntimeConfig } from "@framepilot/runtime";
import { compileAudioTimeline } from "@framepilot/timeline";
import { COMPONENT_VERSION, validateNarratedManifest } from "@framepilot/video/contracts";
import { automaticallyChoreograph, planMeasuredChoreography } from "./src/measured-choreography.ts";

const config = loadRuntimeConfig();
const url = new URL(config.ollamaBaseUrl);
assert.equal(url.origin, "http://host.docker.internal:11434");
assert.equal(config.ollamaAccess.allowRemote, false);
assert.equal(config.ollamaModel, "gemma4:12b");
assert.equal(config.inferenceConcurrency, 1);
const provider = new OllamaProvider({
  baseUrl: config.ollamaBaseUrl, access: config.ollamaAccess,
  model: config.ollamaModel, timeoutMs: 240000,
});
const signal = AbortSignal.timeout(1000000);
const board = data.revision.storyboard;
const measured = data.workflow.generation_result.automaticMeasuredNarration;
const sources = board.scenes.map((scene, i) => {
  const row = data.checkpoints.find(r => r.scene_id === scene.id);
  const asset = row.speech.asset;
  const accepted = measured.finalSpeech.find(r => r.sceneId === scene.id);
  assert.equal(accepted.assetId, asset.id);
  assert.equal(accepted.audioSha256, asset.sha256);
  assert.equal(accepted.durationMs, asset.durationMs);
  assert.equal(row.captions.audioAssetId, asset.id);
  assert.equal(row.captions.audioSha256, asset.sha256);
  assert.equal(row.captions.narrationHash, row.speech.narrationHash);
  return {sceneId: scene.id, asset, captions: row.captions.cues,
          pauseAfterMs: i === board.scenes.length - 1 ? 0 : 250};
});
const manifest = validateNarratedManifest(compileAudioTimeline(
  board, data.workflow.theme, sources, {
    manifestId: "offline-diagnostic-manifest", projectId: data.projectId,
    revisionId: data.revision.id, componentVersion: COMPONENT_VERSION, seed: 42,
  }), "burned-in");
assert.equal(manifest.durationInFrames, 1750);
assert.equal(measured.finalFrames, manifest.durationInFrames);
const selected = manifest.scenes.filter(automaticallyChoreograph).map(e => e.scene.id);
assert.deepEqual(selected, ["health_checks", "rerouting_traffic"]);
const attempts = [];
const scenes = [];
let next = manifest;
let failure = null;
for (const sceneId of selected) {
  let count = 0;
  console.error(JSON.stringify({event: "motion.scene.start", sceneId}));
  const compact = {
    async generate(request) {
      signal.throwIfAborted();
      count++;
      assert.ok(count <= 2 && attempts.length < 4, "Local request limit exceeded");
      const entry = {
        sceneId, attempt: count, originalThink: request.think,
        originalContextTokens: request.contextTokens, originalMaxTokens: request.maxTokens,
        think: false, contextTokens: 8192, maxTokens: count === 1 ? 1024 : 1536,
        timeoutMs: 240000,
      };
      attempts.push(entry);
      const started = performance.now();
      console.error(JSON.stringify({event: "motion.request.start", ...entry}));
      try {
        const result = await provider.generate({
          ...request, model: config.ollamaModel, signal, think: false,
          contextTokens: entry.contextTokens, maxTokens: entry.maxTokens,
          timeoutMs: entry.timeoutMs, maxAttempts: 1, keepAlive: 0,
        });
        assert.equal(result.model, config.ollamaModel);
        entry.metrics = result.metrics;
        entry.outcome = "response-validated";
        return result;
      } catch (error) {
        entry.outcome = "failed";
        entry.code = error.code ?? null;
        entry.completionReason = error.completionReason ?? null;
        throw error;
      } finally {
        entry.elapsedMs = Math.round(performance.now() - started);
        console.error(JSON.stringify({event: "motion.request.end", ...entry}));
      }
    },
  };
  try {
    const bound = await planMeasuredChoreography(compact, next, signal, sceneId);
    const resolved = bound.scenes.find(e => e.scene.id === sceneId);
    assert.ok(resolved.choreography?.objectAnimation, "Missing compiled choreography");
    assert.deepEqual(bound.scenes.map(e => e.scene), manifest.scenes.map(e => e.scene));
    assert.deepEqual(bound.assets, manifest.assets);
    assert.equal(bound.durationInFrames, manifest.durationInFrames);
    next = validateNarratedManifest(bound, "burned-in");
    scenes.push({sceneId, passed: true, requestCount: count, choreography: resolved.choreography,
                 architectureArtwork: resolved.architectureArtwork ?? null});
    console.error(JSON.stringify({event: "motion.scene.passed", sceneId, requestCount: count}));
  } catch (error) {
    failure = {sceneId, name: error.name, code: error.code ?? null,
               message: String(error.message).slice(0, 1000)};
    scenes.push({sceneId, passed: false, requestCount: count, error: failure});
    console.error(JSON.stringify({event: "motion.scene.failed", ...failure}));
    // Do not continue after a timeout with a potentially outstanding request.
    break;
  }
}
console.log(JSON.stringify({
  passed: failure === null && scenes.length === selected.length,
  policy: "compact-motion-live-probe-v1",
  model: config.ollamaModel, configuredTimeoutMs: config.inferenceTimeoutMs,
  targetDurationSec: 60, measuredDurationSec: manifest.durationInFrames / manifest.format.fps,
  selected, scenes, attempts, failure, manifest: next,
}, null, 2));
"""


def idle():
    count = d.run("docker", "exec", "framepilot-db-1", "psql", "-X", "-qAt",
                  "-v", "ON_ERROR_STOP=1", "-U", "framepilot", "-d", "framepilot",
                  "-c", "SELECT count(*) FROM jobs WHERE queue_managed AND status IN ('queued','running')")
    d.require(count == "0", "Production queue must be idle")


def main():
    d.require(sys.argv[1:] == ["--local-motion-only"], "Explicit local-motion-only option required")
    d.require(d.run("docker", "context", "show") == "desktop-linux"
              and not os.environ.get("DOCKER_HOST") and not os.environ.get("DOCKER_CONTEXT"),
              "Expected local Docker Desktop")
    before = d.runtime()
    idle()
    retained = json.loads((EVIDENCE / "project.json").read_text())
    d.require(d.snapshot() == retained, "Original failed project changed")
    d.require(retained["projectId"] == d.PROJECT
              and retained["revision"]["id"] == "8fc0020e-febc-4779-b310-c91f3a380a43"
              and retained["revision"]["status"] == "approved"
              and len(retained["jobs"]) == 2
              and [j["status"] for j in retained["jobs"]] == ["completed", "failed"]
              and all(retained["workflow"][k] is None for k in ("manifest_id", "render_job_id", "export_id")),
              "Unexpected original project state")
    target = Path(tempfile.mkdtemp(prefix="fp060-compact-motion-", dir=ROOT / "tmp"))
    print("Evidence:", target, flush=True)
    program = "const data = " + json.dumps(retained, ensure_ascii=True) + ";\n" + REPLAY
    report_path = target / "motion-result.json"
    try:
        # Exact already running image and configuration. No source overrides
        # or files copied to the container; the probe is evaluated via stdin.
        with report_path.open("w") as stream:
            proc = subprocess.run(
                ["docker", "exec", "-i", "-w", "/app/apps/worker", "framepilot-worker-1",
                 "node", "--import", "tsx", "--input-type=module"],
                input=program, text=True, stdout=stream, timeout=1050)
        d.require(proc.returncode == 0, "Motion probe process failed; inspect terminal error")
        result = json.loads(report_path.read_text())
        d.require(len(result["attempts"]) <= 4, "Request limit exceeded")
        summary = {k:v for k,v in result.items() if k != "manifest"}
        print(json.dumps(summary, indent=2), flush=True)
    finally:
        d.require(d.runtime() == before and d.snapshot() == retained,
                  "Runtime or original project changed")
        idle()
        print("Original project and media checkpoints: PRESERVED", flush=True)
        print("Database writes, new rendering, deployment requested: NONE", flush=True)
        print("Evidence:", target, flush=True)
    d.require(result["passed"], "Motion planning did not qualify; retain evidence, do not retry entire project")


if __name__ == "__main__":
    main()
