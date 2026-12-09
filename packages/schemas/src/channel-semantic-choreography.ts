import { z } from "zod";
import { IdSchema } from "./primitives.ts";
import type { compileChannelSemanticPlanV1 } from "./channel-semantic-plan.ts";

export const ChannelSemanticChoreographyV1Schema = z.strictObject({
  version: z.literal(1),
  kind: z.literal("channel-semantic-choreography"),
  cues: z
    .array(
      z.strictObject({
        captionId: IdSchema,
        shot: z.enum(["wide", "focus", "event", "recap"]),
        focus: z.number().int().min(0).max(3).nullable(),
      }),
    )
    .min(2)
    .max(12),
});

export type ChannelSemanticChoreographyV1 = z.infer<
  typeof ChannelSemanticChoreographyV1Schema
>;

// Presentation instructions never change the underlying events, states,
// narration, asset roster or measured timing of the semantic composition.
export function compileChannelSemanticChoreographyV1(
  composition: ReturnType<typeof compileChannelSemanticPlanV1>,
  input: unknown,
) {
  const track = ChannelSemanticChoreographyV1Schema.parse(input);
  const { phases, plan, source } = structuredClone({
    phases: composition.phases,
    plan: composition.plan,
    source: composition.source,
  });
  if (
    track.cues.length !== phases.length ||
    track.cues.some((cue, i) => cue.captionId !== source.captions[i]!.id)
  )
    throw new Error("Exact ordered choreography caption coverage required.");
  for (const [i, cue] of track.cues.entries()) {
    if (
      (cue.shot === "focus" &&
        (cue.focus === null || !plan.objects[cue.focus])) ||
      (cue.shot !== "focus" && cue.focus !== null) ||
      (cue.shot === "event" && !phases[i]!.event)
    )
      throw new Error("Invalid semantic choreography shot.");
  }

  const wide = { shot: "wide" as const, focus: null };
  function at(frame: number) {
    // Use the same validated frame domain as the underlying composition.
    const semantic = composition.at(frame);
    const index = phases.findIndex(
      (phase) => frame >= phase.startFrame && frame < phase.endFrame,
    );
    const current = track.cues[index] ?? wide;
    const previous = track.cues[index - 1] ?? wide;
    const phase = phases[index];
    const transitionFrames = phase
      ? Math.min(
          Math.max(1, Math.round(source.fps * 0.4)),
          Math.max(1, phase.activeEndFrame - phase.startFrame - 1),
        )
      : 1;
    const linear =
      phase && phase.activeEndFrame - phase.startFrame > 1
        ? Math.min(1, (frame - phase.startFrame) / transitionFrames)
        : 1;
    const mix = linear * linear * (3 - 2 * linear);
    const clocks = semantic.objects.map((object, objectIndex) => {
      if (object.kind !== "clock" || index < 0) return null;
      if (object.state !== "waiting" && object.state !== "timed-out")
        return null;
      let start = index;
      while (start > 0 && phases[start - 1]!.states[objectIndex] === "waiting")
        start--;
      let end = start;
      while (
        end < phases.length &&
        phases[end]!.states[objectIndex] === "waiting"
      )
        end++;
      const startFrame = phases[start]!.startFrame;
      const endFrame = phases[end]?.startFrame ?? source.durationInFrames;
      return object.state === "timed-out"
        ? 1
        : Math.min(
            1,
            (frame - startFrame) / Math.max(1, endFrame - startFrame),
          );
    });
    return {
      shot: current.shot,
      focus: current.focus,
      previousShot: previous.shot,
      previousFocus: previous.focus,
      mix,
      clocks,
      captionIndex: index,
      captionCount: phases.length,
    };
  }
  return { track: structuredClone(track), at };
}
