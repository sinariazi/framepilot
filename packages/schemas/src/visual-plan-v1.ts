import { z } from "zod";
import {
  IllustratedAssetKindV1Schema,
  type IllustratedAssetAppearanceV1,
  type IllustratedAssetKindV1,
} from "./illustrated-composition.ts";
import { IllustratedChoreographyV1Schema } from "./illustrated-choreography.ts";
import { compileIllustratedStoryBeatsV1 } from "./illustrated-story-beats.ts";

export const VISUAL_ACTIONS_V1 = [
  "show",
  "think",
  "worry",
  "relief",
  "avoid",
  "begin",
  "load",
  "ready",
  "fail",
  "process",
  "complete",
  "activate",
  "overload",
  "wait",
  "stop",
  "send",
  "lose",
] as const;

export const VisualPlanningSourceV1Schema =
  IllustratedChoreographyV1Schema.omit({
    composition: true,
    cues: true,
  }).extend({
    captions: IllustratedChoreographyV1Schema.shape.captions.min(2).max(12),
  });

export type VisualPlanningSourceV1 = z.infer<
  typeof VisualPlanningSourceV1Schema
>;

const objectIndex = z.number().int().min(0).max(3);
export const VisualPlanV1Schema = z.strictObject({
  version: z.literal(1),
  title: z
    .string()
    .min(1)
    .max(60)
    .regex(/^[^\r\n]+$/)
    .regex(/\S/),
  objects: z
    .array(
      z.strictObject({
        kind: IllustratedAssetKindV1Schema,
        label: z
          .string()
          .min(1)
          .max(24)
          .regex(/^[^\r\n]+$/)
          .regex(/\S/),
      }),
    )
    .min(2)
    .max(4),
  beats: z
    .array(
      z.strictObject({
        object: objectIndex,
        action: z.enum(VISUAL_ACTIONS_V1),
        target: objectIndex.nullable(),
      }),
    )
    .min(2)
    .max(12),
});
export type VisualPlanV1 = z.infer<typeof VisualPlanV1Schema>;
export type VisualActionV1 = (typeof VISUAL_ACTIONS_V1)[number];

export const VISUAL_ACTION_KINDS_V1 = {
  show: ["browser", "server", "brain", "clock", "person"],
  think: ["person"],
  worry: ["person"],
  relief: ["person"],
  avoid: ["person"],
  begin: ["person"],
  load: ["browser"],
  ready: ["browser"],
  fail: ["browser", "server"],
  process: ["server"],
  complete: ["server"],
  activate: ["brain"],
  overload: ["brain"],
  wait: ["clock"],
  stop: ["clock"],
  send: ["browser", "server"],
  lose: ["browser", "server"],
} as const satisfies Record<VisualActionV1, readonly IllustratedAssetKindV1[]>;

function appearance(
  kind: IllustratedAssetKindV1,
  action: VisualActionV1,
): IllustratedAssetAppearanceV1 | undefined {
  switch (action) {
    case "think":
      return { kind: "person", expression: "confused", pose: "thinking" };
    case "worry":
      return { kind: "person", expression: "sad", pose: "concerned" };
    case "relief":
      return { kind: "person", expression: "happy", pose: "neutral" };
    case "avoid":
      return { kind: "person", expression: "neutral", pose: "neutral" };
    case "begin":
      return { kind: "person", expression: "determined", pose: "pointing" };
    case "load":
      return { kind: "browser", state: "loading" };
    case "ready":
      return { kind: "browser", state: "loaded" };
    case "fail":
      return kind === "browser"
        ? { kind: "browser", state: "error" }
        : { kind: "server", state: "error" };
    case "process":
      return { kind: "server", state: "processing" };
    case "complete":
      return { kind: "server", state: "completed" };
    case "activate":
      return { kind: "brain", state: "active" };
    case "overload":
      return { kind: "brain", state: "overloaded" };
    case "wait":
      return { kind: "clock", state: "running" };
    case "stop":
      return { kind: "clock", state: "idle" };
    default:
      return undefined;
  }
}

