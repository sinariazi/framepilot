import { z } from "zod";
import { stateContinuityIssue } from "./authored-state-continuity.ts";
import { CaptionSchema, AssetSchema } from "./media.ts";
import {
  FormatSchema,
  FrameDurationSchema,
  FrameIndexSchema,
  IdSchema,
  LIMITS,
  MillisecondsSchema,
  VersionSchema,
  hasDuplicateIds,
} from "./primitives.ts";
import { SceneSchema, type Scene } from "./scenes.ts";
import { resolveTechnicalContinuity } from "./technical-continuity.ts";
import {
  IllustratedMotionBindingSchema,
  compileIllustratedChoreographyV1,
} from "./illustrated-choreography.ts";
import {
  ChoreographyBindingSchema,
  matchesChoreography,
} from "./choreography.ts";
import { ThemeSchema } from "./storyboard.ts";
import {
  queueBufferingWindows,
  retryTimingWindows,
  commitRedeliveryWindows,
  stateSequenceWindows,
  comparisonWindows,
  flowWindows,
} from "./conceptual-detail.ts";
import { resolveNativeBrandTransition } from "./brand-presentation.ts";
import {
  ExecutionBindingSchema,
  validateExecutionBinding,
} from "./execution-binding.ts";
import {
  ArchitectureArtworkBindingSchema,
  architectureArtworkForDiagram,
} from "./diagram-objects.ts";

export const TransitionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("cut") }),
  z.strictObject({
    type: z.literal("fade"),
    durationFrames: FrameDurationSchema.max(120),
  }),
]);

// An explicit, frozen visual attachment; the original scene remains intact.
// Never add URLs, executable props or automatic generation instructions here.
export const ILLUSTRATION_MOTIONS = [
  "static",
  "push-in",
  "pull-out",
  "pan-left",
  "pan-right",
] as const;
export const IllustrationMotionSchema = z.enum(ILLUSTRATION_MOTIONS);
export type IllustrationMotion = z.infer<typeof IllustrationMotionSchema>;
export const IllustrationBindingSchema = z.strictObject({
  assetId: IdSchema,
  fit: z.literal("contain"),
  motion: IllustrationMotionSchema.optional(),
});

export const ResolvedSceneSchema = z.strictObject({
  scene: SceneSchema,
  startFrame: FrameIndexSchema,
  durationInFrames: FrameDurationSchema,
  audioAssetId: IdSchema.optional(),
  audioDurationMs: MillisecondsSchema.min(1).optional(),
  assetIds: z.array(IdSchema).max(30),
  illustration: IllustrationBindingSchema.optional(),
  choreography: ChoreographyBindingSchema.optional(),
  illustratedMotion: IllustratedMotionBindingSchema.optional(),
  executionBinding: ExecutionBindingSchema.optional(),
  architectureArtwork: ArchitectureArtworkBindingSchema.optional(),
  captions: z.array(CaptionSchema).max(LIMITS.maxCaptionsPerScene),
  transition: TransitionSchema,
});

