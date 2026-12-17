import { z } from "zod";
import type { Caption } from "./media.ts";
import type { ObjectDiagramProps } from "./diagram-objects.ts";
import { allocateCaptionWindows, captionBoundaryFrame } from "./caption-boundary-frame.ts";
import { resolveCaptionAnchors } from "./authored-motion.ts";
import { IdSchema } from "./primitives.ts";

// Explicit illustrative teaching lenses, not runtime operations or telemetry.
// The author chooses the lens and quotes a unique spoken evidence span.
const spokenAnchor = z.string().min(3).max(160).regex(/^[^\r\n<>]+$/);
const LegacyConceptualDetailSchema = z.strictObject({
  kind: z.enum(["database-latency", "cache-freshness"]),
  anchor: spokenAnchor,
});
export type LegacyConceptualDetail = z.infer<typeof LegacyConceptualDetailSchema>;

// Opt-in qualitative explanation, not a simulated broker or measured workload.
// The three real graph identities and both spoken phases must be explicit.
export const QueueBufferingDetailSchema = z.strictObject({
  kind: z.literal("queue-buffering-v1"),
  producerId: IdSchema,
  queueId: IdSchema,
  consumerId: IdSchema,
  anchor: spokenAnchor,
  drainAnchor: spokenAnchor,
});
export type QueueBufferingDetail = z.infer<typeof QueueBufferingDetailSchema>;
export const ConceptualDetailSchema = z.union([
  LegacyConceptualDetailSchema,
  QueueBufferingDetailSchema,
]);
export type ConceptualDetail = z.infer<typeof ConceptualDetailSchema>;
const tokens = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];
function matches(words: readonly string[], needle: readonly string[]) {
  if (needle.length < 2) return [];
  return words.flatMap((_, index) =>
    needle.every((word, offset) => word === words[index + offset])
      ? [index]
      : [],
  );
}
const latency = /\b(?:latency|slow(?:er)?|delay(?:s|ed)?|wait(?:ing)?)\b/i;
const freshness =
  /\b(?:stale|staleness|out[- ]of[- ]date|outdated|older|freshness)\b/i;
