import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  APPROVED_LOCAL_MODEL,
  AUTHORED_CACHE_DIRECTOR_VERSION,
  CreativeBriefSchema,
  ScriptSchema,
  StoryboardSchema,
  VideoManifestSchema,
  compileBoundExecution,
} from "@framepilot/schemas";
import { inspectPcmWav, reconcileCaptionRecord } from "@framepilot/media";
const sha = (data: Uint8Array | string) =>
  createHash("sha256").update(data).digest("hex");

// Private evidence verification only: never convert this into editorial approval.
export async function fullMechanismRenderSource(source: string, bytes: Buffer) {
  const read = async (name: string) =>
    JSON.parse(await readFile(join(source, name), "utf8"));
  const outcome = await read("outcome.json");
  assert.equal(outcome.scope, "retained-mechanism-full-video-preparation");
  assert.equal(outcome.passed, true);
  assert.equal(outcome.preparedManifestSha256, sha(bytes));
  for (const key of [
    "rendered",
    "productionMutation",
    "manualCreativeEdits",
    "editorialApproval",
    "publicationAllowed",
  ])
    assert.equal(outcome[key], false);
  assert.equal(outcome.scriptRequests, 0);
  assert.equal(outcome.authoredDirectorRequests, 0);
  const reusedAllMedia = outcome.reusedAllMedia === true;
  assert.equal(outcome.speechRequests, reusedAllMedia ? 0 : 5);
  assert.equal(outcome.whisperRequests, reusedAllMedia ? 0 : 5);
  assert.equal(outcome.reusedSpeech, reusedAllMedia ? 6 : 1);
  assert.equal(outcome.reusedCaptions, reusedAllMedia ? 6 : 1);
  assert.equal(outcome.frozenPlanUnchanged, true);
  const manifest = VideoManifestSchema.parse(
    JSON.parse(bytes.toString("utf8")),
  );
  const prior = VideoManifestSchema.parse(await read("source-manifest.json"));
  const board = StoryboardSchema.parse(await read("storyboard.json"));
  assert.equal(manifest.scenes.length, 6);
  assert.deepEqual(
    manifest.scenes.map((entry) => entry.scene),
    board.scenes,
  );
  assert.deepEqual(
    {
      ...manifest,
      scenes: manifest.scenes.map(
        ({ executionBinding, architectureArtwork, choreography, ...entry }) => {
          void executionBinding;
          void architectureArtwork;
          void choreography;
          return entry;
        },
      ),
    },
    prior,
  );
  const receipt = await read("source.json");
  assert.equal(receipt.manualCreativeEdits, false);
  if (reusedAllMedia) {
    const oldBytes = await readFile(
      join(source, "reused-measured-manifest.json"),
    );
    assert.equal(sha(oldBytes), receipt.reusedMeasuredManifestSha256);
    const old = VideoManifestSchema.parse(
      JSON.parse(oldBytes.toString("utf8")),
    );
    assert.deepEqual(old.assets, manifest.assets);
    const timing = (entry: (typeof manifest.scenes)[number]) => ({
      id: entry.scene.id,
      narration: entry.scene.narration,
      startFrame: entry.startFrame,
      durationInFrames: entry.durationInFrames,
      audioAssetId: entry.audioAssetId,
      audioDurationMs: entry.audioDurationMs,
      captions: entry.captions,
    });
    assert.deepEqual(old.scenes.map(timing), manifest.scenes.map(timing));
    assert.equal(outcome.conceptualScenes, 5);
  }
  const acceptedBytes = await readFile(join(source, "accepted-script.json"));
  const originalBytes = await readFile(join(source, "retained-manifest.json"));
  assert.equal(sha(acceptedBytes), receipt.acceptedScriptSha256);
  assert.equal(sha(originalBytes), receipt.retainedManifestSha256);
  const result = JSON.parse(acceptedBytes.toString("utf8"));
  assert.equal(result.model, APPROVED_LOCAL_MODEL);
  const script = ScriptSchema.parse(result.data);
  assert.deepEqual(
    board.scenes.map(({ id, narration }) => ({ id, narration })),
    script.segments.map(({ id, narration }) => ({ id, narration })),
  );
  const brief = CreativeBriefSchema.parse(await read("brief.json"));
  const duration = manifest.durationInFrames / manifest.format.fps;
  assert.equal(duration, outcome.durationSec);
  assert.ok(
    Math.abs(duration - brief.targetDurationSec) <=
      Math.max(2, brief.targetDurationSec * 0.1),
  );
  assert.equal(
    manifest.scenes.filter((entry) => entry.executionBinding).length,
    1,
  );
  const original = VideoManifestSchema.parse(
    JSON.parse(originalBytes.toString("utf8")),
  );
  assert.equal(original.scenes.length, 1);
  const frozen = original.scenes[0]!;
  const entry = manifest.scenes.find(
    (item) => item.scene.id === frozen.scene.id,
  )!;
  assert.ok(entry?.executionBinding && frozen.executionBinding);
  assert.equal(
    entry.executionBinding.promptVersion,
    AUTHORED_CACHE_DIRECTOR_VERSION,
  );
  assert.deepEqual(
    { ...entry.scene, estimatedDurationSec: frozen.scene.estimatedDurationSec },
    frozen.scene,
  );
  assert.equal(entry.durationInFrames, frozen.durationInFrames);
  assert.deepEqual(entry.captions, frozen.captions);
  assert.equal(entry.audioAssetId, frozen.audioAssetId);
  assert.deepEqual(entry.executionBinding.plan, frozen.executionBinding.plan);
  assert.deepEqual(
    compileBoundExecution(manifest, entry, entry.executionBinding).compiled
      .events,
    compileBoundExecution(original, frozen, frozen.executionBinding).compiled
      .events,
  );
  const audio: { id: string; wav: Uint8Array }[] = [];
  let correctedCues = 0;
  for (const [index, item] of manifest.scenes.entries()) {
    if (item.scene.id !== frozen.scene.id) {
      assert.ok(item.choreography);
      if (outcome.conceptualScenes === 5) {
        assert.ok(
          item.scene.type === "diagram" &&
            item.scene.visualIntent === "conceptual-v1",
        );
        assert.equal(item.choreography.continuity, undefined);
        assert.ok(
          item.choreography.objectAnimation.plan.events.every(
            (event) => event.type === "highlight",
          ),
        );
      }
    }
    assert.ok(item.architectureArtwork);
    const asset = manifest.assets.find((a) => a.id === item.audioAssetId);
    assert.ok(asset?.kind === "audio" && asset.mimeType === "audio/wav");
    const wav = await readFile(join(source, "audio", asset.id + ".wav"));
    assert.equal(sha(wav), asset.sha256);
    assert.equal(wav.length, asset.sizeBytes);
    const pcm = inspectPcmWav(wav);
    assert.equal(pcm.durationMs, asset.durationMs);
    assert.ok(pcm.sampleRate === 24000 && pcm.peak > 0);
    if (item.scene.id === frozen.scene.id)
      assert.equal(sha(wav), receipt.retainedAudioSha256);
    const speech = await read("media-" + (index + 1) + "-speech.json");
    const narrationHash = sha(item.scene.narration);
    assert.equal(speech.sceneId, item.scene.id);
    assert.equal(speech.narrationHash, narrationHash);
    assert.equal(speech.provider, "kokoro-onnx-v1.0");
    assert.equal(speech.language, "en-us");
    assert.deepEqual(speech.asset, asset);
    const stored = await read("media-" + (index + 1) + "-reconciliation.json");
    const recomputed = reconcileCaptionRecord(stored.raw, {
      sceneId: item.scene.id,
      narrationHash,
      language: "en-us",
      asset,
      transcript: item.scene.narration,
    });
    assert.deepEqual(stored, recomputed);
    assert.deepEqual(item.captions, recomputed.corrected.cues);
    correctedCues += recomputed.changes.length;
    audio.push({ id: asset.id, wav });
  }
  assert.equal(new Set(audio.map((item) => item.id)).size, 6);
  return {
    manifest,
    audio,
    metadata: {
      scope: "retained-mechanism-full-video-render",
      acceptedScriptSha256: sha(acceptedBytes),
      retainedManifestSha256: sha(originalBytes),
      retainedAudioSha256: receipt.retainedAudioSha256,
      scenes: 6,
      fullScriptAccepted: true,
      fullStoryboardApproved: false,
      measuredDurationVerified: true,
      correctedCues,
      preparationStoryboardRequests: outcome.storyboardRequests,
      preparationMotionRequests: outcome.motionRequests,
      preparationSpeechRequests: outcome.speechRequests,
      preparationWhisperRequests: outcome.whisperRequests,
      ...(reusedAllMedia
        ? {
            reusedAllMedia: true,
            reusedMeasuredManifestSha256: receipt.reusedMeasuredManifestSha256,
            conceptualScenes: 5,
          }
        : {}),
      captionAccuracy: "SCRIPT_RECONCILED_REVIEW_REQUIRED",
    },
  };
}
