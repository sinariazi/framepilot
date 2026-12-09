import { z } from "zod";
import { IdSchema } from "./primitives.ts";
import type { compileChannelSemanticPlanV1 } from "./channel-semantic-plan.ts";
import type { compileChannelSemanticChoreographyV1 } from "./channel-semantic-choreography.ts";

const selection = z.enum([
  "default",
  "comparison",
  "cause-effect",
  "feedback-loop",
]);
export const ChannelEditorialLayoutV1Schema = z.strictObject({
  version: z.literal(1),
  kind: z.literal("channel-editorial-layout"),
  cues: z
    .array(
      z.strictObject({
        captionId: IdSchema,
        layout: selection,
        order: z.array(z.number().int().min(0).max(3)).max(4),
      }),
    )
    .min(2)
    .max(12),
});

export type ChannelEditorialLayoutV1 = z.infer<
  typeof ChannelEditorialLayoutV1Schema
>;
export type EditorialLayoutSelection = {
  layout: Exclude<z.infer<typeof selection>, "default">;
  order: number[];
};

// A separate opt-in authoring track. Order explicitly expresses relationships;
// no causal, comparative or cyclic relationship is inferred from asset names.
export function compileChannelEditorialLayoutV1(
  composition: ReturnType<typeof compileChannelSemanticPlanV1>,
  choreography: ReturnType<typeof compileChannelSemanticChoreographyV1>,
  input: unknown,
) {
  const track = ChannelEditorialLayoutV1Schema.parse(input);
  const { phases, plan, source } = composition;
  if (
    track.cues.length !== phases.length ||
    track.cues.some((cue, i) => cue.captionId !== source.captions[i]!.id)
  )
    throw new Error(
      "Exact ordered editorial layout caption coverage required.",
    );
  for (const [i, cue] of track.cues.entries()) {
    if (cue.layout === "default") {
      if (cue.order.length !== 0)
        throw new Error("Default editorial layout has no order.");
      continue;
    }
    const count = plan.objects.length;
    if (phases[i]!.event || choreography.track.cues[i]?.shot !== "wide")
      throw new Error(
        "Editorial relationship layouts require a non-transfer wide shot.",
      );
    if (
      cue.order.length !== count ||
      new Set(cue.order).size !== count ||
      cue.order.some((index) => !plan.objects[index]) ||
      (cue.layout === "comparison" && count !== 2) ||
      (cue.layout === "feedback-loop" && count < 3)
    )
      throw new Error("Invalid editorial relationship roster.");
  }

  function at(frame: number): EditorialLayoutSelection | null {
    composition.at(frame);
    const index = phases.findIndex(
      (phase) => frame >= phase.startFrame && frame < phase.endFrame,
    );
    const cue = track.cues[index];
    if (!cue || cue.layout === "default") return null;
    return { layout: cue.layout, order: [...cue.order] };
  }
  return { track: structuredClone(track), at };
}
