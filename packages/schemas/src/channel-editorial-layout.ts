import { z } from "zod";
import { IdSchema } from "./primitives.ts";
import {
  ChannelVisualBeatTrackSchema,
  compileChannelVisualBeats,
} from "./channel-visual-beats.ts";
import {
  CinematicTrackSchema,
  compileCinematicTrack,
} from "./channel-cinematic.ts";
import {
  IllustratedAssetAppearanceV1Schema,
  type IllustratedAssetAppearanceV1,
} from "./illustrated-composition.ts";
import type { compileChannelSemanticPlanV1 } from "./channel-semantic-plan.ts";
import type { compileChannelSemanticChoreographyV1 } from "./channel-semantic-choreography.ts";

export const EditorialDeskActionSchema = z.enum(["pause", "phone", "work"]);
export type EditorialDeskAction = z.infer<typeof EditorialDeskActionSchema>;

const selection = z.enum([
  "default",
  "comparison",
  "cause-effect",
  "feedback-loop",
  "internal-mechanism",
  "character-story",
]);

export const ChannelEditorialLayoutV1Schema = z.strictObject({
  version: z.literal(1),
  kind: z.literal("channel-editorial-layout"),
  cinematic: CinematicTrackSchema.optional(),
  visualBeats: ChannelVisualBeatTrackSchema.optional(),
  cues: z
    .array(
      z.strictObject({
        captionId: IdSchema,
        layout: selection,
        order: z.array(z.number().int().min(0).max(3)).max(4),
        appearance: IllustratedAssetAppearanceV1Schema.optional(),
        stablePair: z.literal(true).optional(),
        trace: z.literal(true).optional(),
        spaciousLoop: z.literal(true).optional(),
        deskAction: EditorialDeskActionSchema.optional(),
        personAppearance: IllustratedAssetAppearanceV1Schema.optional(),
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
  appearance?: Extract<IllustratedAssetAppearanceV1, { kind: "person" }>;
  stablePair?: true;
  trace?: true;
  spaciousLoop?: true;
  deskAction?: EditorialDeskAction;
  personAppearance?: Extract<IllustratedAssetAppearanceV1, { kind: "person" }>;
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
  const visualBeats = track.visualBeats
    ? compileChannelVisualBeats(composition, track.visualBeats)
    : undefined;
  const cutawayObjects = new Set(
    visualBeats?.track.beats.flatMap((beat) =>
      beat.kind === "choice"
        ? beat.options
        : beat.kind === "evidence" || beat.kind === "operation"
          ? [beat.object]
          : [],
    ),
  );
  const cinematic = track.cinematic
    ? compileCinematicTrack(composition, track.cinematic, cutawayObjects)
    : undefined;
  if (visualBeats && !composition.profile.channel.visual.editorialPack)
    throw new Error("Visual beats require a profile-approved editorial pack.");
  if (
    visualBeats &&
    !cinematic &&
    visualBeats.track.beats.some(({ kind }) => kind === "establish")
  )
    throw new Error("A visual establishing beat needs a cinematic world.");
  if (
    track.cues.length !== phases.length ||
    track.cues.some((cue, i) => cue.captionId !== source.captions[i]!.id)
  )
    throw new Error(
      "Exact ordered editorial layout caption coverage required.",
    );
  for (const [i, cue] of track.cues.entries()) {
    const character = cue.layout === "character-story";
    const relationship =
      cue.layout === "cause-effect" || cue.layout === "feedback-loop";
    if (
      cue.stablePair &&
      (cue.layout !== "cause-effect" || plan.objects.length !== 2)
    )
      throw new Error("Stable pair requires a two-object causal arrangement.");
    if (cue.trace && !relationship)
      throw new Error("Trace requires an explicitly directed relationship.");
    if (
      cue.spaciousLoop &&
      (cue.layout !== "feedback-loop" || plan.objects.length !== 3)
    )
      throw new Error(
        "Spacious loop requires a three-object feedback arrangement.",
      );
    if (cue.deskAction && !character)
      throw new Error("Desk action requires a character-story layout.");
    if (
      cue.personAppearance !== undefined &&
      (!relationship ||
        cue.personAppearance.kind !== "person" ||
        plan.objects.filter((object) => object.kind === "person").length !== 1)
    )
      throw new Error(
        "Relationship character appearance requires exactly one person.",
      );
    if (
      character
        ? cue.appearance?.kind !== "person"
        : cue.appearance !== undefined
    )
      throw new Error(
        "Editorial character appearance must be explicit and character-only.",
      );
    if (cue.layout === "default") {
      if (cue.order.length !== 0)
        throw new Error("Default editorial layout has no order.");
      continue;
    }
    if (cinematic || visualBeats)
      throw new Error("Cinematic shots cannot mix with card layouts.");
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
      (cue.layout === "feedback-loop" && count < 3) ||
      (character &&
        (plan.objects[cue.order[0]!]?.kind !== "person" ||
          cue.order
            .slice(1)
            .some((index) => plan.objects[index]?.kind === "person"))) ||
      (cue.layout === "internal-mechanism" &&
        (plan.objects[cue.order[0]!]?.kind === "person" ||
          cue.order.some((index) => plan.objects[index]?.kind === "person")))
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
    return {
      layout: cue.layout,
      order: [...cue.order],
      ...(cue.stablePair ? { stablePair: cue.stablePair } : {}),
      ...(cue.trace ? { trace: cue.trace } : {}),
      ...(cue.spaciousLoop ? { spaciousLoop: cue.spaciousLoop } : {}),
      ...(cue.deskAction ? { deskAction: cue.deskAction } : {}),
      ...(cue.personAppearance?.kind === "person"
        ? { personAppearance: structuredClone(cue.personAppearance) }
        : {}),
      ...(cue.appearance?.kind === "person"
        ? { appearance: structuredClone(cue.appearance) }
        : {}),
    };
  }
  if (
    (cinematic || visualBeats) &&
    choreography.track.cues.some(
      ({ shot }) => shot !== "wide" && shot !== "event",
    )
  )
    throw new Error("Cinematic shots own the camera.");
  return { track: structuredClone(track), at, cinematic, visualBeats };
}