export function validateVisualPlanningSourceV1(input: unknown) {
  const source = VisualPlanningSourceV1Schema.parse(input);
  if (
    source.audioDurationMs > 120000 ||
    Math.ceil((source.audioDurationMs * source.fps) / 1000) >
      source.durationInFrames ||
    source.captions.some((caption) => caption.endMs > source.audioDurationMs)
  )
    throw new Error("Invalid measured visual planning source.");
  const timing = compileIllustratedStoryBeatsV1(
    {
      captions: source.captions,
      fps: source.fps,
      durationInFrames: source.durationInFrames,
    },
    {
      version: 1,
      beats: source.captions.map((caption, i) => ({
        id: "beat-" + i,
        captionId: caption.id,
        boundary: "start",
      })),
    },
  );
  return { source, timing };
}

export function compileVisualPlanV1(sourceInput: unknown, planInput: unknown) {
  const { source, timing } = validateVisualPlanningSourceV1(sourceInput);
  const plan = VisualPlanV1Schema.parse(planInput);
  if (plan.beats.length !== source.captions.length)
    throw new Error("Provide exactly one visual beat per caption.");
  return compileIndexedVisualActions(source, plan, timing);
}

// Internal shared action validation and persistent frame state. V1 timing
// remains unchanged; V2 supplies its own caption subdivisions.
export function compileIndexedVisualActions<
  P extends Pick<VisualPlanV1, "objects" | "title" | "beats">,
>(
  source: VisualPlanningSourceV1,
  plan: P,
  timing: ReturnType<typeof validateVisualPlanningSourceV1>["timing"],
) {
  const used = new Set<number>();
  for (const beat of plan.beats) {
    const object = plan.objects[beat.object];
    const target = beat.target === null ? undefined : plan.objects[beat.target];
    const allowed: readonly IllustratedAssetKindV1[] =
      VISUAL_ACTION_KINDS_V1[beat.action];
    if (!object || !allowed.includes(object.kind))
      throw new Error("Visual action is incompatible with its object.");
    const pair = ["send", "lose", "avoid", "begin"].includes(beat.action);
    if (pair) {
      if (!target || beat.target === beat.object)
        throw new Error("Visual action requires a distinct target.");
      if (
        beat.action === "send" || beat.action === "lose"
          ? !["browser", "server"].includes(target.kind)
          : target.kind !== "browser"
      )
        throw new Error("Visual action has an incompatible target.");
    } else if (beat.target !== null)
      throw new Error("Single-object action must have a null target.");
    used.add(beat.object);
    if (beat.target !== null) used.add(beat.target);
  }
  if (used.size !== plan.objects.length)
    throw new Error("Every selected object must participate in a beat.");
  if (
    new Set(plan.objects.map((object) => object.label.trim().toLowerCase()))
      .size !== plan.objects.length
  )
    throw new Error("Visual object labels must be distinct.");

  function at(frame: number) {
    const current = timing.at(frame);
    const states = plan.objects.map((object, index) => {
      let state: IllustratedAssetAppearanceV1 | undefined;
      let clockFrames = 0;
      let clockStart = 0;
      for (let i = 0; i <= current.index && !current.beforeStart; i++) {
        const beat = plan.beats[i]!;
        if (beat.object !== index) continue;
        const next = appearance(object.kind, beat.action);
        if (!next) continue;
        const start = timing.beats[i]!.startFrame;
        if (state?.kind === "clock" && state.state === "running")
          clockFrames += start - clockStart;
        clockStart = start;
        state = next;
      }
      if (state?.kind === "clock" && state.state === "running")
        clockFrames += frame - clockStart;
      return {
        ...object,
        id: "object-" + index,
        appearance: state,
        clockAngle:
          object.kind === "clock"
            ? (clockFrames * 180) / source.fps
            : undefined,
      };
    });
    return {
      ...current,
      ...plan.beats[current.index]!,
      objects: states,
    };
  }
  return {
    source: structuredClone(source),
    plan: structuredClone(plan),
    beats: structuredClone(timing.beats),
    at,
  };
}
