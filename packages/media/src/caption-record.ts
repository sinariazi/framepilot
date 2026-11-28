import { createHash } from "node:crypto";
import {
  AssetSchema,
  IdSchema,
  SceneSchema,
  type Asset,
  type Caption,
} from "@framepilot/schemas";
import { CaptionError, validateCaptions } from "./captions.ts";
import type { AssetStore, CaptionProvider } from "./types.ts";

export interface CaptionSource {
  sceneId: string;
  narrationHash: string;
  language: string;
  asset: Extract<Asset, { kind: "audio" }>;
  transcript: string;
}

export interface CaptionRecord {
  schemaVersion: 1;
  sceneId: string;
  narrationHash: string;
  language: string;
  audioAssetId: string;
  audioSha256: string;
  audioDurationMs: number;
  provider: string;
  cues: Caption[];
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new CaptionError("INVALID_INPUT", "Expected a local record object.");
  return value as Record<string, unknown>;
}

export async function loadCaptionSource(
  sceneInput: unknown,
  speechInput: unknown,
  language: string,
  store: AssetStore,
): Promise<CaptionSource> {
  const scene = SceneSchema.safeParse(sceneInput);
  const speech = object(speechInput);
  const asset = AssetSchema.safeParse(speech.asset);
  if (
    !scene.success ||
    !scene.data.narration.trim() ||
    speech.schemaVersion !== 1 ||
    !asset.success ||
    asset.data.kind !== "audio" ||
    speech.sceneId !== scene.data.id ||
    speech.language !== language
  )
    throw new CaptionError(
      "INVALID_INPUT",
      "Scene speech record does not match the scene or language.",
    );
  const narrationHash = createHash("sha256")
    .update(scene.data.narration)
    .digest("hex");
  if (speech.narrationHash !== narrationHash)
    throw new CaptionError(
      "STALE",
      "Narration changed. Regenerate speech before captions.",
    );
  const resolved = await store.resolve(asset.data.id);
  if (
    resolved.asset.kind !== "audio" ||
    resolved.asset.sha256 !== asset.data.sha256 ||
    resolved.asset.durationMs !== asset.data.durationMs ||
    resolved.asset.mimeType !== asset.data.mimeType ||
    resolved.asset.sizeBytes !== asset.data.sizeBytes
  )
    throw new CaptionError(
      "STALE",
      "Speech asset metadata differs from the repository.",
    );
  return {
    sceneId: scene.data.id,
    narrationHash,
    language,
    asset: resolved.asset,
    transcript: scene.data.narration,
  };
}

export function validateCaptionRecord(
  input: unknown,
  source: CaptionSource,
): CaptionRecord {
  const record = object(input);
  const keys = [
    "schemaVersion",
    "sceneId",
    "narrationHash",
    "language",
    "audioAssetId",
    "audioSha256",
    "audioDurationMs",
    "provider",
    "cues",
  ];
  if (
    Object.keys(record).length !== keys.length ||
    Object.keys(record).some((key) => !keys.includes(key)) ||
    record.schemaVersion !== 1 ||
    typeof record.provider !== "string" ||
    !record.provider.trim() ||
    record.provider.length > 100 ||
    !IdSchema.safeParse(record.sceneId).success
  )
    throw new CaptionError("INVALID_INPUT", "Invalid caption record.");
  if (
    record.sceneId !== source.sceneId ||
    record.narrationHash !== source.narrationHash ||
    record.language !== source.language ||
    record.audioAssetId !== source.asset.id ||
    record.audioSha256 !== source.asset.sha256 ||
    record.audioDurationMs !== source.asset.durationMs
  )
    throw new CaptionError(
      "STALE",
      "Caption record belongs to different narration or audio. Regenerate captions.",
    );
  return {
    schemaVersion: 1,
    sceneId: source.sceneId,
    narrationHash: source.narrationHash,
    language: source.language,
    audioAssetId: source.asset.id,
    audioSha256: source.asset.sha256,
    audioDurationMs: source.asset.durationMs,
    provider: record.provider,
    cues: validateCaptions(record.cues, source.asset.durationMs),
  };
}

export async function generateCaptionRecord(
  provider: CaptionProvider,
  store: AssetStore,
  source: CaptionSource,
  signal?: AbortSignal,
): Promise<CaptionRecord> {
  if (signal?.aborted)
    throw new CaptionError("ABORTED", "Caption generation cancelled.");
  const loaded = await store.read(source.asset.id);
  if (
    loaded.asset.kind !== "audio" ||
    loaded.asset.sha256 !== source.asset.sha256 ||
    loaded.asset.durationMs !== source.asset.durationMs
  )
    throw new CaptionError("STALE", "Audio changed.");
  const cues = await provider.align({
    audio: { asset: loaded.asset, bytes: loaded.bytes },
    transcript: source.transcript,
    language: source.language,
    signal,
  });
  if (signal?.aborted)
    throw new CaptionError("ABORTED", "Caption generation cancelled.");
  return validateCaptionRecord(
    {
      schemaVersion: 1,
      sceneId: source.sceneId,
      narrationHash: source.narrationHash,
      language: source.language,
      audioAssetId: source.asset.id,
      audioSha256: source.asset.sha256,
      audioDurationMs: source.asset.durationMs,
      provider: provider.id,
      cues,
    },
    source,
  );
}
