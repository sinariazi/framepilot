import { z } from "zod";
import type { Caption } from "./media.ts";
import type { ObjectDiagramProps } from "./diagram-objects.ts";
import { captionBoundaryFrame } from "./caption-boundary-frame.ts";

// Explicit illustrative teaching lenses, not runtime operations or telemetry.
// The author chooses the lens and quotes a unique spoken evidence span.
export const ConceptualDetailSchema = z.strictObject({
  kind: z.enum(["database-latency", "cache-freshness"]),
  anchor: z
    .string()
    .min(3)
    .max(160)
    .regex(/^[^\r\n<>]+$/),
});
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
): ConceptualDetail["kind"][] {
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
): ConceptualDetail[] {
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
        const parsed = ConceptualDetailSchema.safeParse({ kind, anchor });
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
