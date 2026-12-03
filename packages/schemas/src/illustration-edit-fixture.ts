import { AssetSchema, VideoManifestSchema } from "./index.ts";
import typography from "../../../examples/registry/typography.json" with { type: "json" };

export function illustrationEditFixture() {
  const manifest = VideoManifestSchema.parse(typography.manifest);
  const createdAt = "2026-12-03T00:00:00Z";
  const audio = AssetSchema.parse({
    schemaVersion: 1,
    id: "audio-1",
    sha256: "a".repeat(64),
    sizeBytes: 96044,
    createdAt,
    kind: "audio",
    mimeType: "audio/wav",
    durationMs: 2000,
    provenance: { source: "built-in" },
  });
  const image = AssetSchema.parse({
    schemaVersion: 1,
    id: "image-1",
    sha256: "b".repeat(64),
    sizeBytes: 1024,
    createdAt,
    kind: "image",
    mimeType: "image/png",
    width: 256,
    height: 256,
    provenance: {
      source: "generated",
      provider: "comfyui",
      license: "Fixture only",
    },
  });
  manifest.assets.push(audio);
  const scene = manifest.scenes[0]!;
  scene.audioAssetId = audio.id;
  scene.audioDurationMs = 2000;
  scene.captions = [
    { id: "cue", startMs: 0, endMs: 2000, text: scene.scene.narration },
  ];
  return {
    manifest: VideoManifestSchema.parse(manifest),
    image,
    audio,
    request: {
      action: "attach" as const,
      expectedManifestId: manifest.id,
      sceneId: scene.scene.id,
      assetId: image.id,
      sha256: image.sha256,
    },
  };
}
