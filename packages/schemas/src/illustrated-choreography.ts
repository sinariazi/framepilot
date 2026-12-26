import { z } from "zod";
import { resolveAuthoredCharacterAnchors } from "./authored-character-anchors.ts";
import { APPROVED_LOCAL_MODEL } from "./ai-models.ts";
import { captionBoundaryFrame } from "./caption-boundary-frame.ts";
import {
  IllustratedAssetAppearanceV1Schema,
  IllustratedCompositionV1Schema,
} from "./illustrated-composition.ts";
import { CaptionSchema } from "./media.ts";
import {
  IdSchema,
  LIMITS,
  MillisecondsSchema,
  hasDuplicateIds,
} from "./primitives.ts";

const anchor = {
  id: IdSchema,
  objectId: IdSchema,
  startCaptionId: IdSchema,
  endCaptionId: IdSchema,
};

export const IllustratedCueV1Schema = z.union([
  z.strictObject({
    ...anchor,
    type: z.literal("appearance"),
    appearance: IllustratedAssetAppearanceV1Schema,
  }),
  z.strictObject({
    ...anchor,
    type: z.enum(["highlight", "pulse", "scale", "rotate", "shake"]),
  }),
]);

export const IllustratedChoreographyV1Schema = z.strictObject({
  version: z.literal(1),
  revisionId: IdSchema,
  sceneId: IdSchema,
  audioAssetId: IdSchema,
  audioSha256: z.string().regex(/^[a-f0-9]{64}$/),
  audioDurationMs: MillisecondsSchema.min(1),
  captions: z.array(CaptionSchema).min(1).max(LIMITS.maxCaptionsPerScene),
  fps: z.union([z.literal(24), z.literal(30), z.literal(60)]),
  durationInFrames: z
    .number()
    .int()
    .positive()
    .max(LIMITS.maxSceneSeconds * 60),
  composition: IllustratedCompositionV1Schema,
  cues: z.array(IllustratedCueV1Schema).min(1).max(12),
});

export type IllustratedChoreographyV1 = z.infer<
  typeof IllustratedChoreographyV1Schema
>;

function channel(type: z.infer<typeof IllustratedCueV1Schema>["type"]) {
  return type === "pulse" ? "scale" : type;
}

