import { z } from "zod";
import {
  channelEditorialWorlds,
  cinematicBackdrops,
  cinematicSystemRole,
  CinematicBackdropSchema,
  CinematicCastSchema,
} from "./channel-editorial-assets.ts";
import { IllustratedPersonAppearanceV1Schema } from "./illustrated-composition.ts";
import { IdSchema } from "./primitives.ts";
import type { compileChannelSemanticPlanV1 } from "./channel-semantic-plan.ts";

const start = { fromCaptionId: IdSchema };
const systemShot = z.strictObject({
  ...start,
  camera: z.enum(["workspace", "controller", "exchange", "tool"]),
  intake: z.boolean(),
});
export const CinematicTrackSchema = z.union([
  z.strictObject({
    world: z.literal("system-workspace-v2"),
    backdrop: CinematicBackdropSchema,
    shots: z.array(systemShot).min(1).max(8),
  }),
  z.strictObject({
    world: z.literal("illustrated-study-v2"),
    backdrop: CinematicBackdropSchema,
    cast: CinematicCastSchema,
    task: z.enum(["laptop", "notebook", "book", "document"]),
    prop: z.enum(["phone", "mug"]).nullable(),
    shots: z
      .array(
        z.strictObject({
          ...start,
          camera: z.enum(["room", "person", "prop", "task"]),
          action: z.enum([
            "consider",
            "notice-prop",
            "pick-up",
            "use-prop",
            "put-down",
            "start-work",
            "gesture",
          ]),
          expression: IllustratedPersonAppearanceV1Schema.shape.expression,
        }),
      )
      .min(1)
      .max(8),
  }),
  z.strictObject({
    world: z.literal("system-workspace-v1"),
    shots: z
      .array(
        z.strictObject({
          ...start,
          camera: z.enum(["workspace", "controller", "exchange", "tool"]),
          intake: z.boolean(),
        }),
      )
      .min(1)
      .max(8),
  }),
  z.strictObject({
    world: z.literal("illustrated-study-v1"),
    shots: z
      .array(
        z.strictObject({
          ...start,
          camera: z.enum(["room", "person", "phone", "task"]),
          action: z.enum([
            "consider",
            "notice-phone",
            "pick-up",
            "use-phone",
            "put-down",
            "start-work",
          ]),
          expression: IllustratedPersonAppearanceV1Schema.shape.expression,
        }),
      )
      .min(1)
      .max(8),
  }),
]);
export type CinematicTrack = z.infer<typeof CinematicTrackSchema>;

