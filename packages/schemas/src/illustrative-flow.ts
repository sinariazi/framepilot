import { z } from "zod";
import type { Caption } from "./media.ts";
import {
  ObjectDiagramPropsSchema,
  type ObjectDiagramProps,
} from "./diagram-objects.ts";
import { IdSchema } from "./primitives.ts";
import {
  authoredMotionIssue,
  resolveCaptionAnchors,
} from "./authored-motion.ts";
import { allocateCaptionWindows } from "./caption-boundary-frame.ts";

const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\x00-\x1f\x7f<>]+$/);
const tone = z.enum([
  "neutral",
  "accent",
  "pending",
  "success",
  "failure",
  "group",
]);
const phase = { phrase: text(160), summary: text(100), note: text(100) };

const transfer = {
  from: IdSchema,
  to: IdSchema,
  tokenIds: z.array(IdSchema).min(1).max(6),
};
const holdPhase = z.strictObject({ type: z.literal("hold"), ...phase });
const transferPhase = z.strictObject({
  type: z.literal("transfer"),
  ...phase,
  ...transfer,
});
const parallelPhase = z.strictObject({
  type: z.literal("parallel"),
  ...phase,
  transfers: z.array(z.strictObject(transfer)).min(2).max(3),
});
const token = { id: IdSchema, label: text(6), nodeId: IdSchema };
const shared = {
  intro: text(100),
  actors: z
    .array(z.strictObject({ nodeId: IdSchema, role: text(26), tone }))
    .min(2)
    .max(4),
  tokens: z.array(z.strictObject(token)).min(1).max(6),
};
// V1 is unchanged. V2 opts into the canonical routed diagram layout
// and simultaneous illustrative movement, not broker execution semantics.
export const FlowDetailSchema = z.strictObject({
  kind: z.literal("flow-v1"),
  ...shared,
  phases: z
    .array(z.discriminatedUnion("type", [holdPhase, transferPhase]))
    .min(2)
    .max(6),
});
export type FlowDetail = z.infer<typeof FlowDetailSchema>;
export const RoutedFlowDetailSchema = z.strictObject({
  kind: z.literal("flow-v2"),
  direction: z.literal("guided-v1").optional(),
  motion: z.literal("action-only-v1").optional(),
  framing: z.literal("foreground-v1").optional(),
  // Actor existence is independent of traffic. Omit for historical reveal.
  initialActorIds: z.array(IdSchema).min(1).max(4).optional(),
  ...shared,
  // Omitted = inventory already present before narration. A positive, one-based
  // phase selects the exact existing measured spoken event that introduces it.
  tokens: z
    .array(
      z.strictObject({
        ...token,
        introducedInPhase: z.number().int().min(1).max(6).optional(),
      }),
    )
    .min(1)
    .max(6),
  // Optional presentation-only groupings of existing flat graph actors.
  // They do not change the original semantic graph or its artwork binding.
  groups: z
    .array(
      z.strictObject({
        id: IdSchema,
        label: text(40),
        nodeIds: z.array(IdSchema).min(2).max(4),
      }),
    )
    .max(2),
  phases: z
    .array(
      z.discriminatedUnion("type", [holdPhase, transferPhase, parallelPhase]),
    )
    .min(2)
    .max(6),
});
export type RoutedFlowDetail = z.infer<typeof RoutedFlowDetailSchema>;
export type IllustrativeFlowDetail = FlowDetail | RoutedFlowDetail;

export function flowTokenIntroductionPhase(
  token: IllustrativeFlowDetail["tokens"][number],
) {
  return "introducedInPhase" in token ? token.introducedInPhase : undefined;
}

export function flowTransfers(p: IllustrativeFlowDetail["phases"][number]) {
  return p.type === "hold" ? [] : p.type === "parallel" ? p.transfers : [p];
}

// Feed the existing grouped-layout schema, not a second routing grammar.
// Artwork remains pinned on the original diagram and is drawn from it.
export function routedFlowLayoutInput(
  detail: RoutedFlowDetail,
  diagram: ObjectDiagramProps,
) {
  const members = detail.groups.flatMap((g) => g.nodeIds);
  if (
    new Set(members).size !== members.length ||
    members.some((id) => !diagram.nodes.some((n) => n.id === id))
  )
    throw Error("Flow groups must contain distinct existing graph actors.");
  if (!detail.groups.length) return ObjectDiagramPropsSchema.parse(diagram);
  return ObjectDiagramPropsSchema.parse({
    ...diagram,
    artworkPresentation: undefined,
    nodes: diagram.nodes.map((n) => ({
      ...n,
      groupId: detail.groups.find((g) => g.nodeIds.includes(n.id))?.id,
    })),
    groups: detail.groups.map((g) => ({ id: g.id, label: g.label })),
  });
}

function anchors(detail: IllustrativeFlowDetail, nodeId: string) {
  return detail.phases.map((p) => ({
    type: "highlight" as const,
    nodeId,
    phrase: p.phrase,
  }));
}

