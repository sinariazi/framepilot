import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { compileChannelSceneArtifactV1 } from "@framepilot/schemas";
import { NARRATION_SAMPLE_RATE } from "./ffmpeg.ts";
import { LocalAssetStore, MAX_ASSET_BYTES } from "./store.ts";
import { inspectPcmWav } from "./wav.ts";

// Verify an owned byte snapshot, not a path that could change before use.
// This establishes integrity and measured duration, not speech provenance.
export async function verifyChannelSceneAudio(
  store: LocalAssetStore,
  input: unknown,
  signal?: AbortSignal,
) {
  const { artifact } = compileChannelSceneArtifactV1(input);
  const expected = artifact.audioAsset;
  if (expected.kind !== "audio" || expected.mimeType !== "audio/wav")
    throw new Error("Channel scene requires PCM WAV narration.");
  signal?.throwIfAborted();
  const loaded = await store.read(expected.id);
  if (
    !isDeepStrictEqual(loaded.asset, expected) ||
    loaded.bytes.byteLength > MAX_ASSET_BYTES
  )
    throw new Error("Frozen channel audio metadata mismatch.");
  const bytes = Buffer.from(loaded.bytes);
  if (
    bytes.length !== expected.sizeBytes ||
    createHash("sha256").update(bytes).digest("hex") !== expected.sha256
  )
    throw new Error("Frozen channel audio fingerprint mismatch.");
  const measured = inspectPcmWav(bytes);
  if (
    measured.sampleRate !== NARRATION_SAMPLE_RATE ||
    measured.durationMs !== expected.durationMs ||
    measured.peak === 0
  )
    throw new Error("Channel audio measurement mismatch or silent narration.");
  signal?.throwIfAborted();
  return { asset: expected, bytes, measured };
}
