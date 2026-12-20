import {
  VideoManifestSchema,
  artworkSequenceWindows,
  conceptualDetailStart,
  queueBufferingWindows,
  retryTimingWindows,
  commitRedeliveryWindows,
  stateSequenceWindows,
  comparisonWindows,
  flowWindows,
  routedFlowLayoutInput,
  type Caption,
  type VideoManifest,
  type Scene,
  type Theme,
  type VideoFormat,
  type IllustratedChoreographyV1,
  type TechnicalNodeState,
} from "@framepilot/schemas";

import {
  layoutObjectDiagram,
  type TechnicalSpatialSlots,
} from "./object-diagram-layout.ts";
import type { IllustratedInitialState } from "./illustrated-motion-v1.ts";

import type { ContentViewport } from "./authored-presentation.ts";

export const COMPOSITION_ID = "FramePilot";
export const COMPONENT_VERSION = "0.1.0";
export type CaptionMode = "burned-in" | "sidecar";
export type MasterProps = {
  manifest: VideoManifest;
  captionMode?: CaptionMode;
};

export type SceneViewProps<T extends Scene = Scene> = {
  scene: T;
  theme: Theme;
  format: VideoFormat;
  contentViewport?: ContentViewport;
  durationInFrames: number;
  seed: number;
  captions?: readonly Caption[];
  illustratedMotion?: IllustratedChoreographyV1;
  illustratedInitialState?: readonly IllustratedInitialState[];
  technicalState?: readonly TechnicalNodeState[];
  technicalSpatial?: TechnicalSpatialSlots;
};

// Explicit capability gate: do not silently omit media.
export function validateRenderManifest(value: unknown): VideoManifest {
  const result = VideoManifestSchema.safeParse(value);
  if (!result.success)
    throw new Error(
      "Invalid render manifest: " +
        result.error.issues
          .map((issue) => issue.path.join(".") + " (" + issue.code + ")")
          .slice(0, 5)
          .join("; "),
    );
  const manifest = result.data;
  if (manifest.componentVersion !== COMPONENT_VERSION)
    throw new Error(
      "Unsupported component version. Expected " + COMPONENT_VERSION + ".",
    );
  if (
    manifest.assets.length ||
    manifest.scenes.some(
      (entry) =>
        entry.audioAssetId !== undefined ||
        entry.assetIds.length ||
        entry.captions.length,
    )
  )
    throw new Error(
      "This renderer currently supports silent, asset-free scenes only.",
    );
  return manifest;
}

export function validateNarratedManifest(
  value: unknown,
  mode: CaptionMode,
): VideoManifest {
  return validateNarratedTimeline(value, mode, true);
}

// Intermediate media preparation validates speech and captions before
// canonical measured choreography binding. Render entry points remain strict.
export function validateUnboundNarratedTimeline(
  value: unknown,
  mode: CaptionMode,
): VideoManifest {
  return validateNarratedTimeline(value, mode, false);
}