export function flowIssue(
  detail: IllustrativeFlowDetail,
  narration: string,
  diagram: ObjectDiagramProps,
) {
  const ids = diagram.nodes.map((n) => n.id);
  if (
    diagram.groups.length ||
    ids.length !== detail.actors.length ||
    new Set(detail.actors.map((a) => a.nodeId)).size !== ids.length ||
    detail.actors.some((a, i) => a.nodeId !== ids[i])
  )
    return "Flow requires one ordered actor per flat graph node.";
  if (diagram.artworkPresentation && diagram.artworkPresentation.version !== 2)
    return "Flow requires current standard artwork when bound.";
  // The bounded linear layout deliberately excludes crossing and long routes.
  // More complex topology belongs to a separately qualified shared layout.
  if (
    detail.kind === "flow-v1" &&
    diagram.edges.some(
      (e) => Math.abs(ids.indexOf(e.from) - ids.indexOf(e.to)) !== 1,
    )
  )
    return "Flow supports only adjacent directed routes in graph order.";
  if (detail.kind === "flow-v2") {
    if (detail.framing && detail.direction !== "guided-v1")
      return "Foreground framing requires guided flow direction.";
    if (
      detail.initialActorIds &&
      (detail.direction !== "guided-v1" ||
        new Set(detail.initialActorIds).size !==
          detail.initialActorIds.length ||
        detail.initialActorIds.some((id) => !ids.includes(id)))
    )
      return "Opening actors require guided flow and distinct existing graph actor IDs.";
    try {
      routedFlowLayoutInput(detail, diagram);
    } catch {
      return "Invalid routed flow presentation groups.";
    }
  }
  if (
    new Set(detail.tokens.map((t) => t.id)).size !== detail.tokens.length ||
    new Set(detail.tokens.map((t) => t.label)).size !== detail.tokens.length ||
    detail.tokens.some((t) => !ids.includes(t.nodeId))
  )
    return "Illustrative tokens need unique identities, labels and actual initial actors.";
  if (
    detail.tokens.some(
      (t) => (flowTokenIntroductionPhase(t) ?? 0) > detail.phases.length,
    )
  )
    return "Token introduction must reference an existing spoken flow phase.";
  const locations = new Map(
    detail.tokens
      .filter((t) => flowTokenIntroductionPhase(t) === undefined)
      .map((t) => [t.id, t.nodeId]),
  );
  if (detail.kind === "flow-v2" && detail.direction === "guided-v1") {
    const reached = new Set([
      ...(detail.initialActorIds ?? []),
      ...detail.tokens.map((t) => t.nodeId),
      ...detail.phases.flatMap((p) =>
        flowTransfers(p).flatMap((t) => [t.from, t.to]),
      ),
    ]);
    if (detail.actors.some((a) => !reached.has(a.nodeId)))
      return "Guided flow requires each actor to be initially visible or participate in an authored token or transfer.";
  }
  if (!detail.phases.some((p) => p.type !== "hold"))
    return "Flow requires at least one explicit transfer.";
  for (const [index, p] of detail.phases.entries()) {
    for (const token of detail.tokens)
      if (flowTokenIntroductionPhase(token) === index + 1)
        locations.set(token.id, token.nodeId);
    if ((p.phrase.match(/[\p{L}\p{N}]+/gu) ?? []).length < 2)
      return "Quote at least two spoken words per phase.";
    const transfers = flowTransfers(p);
    const movingIds = transfers.flatMap((t) => t.tokenIds);
    if (
      new Set(movingIds).size !== movingIds.length ||
      new Set(transfers.map((t) => t.from + ":" + t.to)).size !==
        transfers.length ||
      transfers.some(
        (t) =>
          !diagram.edges.some((e) => e.from === t.from && e.to === t.to) ||
          t.tokenIds.some((id) => locations.get(id) !== t.from),
      )
    )
      return "Transfers require distinct tokens at their actual sources and distinct declared routes.";
    for (const t of transfers)
      for (const id of t.tokenIds) locations.set(id, t.to);
  }
  return authoredMotionIssue(
    { version: 1, anchors: anchors(detail, ids[0]!) },
    narration,
    diagram,
    true,
  );
}

export function flowWindows(
  detail: IllustrativeFlowDetail,
  captions: readonly Caption[],
  fps: number,
  durationInFrames: number,
) {
  const windows = allocateCaptionWindows(
    captions,
    resolveCaptionAnchors(captions, anchors(detail, detail.actors[0]!.nodeId)),
    fps,
    durationInFrames,
  );
  for (const [i, p] of detail.phases.entries()) {
    const w = windows[i]!;
    if (
      flowTransfers(p).some(
        (t) => w.endFrame - w.startFrame < 2 * t.tokenIds.length,
      )
    )
      throw Error(
        "Measured flow phase needs at least two frames per illustrative token transfer.",
      );
  }
  return windows;
}
