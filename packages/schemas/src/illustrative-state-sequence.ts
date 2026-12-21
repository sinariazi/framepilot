import { z } from "zod";
import type { Caption } from "./media.ts";
import type { ObjectDiagramProps } from "./diagram-objects.ts";
import { IdSchema } from "./primitives.ts";
import {
  authoredMotionIssue,
  resolveCaptionAnchors,
} from "./authored-motion.ts";
import { allocateCaptionWindows } from "./caption-boundary-frame.ts";

// Bounded editorial data, not an execution model or proof of a factual claim.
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
// Editorial transport and occupancy, not a simulator or live telemetry.
const linkMode = z.enum(["idle", "pass", "blocked", "trial"]);
export const MechanismDetailSchema = z.strictObject({
  version: z.literal(1),
  composition: z
    .discriminatedUnion("layout", [
      z.strictObject({
        version: z.literal(1),
        layout: z.literal("open"),
        focus: z.array(IdSchema.nullable()).min(2).max(4),
      }),
      z.strictObject({
        version: z.literal(1),
        layout: z.literal("adaptive-open"),
        focus: z.array(IdSchema.nullable()).min(2).max(4),
        camera: z
          .array(z.array(IdSchema).min(1).max(2).nullable())
          .min(2)
          .max(4),
      }),
    ])
    .optional(),
  links: z
    .array(
      z.strictObject({
        from: IdSchema,
        to: IdSchema,
        openingMode: linkMode.optional(),
        phases: z
          .array(
            z.strictObject({
              mode: linkMode,
              packets: z.number().int().min(0).max(3),
            }),
          )
          .min(2)
          .max(4),
      }),
    )
    .min(1)
    .max(2),
  occupancy: z
    .array(
      z.strictObject({
        nodeId: IdSchema,
        label: text(22),
        capacity: z.number().int().min(1).max(6),
        openingUsed: z.number().int().min(0).max(6).optional(),
        used: z.array(z.number().int().min(0).max(6)).min(2).max(4),
      }),
    )
    .max(3),
});
export type MechanismDetail = z.infer<typeof MechanismDetailSchema>;

export const StateSequenceDetailSchema = z.strictObject({
  kind: z.literal("state-sequence-v1"),
  presentation: z.enum(["layered-actors-v1", "mechanism-board-v1"]).optional(),
  direction: z.literal("guided-v1").optional(),
  motion: z.literal("action-only-v1").optional(),
  mechanism: MechanismDetailSchema.optional(),
  continuity: z
    .strictObject({
      previousSceneId: IdSchema,
      opening: z
        .array(
          z.strictObject({
            nodeId: IdSchema,
            cell: z.strictObject({ text: text(26), tone }),
          }),
        )
        .min(2)
        .max(3),
    })
    .optional(),
  intro: text(100),
  steps: z
    .array(
      z.strictObject({
        label: text(22),
        phrase: text(160),
        summary: text(100),
        note: text(100),
      }),
    )
    .min(2)
    .max(4),
  rows: z
    .array(
      z.strictObject({
        nodeId: IdSchema,
        cells: z
          .array(z.strictObject({ text: text(26), tone }))
          .min(2)
          .max(4),
      }),
    )
    .min(2)
    .max(3),
});
export type StateSequenceDetail = z.infer<typeof StateSequenceDetailSchema>;