// Unlike the sequential diagram compiler, illustrated cues may overlap on
// distinct property channels or objects. All windows use the FP-058 boundary
// convention. No model-supplied frame numbers or transforms are accepted.
export function compileIllustratedChoreographyV1(input: unknown) {
  const source = IllustratedChoreographyV1Schema.parse(input);
  const { captions, cues, composition, fps, durationInFrames } = source;
  if (
    durationInFrames > LIMITS.maxSceneSeconds * fps ||
    source.audioDurationMs > LIMITS.maxSceneSeconds * 1000 ||
    captionBoundaryFrame(source.audioDurationMs, fps) > durationInFrames ||
    hasDuplicateIds(captions) ||
    hasDuplicateIds(cues) ||
    captions.some(
      (caption, i) =>
        !caption.text.trim() ||
        caption.endMs > source.audioDurationMs ||
        (i > 0 && caption.startMs < captions[i - 1]!.endMs),
    )
  )
    throw new Error("Invalid measured illustrated narration source.");

  const indices = new Map(captions.map((caption, i) => [caption.id, i]));
  const objects = new Map(
    composition.objects.map((object) => [object.id, object]),
  );
  const events = cues.map((cue) => {
    const object = objects.get(cue.objectId);
    const start = indices.get(cue.startCaptionId);
    const end = indices.get(cue.endCaptionId);
    if (!object || start === undefined || end === undefined || start > end)
      throw new Error("Invalid illustrated cue reference or caption window.");
    if (cue.type === "appearance" && cue.appearance.kind !== object.kind)
      throw new Error("Illustrated cue appearance must match asset kind.");
    const startFrame = captionBoundaryFrame(captions[start]!.startMs, fps);
    const endFrame = captionBoundaryFrame(captions[end]!.endMs, fps);
    if (startFrame >= endFrame || endFrame > durationInFrames)
      throw new Error("Invalid illustrated cue frame window.");
    return { ...cue, startFrame, endFrame };
  });
  // Authored appearance transitions may share a caption start
  // even when their narration phrases are distinct. Use a later
  // measured boundary when available within the later anchor.
  if (composition.authoredCharacterActions) {
    const expected = authoredIllustratedCues(composition, captions);

    if (JSON.stringify(expected) === JSON.stringify(cues)) {
      for (let i = 0; i < events.length; i++) {
        const event = events[i]!;
        if (event.type !== "appearance") continue;

        const previous = events
          .slice(0, i)
          .filter(
            (prior) =>
              prior.type === "appearance" &&
              prior.objectId === event.objectId &&
              prior.endFrame > event.startFrame,
          );

        if (previous.length !== 1) continue;

        const prior = previous[0]!;
        const endIndex = indices.get(event.endCaptionId)!;
        const boundary = captionBoundaryFrame(captions[endIndex]!.startMs, fps);

        if (
          boundary > prior.startFrame &&
          boundary >= prior.endFrame &&
          boundary < event.endFrame
        ) {
          event.startFrame = boundary;
        }
      }
    }
  }

  events.sort((a, b) => a.startFrame - b.startFrame);
  for (const [i, event] of events.entries()) {
    if (
      events
        .slice(0, i)
        .some(
          (prior) =>
            prior.objectId === event.objectId &&
            channel(prior.type) === channel(event.type) &&
            prior.endFrame > event.startFrame,
        )
    )
      throw new Error("Overlapping illustrated action property channel.");
  }
  return { source, events };
}

// Measured plans are frozen separately from the approved storyboard.
export function authoredIllustratedCues(
  composition: z.infer<typeof IllustratedCompositionV1Schema>,
  captions: z.infer<typeof CaptionSchema>[],
) {
  if (!composition.authoredCharacterActions)
    throw new Error("Missing authored character actions.");

  return resolveAuthoredCharacterAnchors(
    composition.authoredCharacterActions,
    captions,
  ).map((action) =>
    IllustratedCueV1Schema.parse({
      id: action.id,
      objectId: action.objectId,
      startCaptionId: action.startCaptionId,
      endCaptionId: action.endCaptionId,
      type: "appearance",
      appearance: {
        kind: "person",
        expression: action.expression,
        pose: action.pose,
      },
    }),
  );
}

const bindingFields = {
  source: IllustratedChoreographyV1Schema,
  narration: z.string().min(1).max(LIMITS.maxNarrationChars),
  timingPrecision: z.literal("caption-segment"),
  continuity: z.literal("adjacent-identical-roster-v1").optional(),
};

export const IllustratedMotionBindingSchema = z
  .discriminatedUnion("origin", [
    z.strictObject({
      ...bindingFields,
      origin: z.literal("ai"),
      model: z.literal(APPROVED_LOCAL_MODEL),
      promptVersion: z.literal("illustrated-motion-v1/compact-local-v1"),
    }),
    z.strictObject({
      ...bindingFields,
      origin: z.literal("creator"),
      promptVersion: z.literal("authored-character-actions-v1"),
    }),
  ])
  .superRefine((binding, ctx) => {
    if (binding.origin !== "creator") return;

    try {
      const expected = authoredIllustratedCues(
        binding.source.composition,
        binding.source.captions,
      );

      if (JSON.stringify(expected) !== JSON.stringify(binding.source.cues))
        throw new Error("Authored character actions changed.");

      compileIllustratedChoreographyV1(binding.source);
    } catch {
      ctx.addIssue({
        code: "custom",
        path: ["source", "cues"],
        message: "Invalid or modified authored character-action binding.",
      });
    }
  });

export type IllustratedMotionBinding = z.infer<
  typeof IllustratedMotionBindingSchema
>;
