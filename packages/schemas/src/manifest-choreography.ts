import {
  ChoreographyBindingSchema,
  compileChoreographyCues,
  type ChoreographyBinding,
  type ChoreographySource,
} from "./choreography.ts";
import {
  VideoManifestSchema,
  type ResolvedScene,
  type VideoManifest,
} from "./manifest.ts";

export function withoutChoreography(entry: ResolvedScene): ResolvedScene {
  const copy = { ...entry };
  delete copy.choreography;
  delete copy.illustratedMotion;
  delete copy.executionBinding;
  return copy;
}

export function choreographySource(
  manifest: VideoManifest,
  sceneId: string,
): ChoreographySource {
  const entry = manifest.scenes.find((item) => item.scene.id === sceneId);
  const audio = manifest.assets.find((item) => item.id === entry?.audioAssetId);
  if (!entry || audio?.kind !== "audio" || audio.mimeType !== "audio/wav")
    throw new Error("Measured narration required.");
  return {
    revisionId: manifest.revisionId,
    scene: entry.scene,
    audioAssetId: audio.id,
    audioSha256: audio.sha256,
    audioDurationMs: audio.durationMs,
    captions: entry.captions,
    fps: manifest.format.fps,
    durationInFrames: entry.durationInFrames,
  };
}

export function bindChoreography(
  input: VideoManifest,
  sceneId: string,
  cues: unknown,
  provenance: Pick<
    ChoreographyBinding,
    "origin" | "model" | "promptVersion" | "continuity"
  >,
): VideoManifest {
  const manifest = VideoManifestSchema.parse(input);
  const source = choreographySource(manifest, sceneId);
  const binding = ChoreographyBindingSchema.parse({
    source,
    timingPrecision: "caption-segment",
    ...compileChoreographyCues(
      source,
      cues,
      provenance.continuity === "adjacent-architecture-disconnect-v5" ||
        provenance.continuity === "adjacent-architecture-causal-v6",
    ),
    ...provenance,
  });
  return VideoManifestSchema.parse({
    ...manifest,
    scenes: manifest.scenes.map((entry) =>
      entry.scene.id === sceneId ? { ...entry, choreography: binding } : entry,
    ),
  });
}
