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
export const StateSequenceDetailSchema = z.strictObject({
  kind: z.literal("state-sequence-v1"),
  presentation: z.enum(["layered-actors-v1", "mechanism-board-v1"]).optional(),
  direction: z.literal("guided-v1").optional(),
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