export function compileCinematicTrack(
  composition: ReturnType<typeof compileChannelSemanticPlanV1>,
  input: CinematicTrack,
  cutawayObjects: ReadonlySet<number> = new Set(),
) {
  const track = structuredClone(input);
  const { profile, source, phases, plan } = composition;
  const catalog = channelEditorialWorlds[track.world];
  if (
    !profile.channel.visual.editorialPack?.allowedWorlds?.includes(track.world)
  )
    throw new Error("Cinematic world is not allowed by the channel profile.");
  const kinds = plan.objects.map(({ kind }) => kind);
  const allowed: readonly string[] = [...catalog.required, ...catalog.optional];
  if (
    catalog.required.some((kind) => !kinds.includes(kind)) ||
    kinds.some((kind) => !allowed.includes(kind))
  )
    throw new Error("Cinematic world requires compatible actors and props.");
  const starts = track.shots.map(({ fromCaptionId }) =>
    source.captions.findIndex(({ id }) => id === fromCaptionId),
  );
  if (
    starts[0] !== 0 ||
    starts.some((index, i) => index < 0 || (i > 0 && index <= starts[i - 1]!))
  )
    throw new Error("Cinematic shots must start at ordered measured captions.");

  if ("backdrop" in track) {
    const scenery = profile.channel.visual.editorialPack?.scenery;
    const family = track.world === "system-workspace-v2" ? "system" : "study";
    if (
      !scenery?.backdrops.includes(track.backdrop) ||
      cinematicBackdrops[track.backdrop].family !== family
    )
      throw new Error(
        "Cinematic backdrop is not allowed by the channel profile.",
      );
    if (track.world === "system-workspace-v2") {
      const processors = kinds.filter(
        (kind) => cinematicSystemRole(kind) === "processor",
      );
      const endpoints = kinds.filter(
        (kind) => cinematicSystemRole(kind) === "endpoint",
      );
      if (processors.length !== 1 || endpoints.length !== 1)
        throw new Error(
          "Cinematic system requires one processor and one endpoint.",
        );
      const pair = new Set([
        kinds.indexOf(processors[0]!),
        kinds.indexOf(endpoints[0]!),
      ]);
      if (
        phases.some(
          ({ event }) =>
            event !== null && (!pair.has(event.from) || !pair.has(event.to)),
        )
      )
        throw new Error("Cinematic event endpoints do not match system roles.");
    } else {
      if (
        track.cast !== scenery.cast ||
        !kinds.includes(track.task) ||
        (track.prop !== null && !kinds.includes(track.prop)) ||
        kinds.some(
          (kind, i) =>
            !["person", track.task, track.prop, "clock"].includes(kind) &&
            !cutawayObjects.has(i),
        )
      )
        throw new Error(
          "Cinematic cast or prop binding does not match the scene.",
        );
    }
  }

  if (
    track.world === "illustrated-study-v1" ||
    track.world === "illustrated-study-v2"
  ) {
    let holding = false;
    for (const { action, camera } of track.shots) {
      const usesProp = [
        "notice-phone",
        "notice-prop",
        "pick-up",
        "use-phone",
        "use-prop",
        "put-down",
      ].includes(action);
      if (
        track.world === "illustrated-study-v2" &&
        (usesProp || camera === "prop") &&
        track.prop === null
      )
        throw new Error("Cinematic action requires the selected prop.");
      if (
        (holding &&
          [
            "pick-up",
            "consider",
            "notice-phone",
            "notice-prop",
            "start-work",
            "gesture",
          ].includes(action)) ||
        (!holding && ["put-down", "use-phone", "use-prop"].includes(action)) ||
        ((camera === "phone" || camera === "prop") &&
          !["pick-up", "use-phone", "use-prop", "put-down"].includes(action))
      )
        throw new Error("Cinematic character action breaks prop continuity.");
      if (action === "pick-up") holding = true;
      if (action === "put-down") holding = false;
    }
  } else {
    if (
      track.shots.some((shot, i) => {
        const active = phases.slice(starts[i], starts[i + 1]);
        return (
          (shot.intake && active.some(({ event }) => event !== null)) ||
          (track.world === "system-workspace-v2" &&
            (shot.camera === "controller" || shot.camera === "tool") &&
            active.some(({ event }) => event !== null)) ||
          (shot.camera === "exchange" &&
            active.every(({ event }) => event === null))
        );
      })
    )
      throw new Error(
        "Cinematic mechanism shot does not match the directed event.",
      );
  }

  const cutFrames = starts.map((i) => phases[i]!.startFrame);
  function at(frame: number) {
    const index = Math.max(
      0,
      cutFrames.filter((cut) => cut <= frame).length - 1,
    );
    const start = cutFrames[index]!;
    const activeEnd =
      phases[(starts[index + 1] ?? phases.length) - 1]!.activeEndFrame;
    const elapsed = Math.max(
      0,
      (Math.min(frame, activeEnd - 1) - start) / source.fps,
    );
    const progress = (seconds: number) =>
      Math.min(
        1,
        elapsed /
          Math.max(
            1 / source.fps,
            Math.min(seconds, (activeEnd - start - 1) / source.fps),
          ),
      );
    if (track.world === "system-workspace-v2")
      return {
        world: track.world,
        backdrop: track.backdrop,
        shot: track.shots[index]!,
        previous: track.shots[index - 1],
        elapsed,
        progress,
      };
    if (track.world === "illustrated-study-v2")
      return {
        world: track.world,
        backdrop: track.backdrop,
        cast: track.cast,
        task: track.task,
        prop: track.prop,
        shot: track.shots[index]!,
        previous: track.shots[index - 1],
        elapsed,
        progress,
      };
    if (track.world === "illustrated-study-v1")
      return {
        world: track.world,
        shot: track.shots[index]!,
        previous: track.shots[index - 1],
        elapsed,
        progress,
      };
    return {
      world: track.world,
      shot: track.shots[index]!,
      previous: track.shots[index - 1],
      elapsed,
      progress,
    };
  }
  return { track, at, cutFrames };
}
export type CinematicFrame = ReturnType<
  ReturnType<typeof compileCinematicTrack>["at"]
>;