export function availableConceptualDetails(
  narration: string,
): LegacyConceptualDetail["kind"][] {
  return [
    ...(/\bdatabase\b/i.test(narration) && latency.test(narration)
      ? ["database-latency" as const]
      : []),
    ...(/\b(?:cache|cached|redis)\b/i.test(narration) &&
    freshness.test(narration)
      ? ["cache-freshness" as const]
      : []),
  ];
}
// A bounded menu of exact, unique spoken spans. These are candidates for
// the author's explicit visual selection, not automatic visual assertions.
export function conceptualDetailCandidates(
  narration: string,
): LegacyConceptualDetail[] {
  const words = [...narration.matchAll(/[\p{L}\p{N}]+/gu)];
  const all = tokens(narration);
  return availableConceptualDetails(narration).flatMap((kind) => {
    const term = kind === "database-latency" ? latency : freshness;
    for (let width = 2; width <= 4; width++) {
      for (let index = 0; index + width <= words.length; index++) {
        const first = words[index]!,
          last = words[index + width - 1]!;
        const anchor = narration.slice(
          first.index,
          last.index + last[0].length,
        );
        if (
          /[.!?;\r\n]/.test(anchor) ||
          !term.test(anchor) ||
          matches(all, tokens(anchor)).length !== 1
        )
          continue;
        const parsed = LegacyConceptualDetailSchema.safeParse({ kind, anchor });
        if (parsed.success) return [parsed.data];
      }
    }
    return [];
  });
}
export function conceptualDetailIssue(
  detail: ConceptualDetail,
  narration: string,
  diagram: ObjectDiagramProps,
): string | undefined {
  if (detail.kind === "queue-buffering-v1") {
    const { producerId, queueId, consumerId, anchor, drainAnchor } = detail;
    if (new Set([producerId, queueId, consumerId]).size !== 3 ||
        diagram.nodes.length !== 3 || diagram.groups.length ||
        (diagram.artworkPresentation !== undefined && diagram.artworkPresentation.version !== 2) ||
        diagram.edges.length !== 2 ||
        !diagram.nodes.some(n => n.id === producerId && ["server", "api"].includes(n.kind)) ||
        !diagram.nodes.some(n => n.id === queueId && n.kind === "queue") ||
        !diagram.nodes.some(n => n.id === consumerId && n.kind === "server") ||
        !diagram.edges.some(e => e.from === producerId && e.to === queueId) ||
        !diagram.edges.some(e => e.from === queueId && e.to === consumerId))
      return "Buffering requires exactly a producer, a queue and a consumer with directed routes.";
    const words = tokens(narration);
    const growth = matches(words, tokens(anchor));
    const drain = matches(words, tokens(drainAnchor));
    if (growth.length !== 1 || drain.length !== 1 ||
        growth[0]! + tokens(anchor).length > drain[0]!)
      return "Buffering requires unique ordered nonoverlapping spoken phases.";
    if (!/\b(?:queue|backlog)\b/i.test(narration) ||
        !/\b(?:backlog|spike|accumulat\w*|grow\w*)\b/i.test(anchor) ||
        !/\b(?:catch up|drain\w*|shrink\w*|clear\w*)\b/i.test(drainAnchor))
      return "Quote actual backlog growth and catch-up narration.";
    return undefined;
  }
  if (!availableConceptualDetails(narration).includes(detail.kind))
    return "The selected illustrative detail is not supported by the spoken explanation.";
  if (matches(tokens(narration), tokens(detail.anchor)).length !== 1)
    return "Detail anchor must quote a unique contiguous phrase of at least two spoken words.";
  if (
    !(detail.kind === "database-latency" ? latency : freshness).test(
      detail.anchor,
    )
  )
    return "Quote the actual latency or freshness phrase, not unrelated narration.";
  const service = diagram.nodes.find(
    (node) => node.id === "conceptual-service" && node.kind === "server",
  );
  const database = diagram.nodes.find(
    (node) =>
      node.id === "conceptual-database" &&
      node.kind === "database" &&
      node.label === "Database",
  );
  const cache = diagram.nodes.find(
    (node) =>
      node.id === "conceptual-cache" &&
      node.kind === "server" &&
      node.label === "Cache",
  );
  if (!service || !database || (detail.kind === "cache-freshness" && !cache))
    return "Detail requires the canonical service and database, plus cache for freshness.";
  return undefined;
}
// Caption-level anchoring only, not word alignment or a measured system delay.
// Preserve exact measured cue timing; fail rather than guess a missing anchor.
export function conceptualDetailStart(
  detail: ConceptualDetail,
  captions: readonly Caption[],
  fps: number,
) {
  const words = captions.flatMap((cue) =>
    tokens(cue.text).map((word) => ({ word, cue })),
  );
  const locations = matches(
    words.map((item) => item.word),
    tokens(detail.anchor),
  );
  if (locations.length !== 1)
    throw Error("Conceptual detail has no unique measured caption anchor.");
  return captionBoundaryFrame(words[locations[0]!]!.cue.startMs, fps);
}

// Reuse exact phrase resolution and the canonical caption window allocator.
// Qualitative illustration uses no system rate, capacity or delivery guarantees.
export function queueBufferingWindows(
  detail: QueueBufferingDetail,
  captions: readonly Caption[],
  fps: number,
  durationInFrames: number,
) {
  const cues = resolveCaptionAnchors(captions, [
    { type: "highlight", nodeId: detail.queueId, phrase: detail.anchor },
    { type: "highlight", nodeId: detail.queueId, phrase: detail.drainAnchor },
  ]);
  const [growth, drain] = allocateCaptionWindows(captions, cues, fps, durationInFrames);
  if (!growth || !drain) throw Error("Missing measured buffering phases.");
  return { growth, drain };
}