export const VideoManifestSchema = z
  .strictObject({
    schemaVersion: VersionSchema,
    id: IdSchema,
    projectId: IdSchema,
    revisionId: IdSchema,
    title: z.string().min(1).max(160),
    format: FormatSchema,
    theme: ThemeSchema,
    durationInFrames: FrameDurationSchema,
    componentVersion: z.string().min(1).max(80),
    seed: z.number().int().min(0).max(4294967295),
    assets: z.array(AssetSchema).max(500),
    scenes: z.array(ResolvedSceneSchema).min(1).max(LIMITS.maxScenes),
  })
  .superRefine((manifest, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });
    const fps = manifest.format.fps;
    const assets = new Map(manifest.assets.map((asset) => [asset.id, asset]));
    if (hasDuplicateIds(manifest.assets))
      issue(["assets"], "Asset IDs must be unique.");
    if (hasDuplicateIds(manifest.scenes.map((entry) => entry.scene)))
      issue(["scenes"], "Scene IDs must be unique.");
    let expectedStart = 0;
    manifest.scenes.forEach((entry, index) => {
      const path = ["scenes", index];
      // Modular manifests can begin at a continued scene. Its validated opening
      // state is frozen in the scene; validate all adjacency inside the slice.
      if (index > 0) {
        const continuation = stateContinuityIssue(
          entry.scene,
          manifest.scenes[index - 1]?.scene,
        );
        if (continuation)
          issue(
            [...path, "scene", "conceptualDetail", "continuity"],
            continuation,
          );
      }
      const durationMs = (entry.durationInFrames * 1000) / fps;
      if (entry.startFrame !== expectedStart)
        issue(
          [...path, "startFrame"],
          "Scene frames must be contiguous and ordered.",
        );
      expectedStart += entry.durationInFrames;
      if (manifest.theme.brandPresentation) {
        const expected = resolveNativeBrandTransition(
          manifest.theme.brandPresentation,
          entry.durationInFrames,
          fps,
        );
        if (
          entry.transition.type !== expected.type ||
          (entry.transition.type === "fade" &&
            expected.type === "fade" &&
            entry.transition.durationFrames !== expected.durationFrames)
        )
          issue(
            [...path, "transition"],
            "Scene transition differs from the saved native brand presentation.",
          );
      }
      if (entry.scene.type === "diagram" && entry.scene.objectAnimation) {
        const animation = entry.scene.objectAnimation;
        if (
          animation.fps !== fps ||
          animation.plan.durationInFrames !== entry.durationInFrames
        )
          issue(
            [...path, "scene", "objectAnimation"],
            "Animation plan must match resolved scene duration and frame rate.",
          );
      }
      if (entry.durationInFrames > LIMITS.maxSceneSeconds * fps)
        issue([...path, "durationInFrames"], "Scene exceeds duration limit.");
      if (
        entry.transition.type === "fade" &&
        entry.transition.durationFrames > entry.durationInFrames
      )
        issue([...path, "transition"], "Fade exceeds scene duration.");
      if (
        new Set(entry.assetIds).size !== entry.assetIds.length ||
        entry.assetIds.some((id) => !assets.has(id))
      )
        issue(
          [...path, "assetIds"],
          "Asset references must be unique and resolve to known assets.",
        );
      if (entry.illustration !== undefined) {
        const image = assets.get(entry.illustration.assetId);
        if (
          entry.scene.type !== "typography" ||
          entry.assetIds.length !== 1 ||
          entry.assetIds[0] !== entry.illustration.assetId ||
          !image ||
          image.kind !== "image" ||
          image.mimeType !== "image/png" ||
          image.provenance.source !== "generated" ||
          image.provenance.provider !== "comfyui" ||
          !image.provenance.license?.trim() ||
          image.width < 256 ||
          image.width > 768 ||
          image.width % 64 !== 0 ||
          image.height < 256 ||
          image.height > 768 ||
          image.height % 64 !== 0
        )
          issue(
            [...path, "illustration"],
            "Illustrations require a typography fallback and one explicitly referenced generated ComfyUI PNG asset with bounded dimensions and declared license.",
          );
      }
      if (
        (entry.audioAssetId === undefined) !==
        (entry.audioDurationMs === undefined)
      )
        issue(
          [...path, "audioAssetId"],
          "Audio ID and measured duration must be supplied together.",
        );
      if (entry.audioAssetId !== undefined) {
        const audio = assets.get(entry.audioAssetId);
        if (
          !audio ||
          audio.kind !== "audio" ||
          audio.durationMs !== entry.audioDurationMs
        )
          issue(
            [...path, "audioAssetId"],
            "Audio reference must resolve to an audio asset with matching duration.",
          );
        if (
          entry.audioDurationMs !== undefined &&
          entry.audioDurationMs * fps > entry.durationInFrames * 1000
        )
          issue(
            [...path, "audioDurationMs"],
            "Audio must fit within the scene.",
          );
      }
      if (
        entry.architectureArtwork &&
        (entry.scene.type !== "diagram" ||
          entry.scene.actorArtwork ||
          !("objectVersion" in entry.scene.props) ||
          JSON.stringify(entry.architectureArtwork) !==
            JSON.stringify(
              architectureArtworkForDiagram(
                entry.scene.props,
                entry.architectureArtwork.version,
              ),
            ))
      )
        issue(
          [...path, "architectureArtwork"],
          "Invalid or stale architecture artwork binding.",
        );
      if (
        entry.choreography &&
        entry.scene.type === "diagram" &&
        entry.scene.conceptualDetail?.kind === "queue-buffering-v1"
      ) {
        try {
          queueBufferingWindows(
            entry.scene.conceptualDetail,
            entry.captions,
            fps,
            entry.durationInFrames,
          );
        } catch {
          issue(
            [...path, "scene", "conceptualDetail"],
            "Buffering phases must resolve against measured captions.",
          );
        }
      }
      if (
        entry.choreography &&
        entry.scene.type === "diagram" &&
        entry.scene.conceptualDetail?.kind === "retry-timing-v1"
      ) {
        try {
          retryTimingWindows(
            entry.scene.conceptualDetail,
            entry.captions,
            fps,
            entry.durationInFrames,
          );
        } catch {
          issue(
            [...path, "scene", "conceptualDetail"],
            "Retry phases must resolve against measured captions.",
          );
        }
      }
      if (
        entry.choreography &&
        entry.scene.type === "diagram" &&
        entry.scene.conceptualDetail?.kind === "commit-redelivery-v1"
      ) {
        try {
          commitRedeliveryWindows(
            entry.scene.conceptualDetail,
            entry.captions,
            fps,
            entry.durationInFrames,
          );
        } catch {
          issue(
            [...path, "scene", "conceptualDetail"],
            "Commit/redelivery phases must resolve against measured captions.",
          );
        }
      }
      // Intermediate audio timelines are parsed before measured choreography.
      // Final narrated rendering independently requires the creator binding.
      if (
        entry.choreography &&
        entry.scene.type === "diagram" &&
        entry.scene.conceptualDetail?.kind === "state-sequence-v1"
      ) {
        if (
          entry.choreography.origin !== "creator" ||
          (!entry.scene.actorArtwork &&
            entry.architectureArtwork?.version !== 2)
        ) {
          issue(
            [...path, "scene", "conceptualDetail"],
            "State sequence requires measured creator motion and exact standard artwork.",
          );
        } else {
          try {
            stateSequenceWindows(
              entry.scene.conceptualDetail,
              entry.captions,
              fps,
              entry.durationInFrames,
            );
          } catch {
            issue(
              [...path, "scene", "conceptualDetail"],
              "State sequence phases must resolve against measured captions.",
            );
          }
        }
      }
      if (
        entry.choreography &&
        entry.scene.type === "diagram" &&
        (entry.scene.conceptualDetail?.kind === "comparison-v1" ||
          entry.scene.conceptualDetail?.kind === "comparison-v2")
      ) {
        if (
          entry.choreography.origin !== "creator" ||
          (!entry.scene.actorArtwork &&
            entry.architectureArtwork?.version !== 2)
        ) {
          issue(
            [...path, "scene", "conceptualDetail"],
            "Comparison requires measured creator motion and exact standard artwork.",
          );
        } else {
          try {
            comparisonWindows(
              entry.scene.conceptualDetail,
              entry.captions,
              fps,
              entry.durationInFrames,
            );
          } catch {
            issue(
              [...path, "scene", "conceptualDetail"],
              "Comparison phases must resolve against measured captions.",
            );
          }
        }
      }
      if (
        entry.choreography &&
        entry.scene.type === "diagram" &&
        (entry.scene.conceptualDetail?.kind === "flow-v1" ||
          entry.scene.conceptualDetail?.kind === "flow-v2")
      ) {
        if (
          entry.choreography.origin !== "creator" ||
          (!entry.scene.actorArtwork &&
            entry.architectureArtwork?.version !== 2)
        ) {
          issue(
            [...path, "scene", "conceptualDetail"],
            "Illustrative flow requires measured creator motion and exact standard artwork.",
          );
        } else {
          try {
            flowWindows(
              entry.scene.conceptualDetail,
              entry.captions,
              fps,
              entry.durationInFrames,
            );
          } catch {
            issue(
              [...path, "scene", "conceptualDetail"],
              "Illustrative flow phases must resolve against measured captions.",
            );
          }
        }
      }
      if (entry.choreography) {
        const audio = assets.get(entry.audioAssetId ?? "");
        if (
          audio?.kind !== "audio" ||
          audio.mimeType !== "audio/wav" ||
          !matchesChoreography(entry.choreography, {
            revisionId: manifest.revisionId,
            scene: entry.scene,
            audioAssetId: audio.id,
            audioSha256: audio.sha256,
            audioDurationMs: audio.durationMs,
            captions: entry.captions,
            fps,
            durationInFrames: entry.durationInFrames,
          })
        )
          issue(
            [...path, "choreography"],
            "Stale or invalid resolved choreography.",
          );
      }
      if (entry.illustratedMotion) {
        const { source } = entry.illustratedMotion;
        const audio = assets.get(entry.audioAssetId ?? "");
        try {
          if (
            entry.scene.type !== "illustrated-composition" ||
            audio?.kind !== "audio" ||
            audio.mimeType !== "audio/wav" ||
            source.revisionId !== manifest.revisionId ||
            source.sceneId !== entry.scene.id ||
            entry.illustratedMotion.narration !== entry.scene.narration ||
            source.audioAssetId !== audio.id ||
            source.audioSha256 !== audio.sha256 ||
            source.audioDurationMs !== audio.durationMs ||
            source.fps !== fps ||
            source.durationInFrames !== entry.durationInFrames ||
            JSON.stringify(source.captions) !==
              JSON.stringify(entry.captions) ||
            JSON.stringify(source.composition) !==
              JSON.stringify(entry.scene.props)
          )
            throw new Error("Source changed.");
          compileIllustratedChoreographyV1(source);
        } catch {
          issue(
            [...path, "illustratedMotion"],
            "Stale or invalid measured illustrated motion.",
          );
        }
      }
      if (entry.executionBinding) {
        try {
          validateExecutionBinding(manifest, entry);
        } catch {
          issue(
            [...path, "executionBinding"],
            "Stale or invalid measured execution binding.",
          );
        }
      }
      if (hasDuplicateIds(entry.captions))
        issue(
          [...path, "captions"],
          "Caption IDs must be unique within a scene.",
        );
      let previousEnd = 0;
      entry.captions.forEach((caption, cueIndex) => {
        if (
          caption.startMs < previousEnd ||
          caption.endMs >
            Math.min(durationMs, entry.audioDurationMs ?? durationMs)
        )
          issue(
            [...path, "captions", cueIndex],
            "Captions must be ordered, non-overlapping and within the scene or audio duration.",
          );
        previousEnd = caption.endMs;
      });
    });
    for (const conflict of resolveTechnicalContinuity(manifest.scenes).issues)
      issue(["scenes", conflict.index, "choreography"], conflict.message);
    if (
      expectedStart !== manifest.durationInFrames ||
      expectedStart > LIMITS.maxVideoSeconds * fps
    )
      issue(
        ["durationInFrames"],
        "Manifest duration must equal the scene sum and stay within the video limit.",
      );
  });

