import { z } from "zod";
import { IdSchema } from "./primitives.ts";
import type { Caption } from "./media.ts";
import type { ObjectDiagramProps } from "./diagram-objects.ts";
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
const row = z.strictObject({
  label: text(22),
  tone,
  positions: z.array(z.number().min(0).max(1)).min(1).max(8),
});
const panel = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("timeline"),
    title: text(40),
    tone,
    rows: z.array(row).min(1).max(3),
  }),
  z.strictObject({
    type: z.literal("statement"),
    title: text(40),
    tone,
    body: text(100),
  }),
]);

// Relative positions are illustrative data, never measured time or frame offsets.
export const ComparisonDetailSchema = z.strictObject({
  kind: z.literal("comparison-v1"),
  intro: text(100),
  phases: z
    .array(
      z.strictObject({
        phrase: text(160),
        summary: text(100),
        note: text(100),
        panels: z.array(panel).min(1).max(2),
      }),
    )
    .min(2)
    .max(4),
});
export type ComparisonDetail = z.infer<typeof ComparisonDetailSchema>;

// V2 adds bounded, inert evidence panels. No code execution, live
// telemetry, source fetching, arbitrary markup or automatic factual verification.
const codeLine = z
  .string()
  .max(48)
  .regex(/^[^\x00-\x1f\x7f]*$/);
const provenance = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("illustrative") }),
  z.strictObject({ kind: z.literal("creator-provided"), source: text(70) }),
]);
const codePanel = z.strictObject({
  type: z.literal("code"),
  title: text(40),
  tone,
  language: text(20),
  lines: z.array(codeLine).min(1).max(6),
  highlightLines: z.array(z.number().int().min(1).max(6)).max(6),
});
const recordsPanel = z.strictObject({
  type: z.literal("records"),
  title: text(40),
  tone,
  provenance,
  columns: z.array(text(24)).min(2).max(3),
  rows: z
    .array(z.array(text(30)).min(2).max(3))
    .min(1)
    .max(4),
  highlightRows: z.array(z.number().int().min(1).max(4)).max(4),
});
const metricsPanel = z.strictObject({
  type: z.literal("metrics"),
  title: text(40),
  tone,
  // Descriptive signals, intentionally no fabricated numerical readings.
  items: z
    .array(z.strictObject({ label: text(32), meaning: text(64), tone }))
    .min(1)
    .max(3),
});
const unitStackPanel = z.strictObject({
  type: z.literal("unit-stack-v1"),
  title: text(40),
  tone,
  provenance,
  unit: text(24),
  rows: z
    .array(
      z.strictObject({
        label: text(22),
        count: z.number().int().min(0).max(16),
        tone,
      }),
    )
    .min(1)
    .max(3),
});
export type UnitStackPanel = z.infer<typeof unitStackPanel>;
const extendedPanel = z.discriminatedUnion("type", [
  ...panel.options,
  codePanel,
  recordsPanel,
  metricsPanel,
  unitStackPanel,
]);
export type EvidencePanel =
  | z.infer<typeof codePanel>
  | z.infer<typeof recordsPanel>
  | z.infer<typeof metricsPanel>
  | UnitStackPanel;
export const ExtendedComparisonDetailSchema = z.strictObject({
  kind: z.literal("comparison-v2"),
  presentation: z.enum(["instructional-v1", "integrated-v1"]).optional(),
  framing: z.enum(["open-focus-v1", "foreground-v1"]).optional(),
  motion: z.literal("action-only-v1").optional(),
  intro: text(100),
  phases: z
    .array(
      z.strictObject({
        phrase: text(160),
        summary: text(100),
        note: text(100),
        panels: z.array(extendedPanel).min(1).max(2),
        focus: z
          .strictObject({
            actorId: IdSchema,
            transfer: z
              .strictObject({ from: IdSchema, to: IdSchema })
              .optional(),
          })
          .optional(),
      }),
    )
    .min(2)
    .max(4),
});
export type ExtendedComparisonDetail = z.infer<
  typeof ExtendedComparisonDetailSchema
>;
export type IllustrativeComparisonDetail =
  ComparisonDetail | ExtendedComparisonDetail;