function validateNarratedTimeline(
  value: unknown,
  mode: CaptionMode,
  requireMeasuredMotion: boolean,
): VideoManifest {
  if (mode !== "burned-in" && mode !== "sidecar")
    throw new Error("Invalid caption mode.");
  const manifest = VideoManifestSchema.parse(value);
  if (manifest.componentVersion !== COMPONENT_VERSION)
    throw new Error("Unsupported component version.");
  const assets = new Map(manifest.assets.map((asset) => [asset.id, asset]));
  const used = new Set<string>();
  for (const entry of manifest.scenes) {
    const id = entry.audioAssetId;
    const asset = id ? assets.get(id) : undefined;
    if (
      !id ||
      !asset ||
      asset.kind !== "audio" ||
      asset.mimeType !== "audio/wav" ||
      entry.assetIds.length ||
      !entry.captions.length ||
      !entry.scene.narration.trim()
    )
      throw new Error(
        "Narrated rendering requires WAV narration and captions for every scene, without other assets.",
      );
    used.add(id);
    if (entry.scene.type === "artwork-sequence" && requireMeasuredMotion)
      artworkSequenceWindows(
        entry.scene.props,
        entry.captions,
        manifest.format.fps,
        entry.durationInFrames,
      );
    if (
      entry.scene.type === "diagram" &&
      entry.scene.conceptualDetail &&
      (requireMeasuredMotion || entry.choreography !== undefined)
    ) {
      if (entry.scene.conceptualDetail.kind === "queue-buffering-v1") {
        if (entry.architectureArtwork?.version !== 2 || !entry.choreography)
          throw Error(
            "Buffering presentation requires measured creator motion and exact standard artwork.",
          );
        queueBufferingWindows(
          entry.scene.conceptualDetail,
          entry.captions,
          manifest.format.fps,
          entry.durationInFrames,
        );
      }
      if (entry.scene.conceptualDetail.kind === "retry-timing-v1") {
        if (
          entry.architectureArtwork?.version !== 2 ||
          entry.choreography?.origin !== "creator"
        )
          throw Error(
            "Retry timing requires measured creator motion and exact standard artwork.",
          );
        retryTimingWindows(
          entry.scene.conceptualDetail,
          entry.captions,
          manifest.format.fps,
          entry.durationInFrames,
        );
      }
      if (entry.scene.conceptualDetail.kind === "commit-redelivery-v1") {
        if (
          entry.architectureArtwork?.version !== 2 ||
          entry.choreography?.origin !== "creator"
        )
          throw Error(
            "Commit/redelivery requires measured creator motion and exact standard artwork.",
          );
        commitRedeliveryWindows(
          entry.scene.conceptualDetail,
          entry.captions,
          manifest.format.fps,
          entry.durationInFrames,
        );
      }
      if (entry.scene.conceptualDetail.kind === "state-sequence-v1") {
        if (
          (!entry.scene.actorArtwork &&
            entry.architectureArtwork?.version !== 2) ||
          entry.choreography?.origin !== "creator"
        )
          throw Error(
            "State sequence requires measured creator motion and exact standard artwork.",
          );
        stateSequenceWindows(
          entry.scene.conceptualDetail,
          entry.captions,
          manifest.format.fps,
          entry.durationInFrames,
        );
      }
      if (
        entry.scene.conceptualDetail.kind === "comparison-v1" ||
        entry.scene.conceptualDetail.kind === "comparison-v2"
      ) {
        if (
          (!entry.scene.actorArtwork &&
            entry.architectureArtwork?.version !== 2) ||
          entry.choreography?.origin !== "creator"
        )
          throw Error(
            "Comparison requires measured creator motion and exact standard artwork.",
          );
        comparisonWindows(
          entry.scene.conceptualDetail,
          entry.captions,
          manifest.format.fps,
          entry.durationInFrames,
        );
      }
      if (
        entry.scene.conceptualDetail.kind === "flow-v1" ||
        entry.scene.conceptualDetail.kind === "flow-v2"
      ) {
        if (
          (!entry.scene.actorArtwork &&
            entry.architectureArtwork?.version !== 2) ||
          entry.choreography?.origin !== "creator"
        )
          throw Error(
            "Illustrative flow requires measured creator motion and exact standard artwork.",
          );
        flowWindows(
          entry.scene.conceptualDetail,
          entry.captions,
          manifest.format.fps,
          entry.durationInFrames,
        );
        if (entry.scene.conceptualDetail.kind === "flow-v2") {
          if (!("objectVersion" in entry.scene.props))
            throw Error("Routed flow requires an object diagram.");
          layoutObjectDiagram(
            routedFlowLayoutInput(entry.scene.conceptualDetail, {
              ...entry.scene.props,
              artworkPresentation: entry.architectureArtwork,
            }),
            manifest.format,
            "animated",
          );
        }
      }
      const start = conceptualDetailStart(
        entry.scene.conceptualDetail,
        entry.captions,
        manifest.format.fps,
      );
      if (start >= entry.durationInFrames)
        throw Error("Conceptual detail anchor outside measured scene.");
    }
    for (const cue of entry.captions) {
      if (
        !cue.text.trim() ||
        /[\x00-\x1f\x7f<>]/.test(cue.text) ||
        cue.text.includes("-->") ||
        (mode === "burned-in" && cue.text.length > 120)
      )
        throw new Error(
          "Invalid caption text or burned-in caption exceeds 120 characters.",
        );
      if (
        Math.ceil((cue.endMs * manifest.format.fps) / 1000) <=
        Math.ceil((cue.startMs * manifest.format.fps) / 1000)
      )
        throw new Error("Caption has no visible frame.");
    }
  }
  if (used.size !== assets.size) throw new Error("Unexpected unused asset.");
  return manifest;
}

export function narrationFileName(assetId: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(assetId))
    throw new Error("Invalid audio asset ID.");
  return "narration/" + assetId + ".wav";
}

// Player media is always addressed by a validated ID through the same-origin Studio API.
export function previewNarrationPath(assetId: string): string {
  narrationFileName(assetId);
  return "/api/v1/assets/" + encodeURIComponent(assetId) + "/content";
}

export function compositionMetadata(value: unknown, captionMode?: CaptionMode) {
  const manifest =
    captionMode === undefined
      ? validateRenderManifest(value)
      : validateNarratedManifest(value, captionMode);
  return {
    width: manifest.format.width,
    height: manifest.format.height,
    fps: manifest.format.fps,
    durationInFrames: manifest.durationInFrames,
    props: captionMode === undefined ? { manifest } : { manifest, captionMode },
  };
}