function anchors(detail: StateSequenceDetail) {
  return detail.steps.map((step) => ({
    type: "highlight" as const,
    nodeId: detail.rows[0]!.nodeId,
    phrase: step.phrase,
  }));
}
export function stateSequenceIssue(
  detail: StateSequenceDetail,
  narration: string,
  diagram: ObjectDiagramProps,
) {
  if (detail.direction && detail.presentation !== "mechanism-board-v1")
    return "Guided states require the mechanism board presentation.";
  const ids = new Set(detail.rows.map((row) => row.nodeId));
  if (
    diagram.groups.length ||
    ids.size !== detail.rows.length ||
    ids.size !== diagram.nodes.length ||
    diagram.nodes.some((node) => !ids.has(node.id))
  )
    return "State sequence requires one row per actual graph actor.";
  if (diagram.artworkPresentation && diagram.artworkPresentation.version !== 2)
    return "State sequence requires current standard artwork when bound.";
  if (
    detail.continuity &&
    (detail.presentation !== "mechanism-board-v1" ||
      detail.continuity.opening.length !== detail.rows.length ||
      detail.continuity.opening.some(
        (row, i) => row.nodeId !== detail.rows[i]?.nodeId,
      ))
  )
    return "Mechanism board continuity requires one ordered opening cell per actor.";
  const mechanism = detail.mechanism;
  if (
    detail.motion === "action-only-v1" &&
    mechanism?.composition?.layout === "adaptive-open" &&
    mechanism.composition.camera.some((group) => group !== null)
  )
    return "Action-only motion requires null camera groups; select a deliberate camera shot separately.";
  if (mechanism) {
    if (detail.presentation !== "mechanism-board-v1")
      return "Connected mechanisms require the mechanism board presentation.";
    if (
      mechanism.composition &&
      (mechanism.composition.focus.length !== detail.steps.length ||
        mechanism.composition.focus.some((id) => id !== null && !ids.has(id)))
    )
      return "Open composition requires one explicit focus actor or null per spoken phase.";
    if (
      mechanism.composition?.layout === "adaptive-open" &&
      (mechanism.composition.camera.length !== detail.steps.length ||
        mechanism.composition.camera.some(
          (group) =>
            group !== null &&
            (new Set(group).size !== group.length ||
              group.some((id) => !ids.has(id))),
        ))
    )
      return "Adaptive composition requires one explicit camera actor group or null per spoken phase.";
    const order = detail.rows.map((row) => row.nodeId);
    if (
      mechanism.links.length !== order.length - 1 ||
      diagram.edges.length !== mechanism.links.length ||
      mechanism.links.some(
        (link, i) =>
          link.from !== order[i] ||
          link.to !== order[i + 1] ||
          !diagram.edges.some((e) => e.from === link.from && e.to === link.to),
      )
    )
      return "Connected mechanisms require exactly the ordered adjacent directed graph edges.";
    if (
      mechanism.links.some(
        (link) =>
          link.phases.length !== detail.steps.length ||
          (link.openingMode !== undefined) !== !!detail.continuity ||
          link.phases.some(
            (p) =>
              (p.mode === "idle" && p.packets !== 0) ||
              (p.mode === "trial" && p.packets > 1),
          ),
      )
    )
      return "Each link needs explicit phase modes and bounded packets; idle cannot send and a trial is limited to one.";
    if (
      detail.steps.some(
        (_, i) =>
          mechanism.links.filter((link) => (link.phases[i]?.packets ?? 0) > 0)
            .length > 1,
      )
    )
      return "Connected mechanisms illustrate one moving link per spoken phase; use routed flow for concurrent traffic.";
    if (
      new Set(mechanism.occupancy.map((o) => o.nodeId)).size !==
        mechanism.occupancy.length ||
      mechanism.occupancy.some(
        (o) =>
          !ids.has(o.nodeId) ||
          o.used.length !== detail.steps.length ||
          (o.openingUsed !== undefined) !== !!detail.continuity ||
          o.used.some((n) => n > o.capacity) ||
          (o.openingUsed ?? 0) > o.capacity,
      )
    )
      return "Illustrative occupancy requires unique actors, explicit bounded counts and matching opening data.";
  }
  if (detail.rows.some((row) => row.cells.length !== detail.steps.length))
    return "Each actor needs one explicit cell per step.";
  if (
    new Set(detail.steps.map((step) => step.label)).size !== detail.steps.length
  )
    return "State sequence step labels must be distinct.";
  if (
    detail.steps.some(
      (step) => (step.phrase.match(/[\p{L}\p{N}]+/gu) ?? []).length < 2,
    )
  )
    return "Quote at least two spoken words per phase.";
  return authoredMotionIssue(
    { version: 1, anchors: anchors(detail) },
    narration,
    diagram,
    true,
  );
}

export function stateSequenceWindows(
  detail: StateSequenceDetail,
  captions: readonly Caption[],
  fps: number,
  durationInFrames: number,
) {
  return allocateCaptionWindows(
    captions,
    resolveCaptionAnchors(captions, anchors(detail)),
    fps,
    durationInFrames,
  );
}
