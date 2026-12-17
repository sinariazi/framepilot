import { z } from "zod";
import type { Caption } from "./media.ts";
import type { ObjectDiagramProps } from "./diagram-objects.ts";
import { authoredMotionIssue, resolveCaptionAnchors } from "./authored-motion.ts";
import { allocateCaptionWindows } from "./caption-boundary-frame.ts";

const text = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\x00-\x1f\x7f<>]+$/);
const tone = z.enum(["neutral", "accent", "pending", "success", "failure", "group"]);
const row = z.strictObject({
  label: text(22),
  tone,
  positions: z.array(z.number().min(0).max(1)).min(1).max(8),
});
const panel = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("timeline"), title: text(40), tone, rows: z.array(row).min(1).max(3) }),
  z.strictObject({ type: z.literal("statement"), title: text(40), tone, body: text(100) }),
]);

// Relative positions are illustrative data, never measured time or frame offsets.
export const ComparisonDetailSchema = z.strictObject({
  kind: z.literal("comparison-v1"),
  intro: text(100),
  phases: z.array(z.strictObject({
    phrase: text(160),
    summary: text(100),
    note: text(100),
    panels: z.array(panel).min(1).max(2),
  })).min(2).max(4),
});
export type ComparisonDetail = z.infer<typeof ComparisonDetailSchema>;

function anchors(detail: ComparisonDetail, nodeId: string) {
  return detail.phases.map(phase => ({ type: "highlight" as const, nodeId, phrase: phase.phrase }));
}
export function comparisonIssue(detail: ComparisonDetail, narration: string, diagram: ObjectDiagramProps) {
  if (diagram.groups.length || diagram.nodes.length < 2 || diagram.nodes.length > 4)
    return "Comparison requires two to four flat graph actors.";
  if (diagram.artworkPresentation && diagram.artworkPresentation.version !== 2)
    return "Comparison requires current standard artwork when bound.";
  for (const phase of detail.phases) {
    if ((phase.phrase.match(/[\p{L}\p{N}]+/gu) ?? []).length < 2)
      return "Quote at least two spoken words per phase.";
    if (new Set(phase.panels.map(p => p.title)).size !== phase.panels.length)
      return "Comparison panel titles must be distinct.";
    for (const p of phase.panels) {
      if (p.type !== "timeline") continue;
      if (new Set(p.rows.map(r => r.label)).size !== p.rows.length)
        return "Timeline row labels must be distinct within a panel.";
      if (p.rows.some(r => r.positions.some((n,i) => i > 0 && n - r.positions[i-1]! < .035)))
        return "Timeline event positions must be increasing and visually separated.";
    }
  }
  return authoredMotionIssue({ version: 1, anchors: anchors(detail, diagram.nodes[0]!.id) }, narration, diagram, true);
}
export function comparisonWindows(detail: ComparisonDetail, captions: readonly Caption[], fps: number, durationInFrames: number) {
  return allocateCaptionWindows(captions, resolveCaptionAnchors(captions, anchors(detail, "comparison")), fps, durationInFrames);
}
