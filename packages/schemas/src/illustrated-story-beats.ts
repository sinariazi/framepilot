import { z } from "zod";
import { captionBoundaryFrame } from "./caption-boundary-frame.ts";
import { CaptionSchema } from "./media.ts";
import { hasDuplicateIds, IdSchema, LIMITS } from "./primitives.ts";

const timingSourceSchema = z.strictObject({
  captions: z.array(CaptionSchema).min(1).max(LIMITS.maxCaptionsPerScene),
  fps: z.union([z.literal(24), z.literal(30), z.literal(60)]),
  durationInFrames: z
    .number()
    .int()
    .positive()
    .max(LIMITS.maxSceneSeconds * 60),
});

export const IllustratedStoryBeatsV1Schema = z.strictObject({
  version: z.literal(1),
  beats: z
    .array(
      z.strictObject({
        id: IdSchema,
        captionId: IdSchema,
        boundary: z.enum(["start", "middle", "end"]),
      }),
    )
    .min(1)
    .max(12),
});

export type IllustratedStoryBeatsV1 = z.infer<
  typeof IllustratedStoryBeatsV1Schema
>;

// Closed timing vocabulary for creator-authored semantic visual beats.
// Midpoints are editorial subdivisions, not measured word timestamps.
// The same frame conversion as FP-058 is used for every caption boundary.
export function compileIllustratedStoryBeatsV1(
  sourceInput: unknown,
  planInput: unknown,
) {
  const { captions, fps, durationInFrames } =
    timingSourceSchema.parse(sourceInput);
  const plan = IllustratedStoryBeatsV1Schema.parse(planInput);
  if (
    durationInFrames > LIMITS.maxSceneSeconds * fps ||
    hasDuplicateIds(captions) ||
    hasDuplicateIds(plan.beats) ||
    captions.some(
      (caption, index) =>
        !caption.text.trim() ||
        captionBoundaryFrame(caption.endMs, fps) > durationInFrames ||
        captionBoundaryFrame(caption.startMs, fps) >=
          captionBoundaryFrame(caption.endMs, fps) ||
        (index > 0 && caption.startMs < captions[index - 1]!.endMs),
    )
  )
    throw new Error("Invalid illustrated story timing source.");

  const byId = new Map(captions.map((caption) => [caption.id, caption]));
  const starts = plan.beats.map((beat) => {
    const caption = byId.get(beat.captionId);
    if (!caption) throw new Error("Unknown illustrated story caption.");
    const start = captionBoundaryFrame(caption.startMs, fps);
    const end = captionBoundaryFrame(caption.endMs, fps);
    switch (beat.boundary) {
      case "start":
        return start;
      case "middle":
        return Math.floor((start + end) / 2);
      case "end":
        return end;
    }
  });
  const beats = plan.beats.map((beat, index) => {
    const startFrame = starts[index]!;
    const endFrame = starts[index + 1] ?? durationInFrames;
    if (startFrame >= endFrame || endFrame > durationInFrames)
      throw new Error("Story beats must have strictly ordered frame ranges.");
    return { ...beat, startFrame, endFrame };
  });

  function at(frame: number) {
    if (!Number.isInteger(frame) || frame < 0 || frame >= durationInFrames)
      throw new Error("Invalid illustrated story frame.");
    const beforeStart = frame < beats[0]!.startFrame;
    const index = beforeStart
      ? 0
      : beats.findIndex(
          (beat) => frame >= beat.startFrame && frame < beat.endFrame,
        );
    const beat = beats[index]!;
    const progress = beforeStart
      ? 0
      : beat.endFrame - beat.startFrame === 1
        ? 1
        : (frame - beat.startFrame) /
          (beat.endFrame - beat.startFrame - 1);
    return { ...beat, index, beforeStart, progress };
  }

  return { beats: beats.map((beat) => ({ ...beat })), at };
}