function anchors(detail: IllustrativeComparisonDetail, nodeId: string) {
  return detail.phases.map((phase) => ({
    type: "highlight" as const,
    nodeId,
    phrase: phase.phrase,
  }));
}
export function comparisonIssue(
  detail: IllustrativeComparisonDetail,
  narration: string,
  diagram: ObjectDiagramProps,
) {
  if (
    diagram.groups.length ||
    diagram.nodes.length < 2 ||
    diagram.nodes.length > 4
  )
    return "Comparison requires two to four flat graph actors.";
  if (diagram.artworkPresentation && diagram.artworkPresentation.version !== 2)
    return "Comparison requires current standard artwork when bound.";
  if (
    detail.kind === "comparison-v2" &&
    detail.phases.some((phase) =>
      phase.panels.some((p) => p.type === "unit-stack-v1"),
    )
  ) {
    let previous: UnitStackPanel | undefined;
    for (const phase of detail.phases) {
      const current = phase.panels[0];
      if (phase.panels.length !== 1 || current?.type !== "unit-stack-v1")
        return "Unit stacks require one full-width unit stack in every phase.";
      if (
        new Set(current.rows.map((row) => row.label)).size !==
        current.rows.length
      )
        return "Unit stack row labels must be distinct.";
      if (
        previous &&
        (previous.unit !== current.unit ||
          previous.title !== current.title ||
          previous.provenance.kind !== current.provenance.kind ||
          (previous.provenance.kind === "creator-provided" &&
            current.provenance.kind === "creator-provided" &&
            previous.provenance.source !== current.provenance.source) ||
          previous.rows.some((row, i) => row.label !== current.rows[i]?.label))
      )
        return "Unit stacks must retain unit, title, provenance and ordered row identities.";
      previous = current;
    }
  }
  if (
    detail.kind === "comparison-v2" &&
    (detail.presentation === "instructional-v1" ||
      detail.presentation === "integrated-v1")
  ) {
    for (const phase of detail.phases) {
      const current = phase.panels[0];
      if (
        phase.panels.length !== 1 ||
        (current?.type !== "code" && current?.type !== "statement")
      )
        return "Instructional presentation requires one code or statement panel per phase.";
      if (
        current.type === "code" &&
        current.lines.some((line) => !/^[ -~]{0,34}$/.test(line))
      )
        return "Instructional code requires printable ASCII lines of at most 34 characters.";
    }
  }
  if (detail.kind === "comparison-v2") {
    const integrated = detail.presentation === "integrated-v1";
    if (detail.framing && !integrated)
      return "Open focus framing requires integrated presentation.";
    if (
      integrated &&
      (diagram.nodes.length !== 2 || diagram.edges.length !== 1)
    )
      return "Integrated presentation requires exactly two actors and one directed edge.";
    for (const phase of detail.phases) {
      if (!integrated && phase.focus)
        return "Focus requires integrated presentation.";
      if (integrated) {
        const focus = phase.focus;
        if (!focus || !diagram.nodes.some((n) => n.id === focus.actorId))
          return "Each integrated phase requires an existing focused actor.";
        const transfer = focus.transfer;
        if (
          transfer &&
          (transfer.to !== focus.actorId ||
            transfer.from === transfer.to ||
            !diagram.edges.some(
              (e) => e.from === transfer.from && e.to === transfer.to,
            ))
        )
          return "Integrated transfer must follow the declared directed edge and reach the focused actor.";
      }
    }
  }
  for (const phase of detail.phases) {
    if ((phase.phrase.match(/[\p{L}\p{N}]+/gu) ?? []).length < 2)
      return "Quote at least two spoken words per phase.";
    if (new Set(phase.panels.map((p) => p.title)).size !== phase.panels.length)
      return "Comparison panel titles must be distinct.";
    for (const p of phase.panels) {
      if (p.type === "code" || p.type === "records" || p.type === "metrics") {
        if (phase.panels.length !== 1)
          return "Evidence panels require the full phase width for legibility.";
        if (
          p.type === "code" &&
          (!p.lines.some((line) => line.trim()) ||
            new Set(p.highlightLines).size !== p.highlightLines.length ||
            p.highlightLines.some((i) => i > p.lines.length))
        )
          return "Code highlights must select distinct existing lines.";
        if (
          p.type === "records" &&
          (new Set(p.columns).size !== p.columns.length ||
            p.rows.some((row) => row.length !== p.columns.length) ||
            new Set(p.highlightRows).size !== p.highlightRows.length ||
            p.highlightRows.some((i) => i > p.rows.length))
        )
          return "Record rows must match distinct columns and existing highlight indices.";
        if (
          p.type === "metrics" &&
          new Set(p.items.map((item) => item.label)).size !== p.items.length
        )
          return "Metric labels must be distinct.";
      }
      if (p.type !== "timeline") continue;
      if (new Set(p.rows.map((r) => r.label)).size !== p.rows.length)
        return "Timeline row labels must be distinct within a panel.";
      if (
        p.rows.some((r) =>
          r.positions.some((n, i) => i > 0 && n - r.positions[i - 1]! < 0.035),
        )
      )
        return "Timeline event positions must be increasing and visually separated.";
    }
  }
  return authoredMotionIssue(
    { version: 1, anchors: anchors(detail, diagram.nodes[0]!.id) },
    narration,
    diagram,
    true,
  );
}
export function comparisonWindows(
  detail: IllustrativeComparisonDetail,
  captions: readonly Caption[],
  fps: number,
  durationInFrames: number,
) {
  return allocateCaptionWindows(
    captions,
    resolveCaptionAnchors(captions, anchors(detail, "comparison")),
    fps,
    durationInFrames,
  );
}
