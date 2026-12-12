// Run via stdin with the Worker directory as cwd, so that both the deployed
// image and the source checkout resolve the same package and relative imports.
// No DB connection, provider request, audio synthesis or rendering.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  architectureArtworkForDiagram,
  requiresArchitectureArtwork,
  bindArchitectureArtwork,
} from "@framepilot/schemas";
import { compileAudioTimeline } from "@framepilot/timeline";
import { COMPONENT_VERSION } from "@framepilot/video/contracts";
import { planMeasuredChoreography } from "./src/measured-choreography.ts";

const directory = process.env.FP060_EVIDENCE;
const mode = process.env.FP060_EXPECT;
assert.ok(directory);
assert.ok(mode === "deployed" || mode === "corrected");
const read = (name) => JSON.parse(readFileSync(directory + "/" + name, "utf8"));

const revisions = read("original-storyboard.json");
assert.equal(revisions.length, 1);
const revision = revisions[0];
assert.equal(revision.id, "ffa2856a-f557-4891-91f7-c2fff54e241b");
assert.equal(revision.status, "approved");
assert.equal(revision.brief.targetDurationSec, 60);
const board = revision.storyboard;
const checkpoints = read("media-checkpoints.json");
const theme = {
  schemaVersion: 1,
  id: "midnight",
  name: "Midnight",
  background: "#172033",
  foreground: "#F4F6FA",
  accent: "#A99BF8",
  font: "sans",
};
assert.equal(board.scenes.length, 6);
assert.equal(checkpoints.length, 6);
const sources = board.scenes.map((scene, i) => {
  const checkpoint = checkpoints.find((item) => item.scene_id === scene.id);
  assert.equal(checkpoint?.revision_id, revision.id);
  assert.ok(checkpoint?.speech?.asset);
  assert.ok(checkpoint?.captions?.cues.length);
  assert.equal(checkpoint.speech.asset.sha256, checkpoint.captions.audioSha256);
  assert.equal(checkpoint.speech.asset.id, checkpoint.captions.audioAssetId);
  assert.equal(
    checkpoint.speech.asset.durationMs,
    checkpoint.captions.audioDurationMs,
  );
  assert.equal(
    checkpoint.speech.narrationHash,
    checkpoint.captions.narrationHash,
  );
  return {
    sceneId: scene.id,
    asset: checkpoint.speech.asset,
    captions: checkpoint.captions.cues,
    pauseAfterMs: i === board.scenes.length - 1 ? 0 : 250,
  };
});
assert.equal(
  sources.reduce((sum, item) => sum + item.asset.durationMs, 0),
  41607,
);
const manifest = compileAudioTimeline(board, theme, sources, {
  manifestId: "offline-diagnostic-manifest",
  projectId: "514a3f3f-0621-495f-9c4c-b37596230c27",
  revisionId: revision.id,
  componentVersion: COMPONENT_VERSION,
  seed: 42,
});
assert.equal(manifest.durationInFrames, 1287);
const duration = manifest.durationInFrames / manifest.format.fps;
assert.ok(Math.abs(duration - 60) > 6);
const diagrams = manifest.scenes.filter(
  (entry) =>
    entry.scene.type === "diagram" && "objectVersion" in entry.scene.props,
);
assert.deepEqual(
  diagrams.map((entry) => entry.scene.id),
  ["health_checks", "failure_detection"],
);

let inferenceCalls = 0;
const forbiddenProvider = {
  async generate() {
    inferenceCalls++;
    throw new Error("Inference forbidden during diagnostic");
  },
};
globalThis.fetch = async () => {
  throw new Error("Network forbidden during diagnostic");
};

for (const entry of diagrams) {
  const props = entry.scene.props;
  assert.equal(requiresArchitectureArtwork(props), true);
  const artwork = architectureArtworkForDiagram(props, 2);
  console.log(
    JSON.stringify(
      {
        sceneId: entry.scene.id,
        labels: props.nodes.map((node) => node.label),
        artwork: artwork ?? null,
      },
      null,
      2,
    ),
  );
  if (mode === "deployed") {
    assert.equal(artwork, undefined);
  } else {
    assert.deepEqual(artwork, {
      version: 2,
      nodes: props.nodes.map((node) => ({
        nodeId: node.id,
        assetId: node.kind === "api" ? "generic:application" : "generic:server",
      })),
    });
  }
}
const before = structuredClone(manifest);
if (mode === "deployed") {
  await assert.rejects(
    planMeasuredChoreography(
      forbiddenProvider,
      manifest,
      new AbortController().signal,
    ),
    /Architecture artwork HOLD/,
  );
  console.log("Original choreography exception: REPRODUCED");
} else {
  let resolved = manifest;
  for (const entry of diagrams) {
    resolved = bindArchitectureArtwork(resolved, entry.scene.id, 2);
  }
  assert.deepEqual(
    resolved.scenes.map((entry) => entry.scene),
    before.scenes.map((entry) => entry.scene),
  );
  assert.deepEqual(resolved.assets, before.assets);
  assert.equal(resolved.durationInFrames, before.durationInFrames);
  console.log("Both original diagram artwork bindings: VERIFIED");
}
assert.deepEqual(manifest, before);
assert.equal(inferenceCalls, 0);
console.log(
  JSON.stringify(
    {
      mode,
      originalStoryAndAudioMetadataPreserved: true,
      measuredDurationSec: duration,
      targetDurationSec: 60,
      measuredDurationGatePassed: false,
      newInferenceCalls: inferenceCalls,
      offlineReplayPassed: true,
    },
    null,
    2,
  ),
);
