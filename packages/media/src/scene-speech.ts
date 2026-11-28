import { createHash } from "node:crypto";
import {
  IdSchema,
  SceneSchema,
  AssetSchema,
  type Asset,
} from "@framepilot/schemas";
import type { AssetStore, SpeechProvider } from "./types.ts";
import { SpeechError } from "./kokoro.ts";

export interface SceneSpeechSettings {
  language: string;
  voiceId: string;
  speed: number;
  signal?: AbortSignal;
}
export interface SceneSpeechRecord {
  schemaVersion: 1;
  sceneId: string;
  narrationHash: string;
  provider: string;
  language: string;
  voiceId: string;
  speed: number;
  asset: Extract<Asset, { kind: "audio" }>;
  elapsedMs: number;
}

export async function synthesizeScene(
  provider: SpeechProvider,
  store: AssetStore,
  sceneInput: unknown,
  settings: SceneSpeechSettings,
): Promise<SceneSpeechRecord> {
  const scene = SceneSchema.safeParse(sceneInput);
  if (
    !scene.success ||
    !scene.data.narration.trim() ||
    !IdSchema.safeParse(scene.data.id).success
  )
    throw new SpeechError(
      "INVALID_REQUEST",
      "Valid scene with nonblank narration required.",
    );
  if (settings.signal?.aborted)
    throw new SpeechError("ABORTED", "Speech synthesis cancelled.");
  const started = performance.now();
  const narration = scene.data.narration;
  const produced = await provider.synthesize({
    text: narration,
    language: settings.language,
    voiceId: settings.voiceId,
    speed: settings.speed,
    signal: settings.signal,
  });
  if (settings.signal?.aborted)
    throw new SpeechError("ABORTED", "Speech synthesis cancelled.");
  const asset = AssetSchema.parse(
    await store.put(produced.bytes, produced.description),
  );
  if (asset.kind !== "audio")
    throw new SpeechError(
      "INVALID_AUDIO",
      "Provider did not produce an audio asset.",
    );
  if (settings.signal?.aborted)
    throw new SpeechError(
      "ABORTED",
      "Speech synthesis cancelled; unreferenced asset retained.",
    );
  return {
    schemaVersion: 1,
    sceneId: scene.data.id,
    narrationHash: createHash("sha256").update(narration).digest("hex"),
    provider: provider.id,
    language: settings.language,
    voiceId: settings.voiceId,
    speed: settings.speed,
    asset,
    elapsedMs: Math.round(performance.now() - started),
  };
}
