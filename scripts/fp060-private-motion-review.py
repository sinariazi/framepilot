#!/usr/bin/env python3
"""Render the existing qualified motion probe privately, without production writes."""
import hashlib
import importlib.util
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import uuid
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "diagnostic", ROOT / "scripts/fp060-second-live-diagnostic.py")
d = importlib.util.module_from_spec(spec)
spec.loader.exec_module(d)
DIAGNOSTIC = ROOT / "tmp/fp060-second-live-diagnostic-_fdmkz0x"
PROBE = ROOT / "tmp/fp060-compact-motion-gvhlach6/motion-result.json"
WORKER = d.IMAGES["worker"]

RENDER = r"""
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { bindArchitectureArtwork, bindChoreography } from "@framepilot/schemas";
import { compileAudioTimeline } from "@framepilot/timeline";
import { COMPONENT_VERSION, validateNarratedManifest } from "@framepilot/video/contracts";
import { manifestHash } from "@framepilot/storage";
import { loadRuntimeConfig } from "@framepilot/runtime";
import { LocalAssetStore } from "@framepilot/media";
import { automaticallyChoreograph } from "./src/measured-choreography.ts";
import { verifyExport } from "./src/export-artifacts.ts";
import { renderNarrated } from "../cli/src/narrated-render.ts";

const original = JSON.parse(await readFile("/evidence/project.json", "utf8"));
const probe = JSON.parse(await readFile("/evidence/motion-result.json", "utf8"));
const manifest = validateNarratedManifest(probe.manifest, "burned-in");
assert.equal(probe.passed, true);
assert.equal(probe.model, "gemma4:12b");
assert.equal(probe.failure, null);
assert.equal(probe.attempts.length, 2);
assert.equal(manifest.projectId, original.projectId);
assert.equal(manifest.revisionId, original.revision.id);
assert.equal(manifest.durationInFrames, 1750);
assert.deepEqual(manifest.format, { width: 1920, height: 1080, fps: 30 });
const config = loadRuntimeConfig();
assert.equal(config.dataDir, "/app/data");
assert.equal(config.renderConcurrency, 1);
const store = await LocalAssetStore.create(config.dataDir);
const sources = [];
for (const [i, scene] of original.revision.storyboard.scenes.entries()) {
  const row = original.checkpoints.find(r => r.scene_id === scene.id);
  const asset = row.speech.asset;
  const loaded = await store.read(asset.id);
  assert.deepEqual(loaded.asset, asset);
  assert.equal(row.captions.audioAssetId, asset.id);
  assert.equal(row.captions.audioSha256, asset.sha256);
  assert.equal(row.captions.audioDurationMs, asset.durationMs);
  assert.equal(row.captions.narrationHash, row.speech.narrationHash);
  sources.push({sceneId: scene.id, asset, captions: row.captions.cues,
                pauseAfterMs: i === original.checkpoints.length - 1 ? 0 : 250});
}
assert.equal(sources.length, 6);
let reconstructed = validateNarratedManifest(compileAudioTimeline(
  original.revision.storyboard, original.workflow.theme, sources, {
    manifestId: manifest.id, projectId: original.projectId,
    revisionId: original.revision.id, componentVersion: COMPONENT_VERSION, seed: 42,
  }), "burned-in");
const selected = reconstructed.scenes.filter(automaticallyChoreograph).map(e => e.scene.id);
assert.deepEqual(selected, ["health_checks", "rerouting_traffic"]);
assert.deepEqual(probe.selected, selected);
for (const sceneId of selected) {
  const saved = probe.scenes.find(s => s.sceneId === sceneId);
  assert.equal(saved.passed, true);
  assert.equal(saved.requestCount, 1);
  assert.equal(saved.choreography.origin, "ai");
  assert.equal(saved.choreography.model, "gemma4:12b");
  if (saved.architectureArtwork)
    reconstructed = bindArchitectureArtwork(reconstructed, sceneId, 2);
  reconstructed = bindChoreography(reconstructed, sceneId, {cues: saved.choreography.cues}, {
    origin: "ai", model: saved.choreography.model,
    promptVersion: saved.choreography.promptVersion,
  });
}
assert.deepEqual(reconstructed, manifest);
assert.equal(manifest.durationInFrames, original.workflow.generation_result.automaticMeasuredNarration.finalFrames);
const run = process.env.FP060_REVIEW_RUN;
assert.match(run, /^[a-f0-9-]{36}$/);
const input = JSON.stringify(manifest, null, 2) + "\n";
const hash = createHash("sha256").update(input).digest("hex");
const directory = "/app/data/cli/" + run;
await mkdir(directory + "/audio-manifests", {recursive: true, mode: 0o700});
await writeFile(directory + "/audio-manifests/" + hash + ".json", input, {flag: "wx", mode: 0o600});
console.log("Original storyboard, six verified WAVs, captions and both compiled motion plans: MATCH");
await renderNarrated([run, hash, "--burned-in", "--approve"], {
  id: manifest.id, projectId: manifest.projectId, revisionId: manifest.revisionId,
});
const output = directory + "/narrated-exports/" + hash + "-burned-in";
const verified = await verifyExport(output, manifest, manifestHash(manifest), config, AbortSignal.timeout(120000));
await writeFile("/app/data/preview-report.json", JSON.stringify({
  passed: true, privateReviewOnly: true, productionPublished: false,
  sourceProjectId: manifest.projectId, sourceRevisionId: manifest.revisionId,
  durationSec: manifest.durationInFrames / manifest.format.fps,
  frames: manifest.durationInFrames, originalSpeechAssets: 6, reusedMotionPlans: 2,
  newInferenceRequests: 0, newSpeechRequests: 0, newCaptionRequests: 0,
  editorialApproval: false, outputRelativePath: output.slice("/app/data/".length),
  verified,
}, null, 2) + "\n", {flag: "wx", mode: 0o600});
"""