export type IllustrationBinding = z.infer<typeof IllustrationBindingSchema>;
export type ResolvedScene = z.infer<typeof ResolvedSceneSchema>;
export type VideoManifest = z.infer<typeof VideoManifestSchema>;

// Render-only projection; never use this to replace an approved storyboard.
export function effectiveScene(entry: ResolvedScene): Scene {
  const projected = { ...entry.scene };
  if (projected.type === "diagram" && entry.choreography)
    delete projected.authoredMotion;
  const scene = entry.choreography
    ? SceneSchema.parse({
        ...projected,
        objectAnimation: entry.choreography.objectAnimation,
      })
    : entry.scene;
  if (!entry.architectureArtwork) return scene;
  if (scene.type !== "diagram" || !("objectVersion" in scene.props))
    throw new Error("Architecture artwork requires a semantic diagram.");
  return SceneSchema.parse({
    ...scene,
    props: { ...scene.props, artworkPresentation: entry.architectureArtwork },
  });
}

// Bind only a supported exact role roster. Preserve approved scene and audio.
export function bindArchitectureArtwork(
  manifest: VideoManifest,
  sceneId: string,
  version: 1 | 2 = 1,
): VideoManifest {
  const entry = manifest.scenes.find((item) => item.scene.id === sceneId);
  if (
    !entry ||
    entry.scene.type !== "diagram" ||
    !("objectVersion" in entry.scene.props)
  )
    throw new Error("Semantic architecture scene required.");
  const artwork = architectureArtworkForDiagram(entry.scene.props, version);
  if (!artwork)
    throw new Error(
      "Architecture artwork HOLD: unsupported or ambiguous role.",
    );
  return VideoManifestSchema.parse({
    ...manifest,
    scenes: manifest.scenes.map((item) =>
      item.scene.id === sceneId
        ? { ...item, architectureArtwork: artwork }
        : item,
    ),
  });
}
