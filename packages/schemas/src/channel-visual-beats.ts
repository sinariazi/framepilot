import { z } from "zod";
import { IdSchema } from "./primitives.ts";
import {
  SEMANTIC_COMMUNICATION_KINDS,
  type compileChannelSemanticPlanV1,
} from "./channel-semantic-plan.ts";

type Composition = ReturnType<typeof compileChannelSemanticPlanV1>;
type SemanticState = ReturnType<Composition["at"]>;
const index = z.number().int().min(0).max(3);
const phrase = z
  .string()
  .trim()
  .min(1)
  .max(48)
  .regex(/^[^\r\n]+$/);
const anchor = {
  captionId: IdSchema,
  boundary: z.enum(["start", "middle"]),
};
const beats = {
  establish:
    "Continue the selected world and its character/prop choreography across captions.",
  choice:
    "Show two real roster alternatives side by side, then emphasize the selected one.",
  goal: "Move a named assignment into a real roster actor's workspace.",
  operation:
    "Show one roster object's inspection, assembly or completion in a close shot.",
  communication:
    "Use an existing semantic transfer, or explicitly direct a short sequence of typed transfers on visible ports.",
  evidence: "Distinguish an observed result from what it does not establish.",
} as const;
export const channelVisualBeatCatalog = beats;
const transfer = z.strictObject({
  from: index,
  to: index,
  kind: z.enum(["delivered", "lost", "expected"]),
  label: phrase,
});
const beatSchema = z.union([
  z.strictObject({ ...anchor, kind: z.literal("establish") }),
  z.strictObject({
    ...anchor,
    kind: z.literal("choice"),
    options: z.array(index).length(2),
    selected: index,
  }),
  z.strictObject({
    ...anchor,
    kind: z.literal("goal"),
    actor: index,
    assignment: phrase,
  }),
  z.strictObject({
    ...anchor,
    kind: z.literal("operation"),
    object: index,
    action: z.enum(["inspect", "assemble", "complete"]),
  }),
  z.strictObject({
    ...anchor,
    kind: z.literal("communication"),
    transfers: z.array(transfer).min(1).max(3).nullable(),
  }),
  z.strictObject({
    ...anchor,
    kind: z.literal("evidence"),
    object: index,
    observed: phrase,
    limitation: phrase,
  }),
]);
export const ChannelVisualBeatTrackSchema = z.strictObject({
  version: z.literal([1, 2]),
  beats: z.array(beatSchema).min(1).max(14),
});
export type ChannelVisualBeatTrack = z.infer<
  typeof ChannelVisualBeatTrackSchema
>;
export type ChannelVisualBeat = z.infer<typeof beatSchema>;

const communication = new Set<string>(SEMANTIC_COMMUNICATION_KINDS);

