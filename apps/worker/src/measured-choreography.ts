import { inspectEditorialProduction } from "@framepilot/video/editorial-production-review";
import { isDeepStrictEqual } from "node:util";
import {
  AiError,
  proposeNarrationChoreography,
  planIllustratedMotion,
  proposeExecutionBinding,
  type AiProvider,
} from "@framepilot/ai";
import {
  architectureArtworkForDiagram,
  requiresArchitectureArtwork,
  bindArchitectureArtwork,
  standardTechnicalArtworkIssue,
  authoredDocumentaryVisualIssue,
  authoredIllustratedCues,
  IllustratedMotionBindingSchema,
  bindChoreography,
  resolveCaptionAnchors,
  executionEligibilityIssue,
  VideoManifestSchema,
  type VideoManifest,
  type TechnicalContinuityVersion,
  TECHNICAL_CAUSAL_VERSION,
} from "@framepilot/schemas";

// Only controlled error codes and validated scene identifiers are logged.
export class UnsupportedArchitectureArtworkError extends Error {
  readonly code = "UNSUPPORTED_ARCHITECTURE_ARTWORK";
  constructor(readonly sceneId: string) {
    super("Architecture artwork HOLD: unsupported or ambiguous role.");
    this.name = "UnsupportedArchitectureArtworkError";
  }
}

// An automatic scene already has bounded provider-level repair. Do not retry
// the whole media job after that budget or an unknown inference completion.
export class AutomaticChoreographyError extends AiError {
  constructor(
    readonly sceneId: string,
    error: AiError,
  ) {
    super(
      error.code,
      "Automatic motion planning stopped.",
      error.status,
      error.completionReason,
    );
    this.cause = error;
    this.name = "AutomaticChoreographyError";
  }
}

export interface MeasuredChoreographyOptions {
  compactLocal?: boolean;
  authoredOnly?: boolean;
  authoredMixedCompositions?: boolean;
  onSceneCompleted?: () => Promise<void>;
  executionDirector?: boolean;
  executionRequired?: boolean;
  requireStandardArtwork?: boolean;
  technicalContinuity?: boolean | TechnicalContinuityVersion;
  onScene?: (event: {
    sceneId: string;
    status: "started" | "completed" | "rejected";
    planningAttempt?: number;
    code?: string;
    detail?: string;
    elapsedMs?: number;
    attempts?: number;
    recoveredPackets?: number;
    recoveredWindows?: number;
    executionDecision?: "selected" | "declined" | "ineligible";
  }) => void;
}

export function automaticallyChoreograph(
  entry: VideoManifest["scenes"][number],
) {
  const scene = entry.scene;
  if (scene.type === "illustrated-composition") return !entry.illustratedMotion;
  return (
    scene.type === "diagram" &&
    "objectVersion" in scene.props &&
    (scene.authoredMotion !== undefined ||
      (scene.props.animation === "flow" && scene.props.edges.length > 0) ||
      requiresArchitectureArtwork(scene.props) ||
      architectureArtworkForDiagram(scene.props, 2) !== undefined) &&
    !scene.objectAnimation &&
    !entry.choreography &&
    !entry.executionBinding
  );
}

