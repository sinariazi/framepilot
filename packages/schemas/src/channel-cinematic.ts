import { z } from "zod";
import { channelEditorialWorlds } from "./channel-editorial-assets.ts";
import { IllustratedPersonAppearanceV1Schema } from "./illustrated-composition.ts";
import { IdSchema } from "./primitives.ts";
import type { compileChannelSemanticPlanV1 } from "./channel-semantic-plan.ts";

const start = { fromCaptionId: IdSchema };
export const CinematicTrackSchema = z.union([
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

  if (track.world === "illustrated-study-v1") {
    let holding = false;
    for (const { action, camera } of track.shots) {
      if (
        (holding &&
          ["pick-up", "consider", "notice-phone", "start-work"].includes(
            action,
          )) ||
        (!holding && ["put-down", "use-phone"].includes(action)) ||
        (camera === "phone" &&
          !["pick-up", "use-phone", "put-down"].includes(action))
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
