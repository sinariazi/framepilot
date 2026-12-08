import { z } from "zod";
import { captionBoundaryFrame } from "./caption-boundary-frame.ts";
import {
  compileIndexedVisualActions,
  validateVisualPlanningSourceV1,
  VisualPlanV1Schema,
} from "./visual-plan-v1.ts";

export const VisualPlanV2Schema = VisualPlanV1Schema.omit({
  version: true,
  beats: true,
}).extend({
  version: z.literal(2),
  beats: z
    .array(z.array(VisualPlanV1Schema.shape.beats.element).min(1).max(3))
    .min(2)
    .max(12),
});

export type VisualPlanV2 = z.infer<typeof VisualPlanV2Schema>;

// Equal frame subdivisions are editorial timing, not word alignment.
// During caption gaps and trailing padding the final action holds its end
// position. Persistent state (including clocks) continues until changed.
export function compileVisualPlanV2(sourceInput: unknown, planInput: unknown) {
  const { source } = validateVisualPlanningSourceV1(sourceInput);
  const plan = VisualPlanV2Schema.parse(planInput);
  if (plan.beats.length !== source.captions.length)
    throw new Error("Provide one ordered action group per caption.");
  const beats = source.captions.flatMap((caption, index) => {
    const group = plan.beats[index]!;
    const start = captionBoundaryFrame(caption.startMs, source.fps);
    const end = captionBoundaryFrame(caption.endMs, source.fps);
    const span = end - start;
    if (group.length > span)
      throw new Error("Insufficient measured frames for selected actions.");
    return group.map((_, subIndex) => ({
      id: "beat-" + index + "-" + subIndex,
      captionId: caption.id,
      boundary: "start" as const,
      startFrame: start + Math.floor((span * subIndex) / group.length),
      endFrame: start + Math.floor((span * (subIndex + 1)) / group.length),
    }));
  });
  const activeEnds = beats.map((beat) => beat.endFrame);
  // Extend only the last phase of each caption across gaps, not its motion.
  for (const [index, beat] of beats.entries())
    beat.endFrame = beats[index + 1]?.startFrame ?? source.durationInFrames;

  const timing = {
    beats,
    at(frame: number) {
      if (
        !Number.isInteger(frame) ||
        frame < 0 ||
        frame >= source.durationInFrames
      )
        throw new Error("Invalid illustrated story frame.");
      const beforeStart = frame < beats[0]!.startFrame;
      const index = beforeStart
        ? 0
        : beats.findIndex(
            (beat) => frame >= beat.startFrame && frame < beat.endFrame,
          );
      const beat = beats[index]!;
      const span = activeEnds[index]! - beat.startFrame;
      const progress = beforeStart
        ? 0
        : span === 1
          ? 1
          : Math.min(1, (frame - beat.startFrame) / (span - 1));
      return { ...beat, index, beforeStart, progress };
    },
  };
  const compiled = compileIndexedVisualActions(
    source,
    { ...plan, beats: plan.beats.flat() },
    timing,
  );
  return {
    ...compiled,
    plan: structuredClone(plan),
    beats: compiled.beats.map((beat, index) => ({
      ...beat,
      activeEndFrame: activeEnds[index]!,
    })),
  };
}
