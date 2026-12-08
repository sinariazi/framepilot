import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  ChannelProfileV1Schema,
  VisualPlanningSourceV1Schema,
  compileChannelSceneArtifactV1,
  type Asset,
  type VideoFormat,
} from "@framepilot/schemas";
import { artifactHash } from "@framepilot/storage";

export const TECHNICAL_REPLAY = {
  wav: "c48c151a818a3e4ad8abcf8d1ea60de046d5b89346e5cfd95a9ea2409d455076",
  captions: "25e4db281928e73acd975ac9a194d107b47c4f342cb355c0c39406dd1b3b6ccb",
  plan: "17ccd639096f01f6e8dd826478436bb5a0d8d65e6dd4505e5c3d1902c2d53c03",
  video: "e010bb1cc8dcc51dec93bc1521a772bda28ceebd4070140d48dc815fd67e54bf",
  decodedAudio:
    "SHA256=7e4aee8920f5b14a294bbb9cbb964caa8cd44e833efa04ad2695434dfe90dd2f",
  frames: 452,
} as const;

export const replayHash = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

export function assertReplayBytes(bytes: Uint8Array, expected: string) {
  assert.equal(
    replayHash(bytes),
    expected,
    "Historical evidence hash mismatch.",
  );
}

// Rebind an already accepted unbound V2 plan to a detached profile preview.
// Preserve original prompt, model, choices, captions and measured timing.
// This is not a newly generated channel plan, persisted draft or approval.
export function compileReplayArtifact(
  historical: unknown,
  captions: unknown,
  profileInput: unknown,
  asset: Asset,
  format: VideoFormat,
) {
  const prior = historical as Record<string, unknown>;
  assert.equal(prior.promptVersion, "illustrated-director-2.0.0");
  assert.equal(prior.model, "alibaba/qwen4-35b-a3b");
  assert.equal(prior.attempts, 5);
  const source = VisualPlanningSourceV1Schema.parse(prior.source);
  assert.deepEqual(source.captions, captions);
  assert.equal(source.audioSha256, TECHNICAL_REPLAY.wav);
  assert.equal(source.durationInFrames, TECHNICAL_REPLAY.frames);
  assert.equal(source.captions.length, 5);
  assert.equal(asset.sha256, source.audioSha256);
  const profile = ChannelProfileV1Schema.parse(profileInput);
  const { artifact } = compileChannelSceneArtifactV1({
    version: 1,
    id: "technical-replay-" + format.width,
    projectId: "isolated-channel-replay",
    reference: {
      presetId: profile.theme.id,
      presetVersion: profile.revision,
    },
    profileSha256: artifactHash(profile),
    source: { ...source, audioAssetId: asset.id },
    narrationSettings: profile.channel.narration,
    plan: prior.plan,
    origin: "replayed-qualification",
    director: {
      promptVersion: prior.promptVersion,
      model: prior.model,
      attempts: prior.attempts,
      decisions: prior.decisions,
    },
    profileSnapshot: profile,
    audioAsset: asset,
    format,
    captionSha256: artifactHash(source.captions),
  });
  return { artifact, sha256: artifactHash(artifact) };
}
