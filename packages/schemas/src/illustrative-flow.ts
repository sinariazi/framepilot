import { z } from "zod";
import type { Caption } from "./media.ts";
import type { ObjectDiagramProps } from "./diagram-objects.ts";
import { IdSchema } from "./primitives.ts";
import { authoredMotionIssue, resolveCaptionAnchors } from "./authored-motion.ts";
import { allocateCaptionWindows } from "./caption-boundary-frame.ts";

const text = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\x00-\x1f\x7f<>]+$/);
const tone = z.enum(["neutral", "accent", "pending", "success", "failure", "group"]);
const phase = { phrase: text(160), summary: text(100), note: text(100) };

// A finite illustrative token roster, not a workload simulation, delivery
// protocol, or replacement for the existing execution lifecycle compiler.
export const FlowDetailSchema = z.strictObject({
  kind: z.literal("flow-v1"),
  intro: text(100),
  actors: z.array(z.strictObject({ nodeId: IdSchema, role: text(26), tone })).min(2).max(4),
  tokens: z.array(z.strictObject({ id: IdSchema, label: text(6), nodeId: IdSchema })).min(1).max(6),
  phases: z.array(z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("hold"), ...phase }),
    z.strictObject({ type: z.literal("transfer"), ...phase,
      from: IdSchema, to: IdSchema, tokenIds: z.array(IdSchema).min(1).max(6),
    }),
  ])).min(2).max(6),
});
export type FlowDetail = z.infer<typeof FlowDetailSchema>;

function anchors(detail: FlowDetail, nodeId: string) {
  return detail.phases.map(p => ({ type: "highlight" as const, nodeId, phrase: p.phrase }));
}

export function flowIssue(detail: FlowDetail, narration: string, diagram: ObjectDiagramProps) {
  const ids = diagram.nodes.map(n => n.id);
  if (diagram.groups.length || ids.length !== detail.actors.length ||
      new Set(detail.actors.map(a => a.nodeId)).size !== ids.length ||
      detail.actors.some((a,i) => a.nodeId !== ids[i]))
    return "Flow requires one ordered actor per flat graph node.";
  if (diagram.artworkPresentation && diagram.artworkPresentation.version !== 2)
    return "Flow requires current standard artwork when bound.";
  // The bounded linear layout deliberately excludes crossing and long routes.
  // More complex topology belongs to a separately qualified shared layout.
  if (diagram.edges.some(e => Math.abs(ids.indexOf(e.from)-ids.indexOf(e.to)) !== 1))
    return "Flow supports only adjacent directed routes in graph order.";
  if (new Set(detail.tokens.map(t => t.id)).size !== detail.tokens.length ||
      new Set(detail.tokens.map(t => t.label)).size !== detail.tokens.length ||
      detail.tokens.some(t => !ids.includes(t.nodeId)))
    return "Illustrative tokens need unique identities, labels and actual initial actors.";
  const locations = new Map(detail.tokens.map(t => [t.id,t.nodeId]));
  if (!detail.phases.some(p => p.type === "transfer"))
    return "Flow requires at least one explicit transfer.";
  for (const p of detail.phases) {
    if ((p.phrase.match(/[\p{L}\p{N}]+/gu) ?? []).length < 2)
      return "Quote at least two spoken words per phase.";
    if (p.type === "hold") continue;
    if (!diagram.edges.some(e => e.from === p.from && e.to === p.to) ||
        new Set(p.tokenIds).size !== p.tokenIds.length ||
        p.tokenIds.some(id => locations.get(id) !== p.from))
      return "A transfer requires an existing directed route and distinct tokens at its source.";
    for (const id of p.tokenIds) locations.set(id,p.to);
  }
  return authoredMotionIssue({ version: 1, anchors: anchors(detail,ids[0]!) },narration,diagram,true);
}

export function flowWindows(detail: FlowDetail, captions: readonly Caption[], fps: number, durationInFrames: number) {
  const windows = allocateCaptionWindows(captions, resolveCaptionAnchors(captions, anchors(detail,detail.actors[0]!.nodeId)),fps,durationInFrames);
  for (const [i,p] of detail.phases.entries()) {
    const w=windows[i]!;
    if (p.type === "transfer" && w.endFrame-w.startFrame < 2*p.tokenIds.length)
      throw Error("Measured flow phase needs at least two frames per illustrative token transfer.");
  }
  return windows;
}