def idle():
    d.require(d.run("docker", "exec", "framepilot-db-1", "psql", "-X", "-qAt",
                   "-v", "ON_ERROR_STOP=1", "-U", "framepilot", "-d", "framepilot",
                   "-c", "SELECT count(*) FROM jobs WHERE queue_managed AND status IN ('queued','running')") == "0",
              "Production queue must be idle")


def read_regular(path, max_bytes):
    info = path.lstat()
    d.require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1
              and path.resolve() == path and 0 < info.st_size <= max_bytes,
              "Unsafe or unexpectedly large review input: " + path.name)
    raw = path.read_bytes()
    after = path.lstat()
    fields = ("st_dev", "st_ino", "st_mode", "st_nlink", "st_size", "st_mtime_ns", "st_ctime_ns")
    d.require(len(raw) == info.st_size and all(getattr(info, key) == getattr(after, key) for key in fields),
              "Review input changed")
    return raw


def main():
    d.require(sys.argv[1:] == ["--private-review-only"], "Explicit private-review-only option required")
    d.require(d.run("docker", "context", "show") == "desktop-linux"
              and not os.environ.get("DOCKER_HOST") and not os.environ.get("DOCKER_CONTEXT"),
              "Expected local Docker Desktop")
    before = d.runtime()
    idle()
    d.require(shutil.disk_usage(ROOT).free >= 10 * 1024**3, "At least 10 GiB free disk required for review")
    d.require(len(d.run("ollama", "ps").splitlines()) == 1, "Unload any idle Ollama model before rendering")
    retained = json.loads((DIAGNOSTIC / "project.json").read_text())
    d.require(d.snapshot() == retained, "Original failed project changed")
    probe = json.loads(PROBE.read_text())
    d.require(probe["passed"] and probe["model"] == "gemma4:12b"
              and len(probe["attempts"]) == 2 and probe["failure"] is None,
              "Compact motion probe not qualified")
    target = Path(tempfile.mkdtemp(prefix="fp060-private-motion-review-", dir=ROOT / "tmp"))
    print("Evidence:", target, flush=True)
    inputs, data = target / "input", target / "data"
    inputs.mkdir()
    data.mkdir()
    (data / "assets").mkdir()
    shutil.copyfile(DIAGNOSTIC / "project.json", inputs / "project.json")
    shutil.copyfile(PROBE, inputs / "motion-result.json")
    # The current deployed image predates the stable catalog path. Provision
    # the exact retained catalog and expose it read-only at that image's
    # legacy location, without overriding its code or mounting the host tmp.
    provision = subprocess.check_output(
        [sys.executable, "-B", str(ROOT / "scripts/framepilot-provision-standard-architecture.py"),
         "--provision-private"], text=True, timeout=300)
    catalog = json.loads(provision)
    stable = ROOT / "local-assets" / "standard-architecture-v1"
    d.require(catalog["passed"] and Path(catalog["catalog"]) == stable
              and not catalog["rightsApproval"] and not catalog["publicationAllowed"],
              "Unexpected private catalog receipt")
    (target / "catalog-provision.json").write_text(provision)
    print("Pinned architecture catalog verified:", catalog["assetCount"], "assets", flush=True)
    concepts = sorted({node["assetId"] for scene in probe["scenes"]
                       for node in (scene.get("architectureArtwork") or {}).get("nodes", [])})
    d.require(bool(concepts), "Missing retained architecture concept roster")
    staging = target / "artwork-preflight"
    staging.mkdir()
    receipt = json.loads(subprocess.check_output(
        [sys.executable, "-B", str(ROOT / "scripts/framepilot-stage-architecture.py"),
         str(staging), json.dumps(concepts)], text=True, timeout=120))
    d.require(receipt["catalogSha256"] == catalog["catalogSha256"]
              and not receipt["publicationAllowed"]
              and sorted(a["concept"] for a in receipt["assets"]) == concepts,
              "Stable catalog staging failed")
    (target / "artwork-preflight.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print("Stable-path source artwork preflight: PASSED", flush=True)
    fingerprints = {}
    for row in retained["checkpoints"]:
        asset = row["speech"]["asset"]
        asset_id = asset["id"]
        d.require(re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", asset_id)
                  and asset["kind"] == "audio" and asset["mimeType"] == "audio/wav",
                  "Unexpected audio asset")
        source = ROOT / "data/assets" / asset_id
        dest = data / "assets" / asset_id
        dest.mkdir()
        metadata = read_regular(source / "asset.json", 16384)
        raw = read_regular(source / "content.wav", 64 * 1024**2)
        sha = hashlib.sha256(raw).hexdigest()
        d.require(json.loads(metadata) == asset and sha == asset["sha256"]
                  and len(raw) == asset["sizeBytes"], "Original WAV binding differs")
        (dest / "asset.json").write_bytes(metadata)
        (dest / "content.wav").write_bytes(raw)
        fingerprints[asset_id] = sha
    d.require(len(fingerprints) == 6, "Expected exactly six narration assets")
    run_id = str(uuid.uuid4())
    name = "fp060-private-motion-review-" + run_id
    command = ["docker", "run", "--rm", "-i", "--name", name,
               "--label", "framepilot.private-motion-review=" + run_id,
               "--pull=never", "--network", "none", "--workdir", "/app/apps/worker",
               "--mount", "type=bind,src=" + str(inputs) + ",dst=/evidence,readonly",
               "--mount", "type=bind,src=" + str(data) + ",dst=/app/data",
               "--mount", "type=bind,src=" + str(stable) + ",dst=/app/tmp/fp060-official-assets-3ck8o2xe,readonly",
               "--env", "FRAMEPILOT_DATA_DIR=/app/data",
               "--env", "FRAMEPILOT_RENDER_CONCURRENCY=1",
               "--env", "FRAMEPILOT_ALLOW_REMOTE_OLLAMA=0",
               "--env", "FP060_REVIEW_RUN=" + run_id,
               "--entrypoint", "node", WORKER, "--import", "tsx", "--input-type=module"]
    try:
        # Only copied assets and review files are mounted. No DB, models, keys,
        # production directory or network is accessible from the renderer.
        with (target / "render.log").open("w") as log:
            proc = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=log,
                                    stderr=subprocess.STDOUT, text=True)
            print("Rendering retained 1750-frame timeline; log:", target / "render.log", flush=True)
            try:
                proc.communicate(RENDER, timeout=3600)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.communicate()
                raise RuntimeError("Private review render exceeded bounded timeout")
        if proc.returncode != 0:
            with (target / "render.log").open("rb") as stream:
                stream.seek(max(0, (target / "render.log").stat().st_size - 12000))
                print(stream.read().decode("utf-8", errors="replace"), flush=True)
        d.require(proc.returncode == 0, "Review render failed; inspect render.log")
        report = json.loads((data / "preview-report.json").read_text())
        d.require(report["passed"] and report["frames"] == 1750
                  and report["privateReviewOnly"] and not report["productionPublished"],
                  "Private review receipt differs")
        output = (data / report["outputRelativePath"]).resolve()
        d.require(output.is_relative_to(data) and (output / "video.mp4").is_file(), "Missing private output")
        print(json.dumps(report, indent=2), flush=True)
        print("Private review files:", output, flush=True)
        subprocess.run(["open", str(output)], check=False)
    finally:
        remaining = subprocess.run(["docker", "container", "inspect", name],
                                   capture_output=True, text=True)
        if remaining.returncode == 0:
            obj = json.loads(remaining.stdout)[0]
            d.require(obj["Config"]["Labels"]["framepilot.private-motion-review"] == run_id,
                      "Review container identity changed; refusing cleanup")
            subprocess.run(["docker", "rm", "-f", name], check=True)
        d.require(d.runtime() == before and d.snapshot() == retained,
                  "Original runtime or project changed")
        idle()
        print("Original project and running containers: PRESERVED", flush=True)
        print("Evidence:", target, flush=True)


if __name__ == "__main__":
    main()
