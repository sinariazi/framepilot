import { z } from "zod";
import { captionBoundaryFrame } from "./caption-boundary-frame.ts";
import { ChannelEditorialAssetKindSchema } from "./channel-editorial-assets.ts";
import { resolveChannelProfileV1 } from "./channel-profile.ts";
import { IllustratedAssetKindV1Schema } from "./illustrated-composition.ts";
import { IdSchema } from "./primitives.ts";
import { validateVisualPlanningSourceV1 } from "./visual-plan-v1.ts";

const shortText = z
  .string()
  .trim()
  .min(1)
  .max(48)
  .regex(/^[^\r\n]+$/);
const indexSchema = z.number().int().min(0).max(3);
export const ChannelSemanticAssetKindSchema = z.union([
  IllustratedAssetKindV1Schema,
  ChannelEditorialAssetKindSchema,
]);
export const SEMANTIC_COMMUNICATION_KINDS = [
  "browser",
  "server",
  "ai-agent",
  "tool",
  "gateway",
  "queue",
  "sensor",
] as const;
export const SemanticObjectStateSchema = z.enum([
  "neutral",
  "uncertain",
  "waiting",
  "timed-out",
  "recovering",
  "ready",
  "processing",
  "completed",
  "failed",
]);
const directedEvent = z.strictObject({
  kind: z.enum(["expected", "lost", "delivered"]),
  from: indexSchema,
  to: indexSchema,
  label: shortText,
});
const eventSchema = z.union([
  z.strictObject({ kind: z.literal("none") }),
  z.strictObject({ kind: z.literal("hold") }),
  directedEvent,
]);

// A separate authoring contract: neither a legacy scene artifact nor an
// approval. The renderer owns all coordinates and motion; no executable
// instructions, custom paths, URLs or model-supplied frame timings.
export const ChannelSemanticPlanV1Schema = z.strictObject({
  version: z.literal(1),
  kind: z.literal("channel-semantic-composition"),
  title: shortText,
  objects: z
    .array(
      z.strictObject({
        kind: ChannelSemanticAssetKindSchema,
        label: shortText,
      }),
    )
    .min(2)
    .max(4),
  cues: z
    .array(
      z.strictObject({
        captionId: IdSchema,
        updates: z
          .array(
            z.strictObject({
              object: indexSchema,
              state: SemanticObjectStateSchema,
            }),
          )
          .max(4),
        event: eventSchema,
        annotation: shortText.nullable(),
      }),
    )
    .min(2)
    .max(12),
});

export type ChannelSemanticPlanV1 = z.infer<typeof ChannelSemanticPlanV1Schema>;
type State = z.infer<typeof SemanticObjectStateSchema>;
type Event = z.infer<typeof directedEvent>;

// State updates are absolute and persistent, not an instruction to replay
// an action. A held event is never restarted. Measured gaps retain the
// preceding terminal frame, and leading silence has no authored event.
export function compileChannelSemanticPlanV1(
  profileInput: unknown,
  referenceInput: unknown,
  sourceInput: unknown,
  planInput: unknown,
) {
  const profile = resolveChannelProfileV1(profileInput, referenceInput);
  const { source } = validateVisualPlanningSourceV1(sourceInput);
  const plan = ChannelSemanticPlanV1Schema.parse(planInput);
  const allowed = new Set([
    ...profile.channel.visual.allowedAssets,
    ...(profile.channel.visual.editorialPack?.allowedAssets ?? []),
  ]);
  const endpoints = new Set<string>(SEMANTIC_COMMUNICATION_KINDS);
  if (
    plan.objects.some((object) => !allowed.has(object.kind)) ||
    new Set(plan.objects.map((object) => object.kind)).size !==
      plan.objects.length ||
    new Set(plan.objects.map((object) => object.label.toLowerCase())).size !==
      plan.objects.length
  )
    throw new Error("Invalid semantic composition asset roster.");
  if (
    plan.cues.length !== source.captions.length ||
    plan.cues.some((cue, i) => cue.captionId !== source.captions[i]!.id)
  )
    throw new Error("Exact ordered semantic caption coverage required.");

  const states: State[] = plan.objects.map(() => "neutral");
  let event: Event | null = null;
  let eventOrigin = -1;
  const phases = plan.cues.map((cue, index) => {
    const seen = new Set<number>();
    for (const update of cue.updates) {
      if (!plan.objects[update.object] || seen.has(update.object))
        throw new Error("Invalid or duplicate semantic object update.");
      seen.add(update.object);
      states[update.object] = update.state;
    }
    const selected = cue.event;
    if (selected.kind === "none") {
      event = null;
      eventOrigin = -1;
    } else if (selected.kind === "hold") {
      if (!event) throw new Error("Cannot hold an absent semantic event.");
    } else {
      if (
        selected.from === selected.to ||
        !plan.objects[selected.from] ||
        !plan.objects[selected.to] ||
        ![selected.from, selected.to].every((i) =>
          endpoints.has(plan.objects[i]!.kind),
        )
      )
        throw new Error("Invalid semantic communication endpoints.");
      event = selected;
      eventOrigin = index;
    }
    const caption = source.captions[index]!;
    return {
      startFrame: captionBoundaryFrame(caption.startMs, source.fps),
      activeEndFrame: captionBoundaryFrame(caption.endMs, source.fps),
      endFrame: source.captions[index + 1]
        ? captionBoundaryFrame(source.captions[index + 1]!.startMs, source.fps)
        : source.durationInFrames,
      states: [...states],
      event: event ? structuredClone(event) : null,
      eventOrigin,
      annotation: cue.annotation,
    };
  });

  function at(frame: number) {
    if (
      !Number.isInteger(frame) ||
      frame < 0 ||
      frame >= source.durationInFrames
    )
      throw new Error("Invalid semantic composition frame.");
    const index = phases.findIndex(
      (phase) => frame >= phase.startFrame && frame < phase.endFrame,
    );
    const phase = phases[index];
    const objects = plan.objects.map((object, i) => ({
      ...object,
      id: "object-" + i,
      state: phase?.states[i] ?? ("neutral" as const),
    }));
    const progress =
      !phase || !phase.event
        ? 0
        : phase.eventOrigin !== index ||
            phase.activeEndFrame - phase.startFrame === 1
          ? 1
          : Math.min(
              1,
              (frame - phase.startFrame) /
                Math.max(1, phase.activeEndFrame - phase.startFrame - 1),
            );
    return {
      objects,
      event: phase?.event ? structuredClone(phase.event) : null,
      annotation: phase?.annotation ?? null,
      progress,
    };
  }
  return {
    source: structuredClone(source),
    plan: structuredClone(plan),
    profile: structuredClone(profile),
    phases: structuredClone(phases),
    at,
  };
}