export function compileChannelVisualBeats(
  composition: Composition,
  input: ChannelVisualBeatTrack,
) {
  const { source, plan, phases } = composition;
  const track = structuredClone(input);
  const find = (captionId: string) =>
    source.captions.findIndex((cue) => cue.id === captionId);
  const frameFor = ({ captionId, boundary }: ChannelVisualBeat) => {
    const phase = phases[find(captionId)];
    if (!phase)
      throw new Error("Visual beat must reference a measured caption.");
    return boundary === "start"
      ? phase.startFrame
      : phase.startFrame +
          Math.floor((phase.activeEndFrame - phase.startFrame) / 2);
  };
  const starts = track.beats.map(frameFor);
  if (
    track.beats[0]?.boundary !== "start" ||
    starts[0] !== phases[0]?.startFrame ||
    starts.some((start, i) => i > 0 && start <= starts[i - 1]!)
  )
    throw new Error(
      "Visual beats must start at the first caption and be strictly ordered.",
    );

  const label = (i: number) => plan.objects[i]!.label;
  const isEndpoint = (i: number) =>
    communication.has(plan.objects[i]?.kind ?? "");
  const windows = track.beats.map((beat, i) => {
    const start = starts[i]!;
    const end = starts[i + 1] ?? source.durationInFrames;
    const active = phases.filter(
      (phase) => phase.startFrame < end && phase.activeEndFrame > start,
    );
    const spokenEnd = Math.min(end, active.at(-1)?.activeEndFrame ?? end);
    const frames = spokenEnd - start;
    let words: string[] = [];
    switch (beat.kind) {
      case "choice":
        if (
          new Set(beat.options).size !== 2 ||
          !beat.options.includes(beat.selected) ||
          beat.options.some((object) => !plan.objects[object])
        )
          throw new Error(
            "Visual choice requires two distinct staged options and a valid selection.",
          );
        words = beat.options.map(label);
        break;
      case "goal":
        if (
          !plan.objects[beat.actor] ||
          (!isEndpoint(beat.actor) &&
            plan.objects[beat.actor]?.kind !== "person")
        )
          throw new Error("Visual goal requires a staged agent or person.");
        words = [beat.assignment];
        break;
      case "operation":
      case "evidence":
        if (
          !plan.objects[beat.object] ||
          plan.objects[beat.object]?.kind === "person"
        )
          throw new Error(
            "Visual operation or evidence requires a staged non-character asset.",
          );
        if (beat.kind === "evidence") words = [beat.observed, beat.limitation];
        break;
      case "communication":
        if (beat.transfers) {
          if (
            active.some(({ event }) => event !== null) ||
            beat.transfers.some(
              ({ from, to }) =>
                from === to || !isEndpoint(from) || !isEndpoint(to),
            )
          )
            throw new Error(
              "Explicit visual transfers require real endpoints without competing events.",
            );
          for (const step of beat.transfers) {
            if (
              frames / beat.transfers.length <
              Math.max(
                source.fps * 0.52,
                (step.label.split(/\s+/).length * source.fps) / 4,
              )
            )
              throw new Error("Visual transfer has insufficient display time.");
          }
        } else if (active.every(({ event }) => event === null)) {
          throw new Error("Visual communication requires a staged event.");
        }
        break;
      case "establish":
        break;
    }
    if (
      beat.kind !== "communication" &&
      beat.kind !== "establish" &&
      active.some(({ event }) => event !== null)
    )
      throw new Error("A visual beat cannot obscure a semantic transfer.");
    const minimum =
      beat.kind === "establish"
        ? 1
        : Math.ceil(
            source.fps *
              Math.max(
                0.58,
                words.join(" ").split(/\s+/).filter(Boolean).length / 4.5,
              ),
          );
    if (frames < minimum)
      throw new Error("Visual beat has insufficient display time.");
    return { start, end, spokenEnd };
  });

  // One timing rule for the renderer and its reviewer-facing evidence.
  const transferBoundary = (beatIndex: number, step: number, count: number) => {
    const { start, spokenEnd } = windows[beatIndex]!;
    return start + Math.ceil((step * (spokenEnd - start)) / count);
  };

  function at(frame: number) {
    const state = composition.at(frame);
    const i = Math.max(0, starts.filter((start) => start <= frame).length - 1);
    const beat = track.beats[i]!;
    const { start, spokenEnd } = windows[i]!;
    const progress = Math.max(
      0,
      Math.min(1, (frame - start) / Math.max(1, spokenEnd - start - 1)),
    );
    let directed: Pick<SemanticState, "event" | "progress"> | null = null;
    if (beat.kind === "communication" && beat.transfers) {
      const segmentEnd = (step: number) =>
        transferBoundary(i, step, beat.transfers!.length);
      const next = beat.transfers.findIndex(
        (_, i) => frame < segmentEnd(i + 1),
      );
      const step = next < 0 ? beat.transfers.length - 1 : next;
      const first = segmentEnd(step);
      const last = segmentEnd(step + 1) - 1;
      directed = {
        event: { ...beat.transfers[step]! },
        progress: Math.max(
          0,
          Math.min(1, (frame - first) / Math.max(1, last - first)),
        ),
      };
    }
    return { beat: structuredClone(beat), progress, state, directed, index: i };
  }
  // Lazily describe the actual authored beat/transfer visible during each
  // spoken caption. Split at the same half-open boundaries as at(), including
  // mid-caption cuts and transfers spanning captions. No caption keywords,
  // provider verdicts or topic-specific motion; do not infer coverage here.
  function captionEvidence() {
    const cuts = new Set<number>();
    for (const [i, beat] of track.beats.entries()) {
      const { start, end, spokenEnd } = windows[i]!;
      cuts.add(start);
      cuts.add(end);
      cuts.add(spokenEnd);
      if (beat.kind === "communication" && beat.transfers)
        for (let step = 1; step < beat.transfers.length; step++)
          cuts.add(transferBoundary(i, step, beat.transfers.length));
    }
    return phases.map((phase, i) => {
      const start = phase.startFrame;
      const end = phase.activeEndFrame;
      const bounds = [
        start,
        ...[...cuts].filter((cut) => cut > start && cut < end),
        end,
      ].sort((a, b) => a - b);
      const segments = bounds.slice(0, -1).map((fromFrame, j) => {
        const toFrameExclusive = bounds[j + 1]!;
        const first = at(fromFrame);
        const last = at(toFrameExclusive - 1);
        const event =
          first.beat.kind === "communication" ||
          first.beat.kind === "establish"
            ? (first.directed?.event ?? first.state.event)
            : null;
        const transfer = event
          ? {
              ...event,
              origin: first.directed ? "explicit-beat" : "semantic-event",
              progressStart: first.directed?.progress ?? first.state.progress,
              progressEnd: last.directed?.progress ?? last.state.progress,
            }
          : undefined;
        return {
          fromFrame,
          toFrameExclusive,
          beatIndex: first.index,
          action:
            first.beat.kind === "communication"
              ? { kind: "communication" as const }
              : first.beat,
          ...(transfer ? { transfer } : {}),
        };
      });
      return { captionId: source.captions[i]!.id, segments };
    });
  }
  return { track: structuredClone(track), windows, at, captionEvidence };
}
export type ChannelVisualBeatFrame = ReturnType<
  ReturnType<typeof compileChannelVisualBeats>["at"]
>;
