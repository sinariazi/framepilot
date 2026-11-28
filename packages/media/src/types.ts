import type { Asset, Caption } from "@framepilot/schemas";

type StripStorage<T> = T extends Asset
  ? Omit<T, "schemaVersion" | "id" | "sha256" | "sizeBytes" | "createdAt">
  : never;
export type AssetDescription = StripStorage<Asset>;
export type AudioDescription = Extract<AssetDescription, { kind: "audio" }>;
export type ImageDescription = Extract<AssetDescription, { kind: "image" }>;
export type ProducedMedia<T extends AssetDescription = AssetDescription> = {
  bytes: Uint8Array;
  description: T;
};

export interface SpeechRequest {
  text: string;
  language: string;
  voiceId: string;
  speed?: number;
  signal?: AbortSignal;
}
export interface SpeechProvider {
  readonly id: string;
  synthesize(request: SpeechRequest): Promise<ProducedMedia<AudioDescription>>;
}

export interface AlignmentRequest {
  audio: { bytes: Uint8Array; asset: Extract<Asset, { kind: "audio" }> };
  transcript: string;
  language: string;
  signal?: AbortSignal;
}
export interface CaptionProvider {
  readonly id: string;
  align(request: AlignmentRequest): Promise<Caption[]>;
}

export interface ImageRequest {
  prompt: string;
  width: number;
  height: number;
  seed: number;
  signal?: AbortSignal;
}
export interface ImageProvider {
  readonly id: string;
  generate(request: ImageRequest): Promise<ProducedMedia<ImageDescription>>;
}

export interface ResolvedAsset {
  asset: Asset;
  // Only the trusted repository creates this local path. Never take it from AI.
  path: string;
}
export interface AssetStore {
  put(bytes: Uint8Array, description: AssetDescription): Promise<Asset>;
  resolve(id: string): Promise<ResolvedAsset>;
  read(id: string): Promise<{ asset: Asset; bytes: Uint8Array }>;
}