// Only the live, qualified flow path is enabled automatically. Creator
// animation and all other scene types retain their existing behavior.
export async function planMeasuredChoreography(
  provider: AiProvider,
  manifest: VideoManifest,
  signal: AbortSignal,
  selected?: string,
  options: MeasuredChoreographyOptions = {},
): Promise<VideoManifest> {
  let next = manifest;
  if (options.authoredMixedCompositions) {
    if (!options.authoredOnly)
      throw Error("Mixed authored compositions require the no-inference path.");
    const illustrated = manifest.scenes.every(
      ({ scene }) =>
        scene.type === "illustrated-composition" &&
        scene.props.storybook !== undefined &&
        scene.props.authoredCharacterActions !== undefined,
    );

    const issue = illustrated
      ? undefined
      : authoredDocumentaryVisualIssue(manifest.scenes);
    if (issue) throw Error(issue);
  } else if (
    options.authoredOnly &&
    manifest.scenes.some(
      ({ scene }) =>
        scene.type !== "diagram" ||
        !(scene.authoredMotion || scene.queueExample || scene.cacheExample),
    )
  )
    throw new Error(
      "Complete authored motion or a structured mechanism is required for every scene.",
    );
  if (options.requireStandardArtwork) {
    for (const entry of manifest.scenes) {
      if (standardTechnicalArtworkIssue([entry]))
        throw new UnsupportedArchitectureArtworkError(entry.scene.id);
      if (standardTechnicalArtworkIssue([entry], true))
        next = bindArchitectureArtwork(next, entry.scene.id, 2);
    }
  }
  for (const entry of manifest.scenes) {
    signal.throwIfAborted();
    if (
      selected ? entry.scene.id !== selected : !automaticallyChoreograph(entry)
    )
      continue;
    const scene = entry.scene;
    if (scene.type === "illustrated-composition") {
      if (options.authoredOnly) {
        options.onScene?.({
          sceneId: scene.id,
          status: "started",
        });

        const started = performance.now();

        const candidate = next.scenes.find(
          (item) => item.scene.id === scene.id,
        );

        const audio = next.assets.find(
          (asset) => asset.id === candidate?.audioAssetId,
        );

        if (
          !candidate ||
          !candidate.captions.length ||
          audio?.kind !== "audio" ||
          audio.mimeType !== "audio/wav"
        )
          throw new Error("Measured authored illustrated narration required.");

        const cues = authoredIllustratedCues(scene.props, candidate.captions);

        const binding = IllustratedMotionBindingSchema.parse({
          origin: "creator",
          promptVersion: "authored-character-actions-v1",
          timingPrecision: "caption-segment",
          narration: scene.narration,
          source: {
            version: 1,
            revisionId: next.revisionId,
            sceneId: scene.id,
            audioAssetId: audio.id,
            audioSha256: audio.sha256,
            audioDurationMs: audio.durationMs,
            captions: candidate.captions,
            fps: next.format.fps,
            durationInFrames: candidate.durationInFrames,
            composition: scene.props,
            cues,
          },
        });

        next = VideoManifestSchema.parse({
          ...next,
          scenes: next.scenes.map((item) =>
            item.scene.id === scene.id
              ? { ...item, illustratedMotion: binding }
              : item,
          ),
        });

        if (scene.props.storybook?.direction?.compositionPlan?.coordinated) {
          const review = inspectEditorialProduction(binding.source);
          console.log(
            JSON.stringify({
              event: "media.editorial.review",
              revisionId: next.revisionId,
              sceneId: scene.id,
              ...review,
            }),
          );
        }
        options.onScene?.({
          sceneId: scene.id,
          status: "completed",
          attempts: 0,
          elapsedMs: Math.round(performance.now() - started),
        });

        await options.onSceneCompleted?.();
        continue;
      }
      options.onScene?.({ sceneId: scene.id, status: "started" });
      const started = performance.now();
      const result = await planIllustratedMotion(
        provider,
        next,
        scene.id,
        signal,
      ).catch((error: unknown) => {
        if (error instanceof AiError && !signal.aborted)
          throw new AutomaticChoreographyError(scene.id, error);
        throw error;
      });
      next = result.manifest;
      options.onScene?.({
        sceneId: scene.id,
        status: "completed",
        attempts: result.attempts,
        elapsedMs: Math.round(performance.now() - started),
      });
      await options.onSceneCompleted?.();
      continue;
    }
    if (
      scene.type === "diagram" &&
      "objectVersion" in scene.props &&
      !scene.actorArtwork &&
      (requiresArchitectureArtwork(scene.props) ||
        architectureArtworkForDiagram(scene.props, 2))
    ) {
      if (!architectureArtworkForDiagram(scene.props, 2))
        throw new UnsupportedArchitectureArtworkError(scene.id);
      next = bindArchitectureArtwork(next, scene.id, 2);
    }
    const candidate = next.scenes.find((item) => item.scene.id === scene.id)!;
    if (scene.type === "diagram" && scene.authoredMotion) {
      options.onScene?.({ sceneId: scene.id, status: "started" });
      const started = performance.now();
      try {
        next = bindChoreography(
          next,
          scene.id,
          {
            cues: resolveCaptionAnchors(
              candidate.captions,
              scene.authoredMotion.anchors,
            ),
          },
          { origin: "creator" },
        );
      } catch {
        throw new AutomaticChoreographyError(
          scene.id,
          new AiError(
            "SCHEMA_INVALID",
            "Authored phrase motion failed measured validation.",
          ),
        );
      }
      options.onScene?.({
        sceneId: scene.id,
        status: "completed",
        elapsedMs: Math.round(performance.now() - started),
        attempts: 0,
      });
      await options.onSceneCompleted?.();
      continue;
    }
    if (
      options.authoredOnly &&
      (scene.type !== "diagram" || !(scene.queueExample || scene.cacheExample))
    )
      throw new Error("Authored motion must not invoke automatic planning.");
    const eligibilityIssue = options.executionDirector
      ? executionEligibilityIssue(next, candidate)
      : undefined;
    if (options.executionDirector && !eligibilityIssue) {
      options.onScene?.({ sceneId: scene.id, status: "started" });
      const started = performance.now();
      const binding = await proposeExecutionBinding(
        provider,
        next,
        scene.id,
        signal,
      ).catch((error: unknown) => {
        if (error instanceof AiError && !signal.aborted)
          throw new AutomaticChoreographyError(scene.id, error);
        throw error;
      });
      if (binding) {
        next = VideoManifestSchema.parse({
          ...next,
          scenes: next.scenes.map((item) =>
            item.scene.id === scene.id
              ? { ...item, executionBinding: binding }
              : item,
          ),
        });
        options.onScene?.({
          sceneId: scene.id,
          status: "completed",
          executionDecision: "selected",
          elapsedMs: Math.round(performance.now() - started),
        });
        await options.onSceneCompleted?.();
        continue;
      }
      options.onScene?.({
        sceneId: scene.id,
        status: options.executionRequired ? "rejected" : "started",
        executionDecision: "declined",
        ...(options.executionRequired
          ? {
              code: "SCHEMA_INVALID",
              detail: "Model explicitly declined required execution.",
            }
          : {}),
      });
      if (options.executionRequired)
        throw new AutomaticChoreographyError(
          scene.id,
          new AiError(
            "SCHEMA_INVALID",
            "Required execution was explicitly declined.",
          ),
        );
    } else {
      if (options.executionRequired)
        throw new AutomaticChoreographyError(
          scene.id,
          new AiError(
            "INVALID_REQUEST",
            "Regenerated execution is no longer eligible.",
          ),
        );
      options.onScene?.({
        sceneId: scene.id,
        status: "started",
        ...(options.executionDirector
          ? {
              executionDecision: "ineligible" as const,
              detail: eligibilityIssue,
            }
          : {}),
      });
    }
    if (options.authoredOnly)
      throw new AutomaticChoreographyError(
        scene.id,
        new AiError(
          "SCHEMA_INVALID",
          "Structured authored execution did not compile.",
        ),
      );
    const started = performance.now();
    const result = await proposeNarrationChoreography(
      provider,
      { manifest: next, sceneId: entry.scene.id },
      {
        signal,
        compactLocal: options.compactLocal,
        onAttemptRejected: (rejection) =>
          options.onScene?.({
            sceneId: scene.id,
            status: "rejected",
            planningAttempt: rejection.attempt,
            code: rejection.code,
            detail: rejection.detail,
          }),
        technicalContinuity:
          scene.type === "diagram" && scene.visualIntent === "conceptual-v1"
            ? false
            : next.scenes.find((item) => item.scene.id === scene.id)
                  ?.architectureArtwork?.version === 2
              ? (options.technicalContinuity ?? TECHNICAL_CAUSAL_VERSION)
              : false,
      },
    ).catch((error: unknown) => {
      // Detailed execution qualification also exhausts its bounded scene
      // repair here. Do not restart the entire media job after that failure.
      if (
        (options.compactLocal || options.executionDirector) &&
        error instanceof AiError &&
        !signal.aborted
      )
        throw new AutomaticChoreographyError(scene.id, error);
      throw error;
    });
    signal.throwIfAborted();
    const bound = bindChoreography(
      next,
      entry.scene.id,
      { cues: result.cues },
      {
        origin: "ai",
        model: result.model,
        promptVersion: result.promptVersion,
        ...(result.continuity ? { continuity: result.continuity } : {}),
      },
    );
    const resolved = bound.scenes.find(
      (item) => item.scene.id === entry.scene.id,
    );
    if (
      !isDeepStrictEqual(
        resolved?.choreography?.objectAnimation,
        result.objectAnimation,
      )
    )
      throw new Error("Choreography compiler result changed.");
    next = bound;
    options.onScene?.({
      sceneId: scene.id,
      status: "completed",
      elapsedMs: Math.round(performance.now() - started),
      attempts: result.attempts,
      ...(result.recoveredPackets
        ? { recoveredPackets: result.recoveredPackets }
        : {}),
      ...(result.recoveredWindows
        ? { recoveredWindows: result.recoveredWindows }
        : {}),
    });
    await options.onSceneCompleted?.();
  }
  signal.throwIfAborted();
  if (
    options.requireStandardArtwork &&
    standardTechnicalArtworkIssue(next.scenes, true)
  )
    throw new UnsupportedArchitectureArtworkError(
      next.scenes.find((entry) => standardTechnicalArtworkIssue([entry], true))!
        .scene.id,
    );
  return next;
}
