import { z } from "zod";
import { IdSchema } from "./primitives.ts";
import { BUNDLED_ARTWORK_V1 } from "./artwork-sequence.ts";
import type {
  DiagramObjectKind,
  ObjectDiagramProps,
} from "./diagram-objects.ts";

import contextual from "./contextual-artwork-v1.json" with { type: "json" };

export const CONTEXTUAL_ARTWORK_V1 = contextual;
export const ACTOR_ARTWORK_CATALOG = [
  ...BUNDLED_ARTWORK_V1.assets,
  ...contextual.assets,
];
export const ACTOR_ARTWORK_IDS = ACTOR_ARTWORK_CATALOG.map((asset) => asset.id);

// Explicit presentation binding, not object identity or execution semantics.
// Repeated asset IDs are permitted for distinct replicas of the same role.
export const ActorArtworkSchema = z.strictObject({
  // Version 1 preserves the original composition. Version 2 opts into the
  // corrected actor/route layout without changing asset identities.
  version: z.union([z.literal(1), z.literal(2)]),
  nodes: z
    .array(
      z.strictObject({
        nodeId: IdSchema,
        assetId: z.enum(ACTOR_ARTWORK_IDS),
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
      }),
    )
    .min(2)
    .max(4),
});
export type ActorArtwork = z.infer<typeof ActorArtworkSchema>;

const catalog = new Map(
  ACTOR_ARTWORK_CATALOG.map((asset) => [asset.id, asset]),
);
// Semantic eligibility is explicit and channel-neutral. The label still
// requires editorial review; a generic gear is not a named vendor logo.
export const ACTOR_ARTWORK_ROLES: Readonly<
  Record<string, readonly DiagramObjectKind[]>
> = {
  ...Object.fromEntries(
    contextual.assets.map((asset) => [
      asset.id,
      asset.roles as DiagramObjectKind[],
    ]),
  ),
  "tabler:activity": ["tool", "generic"],
  "tabler:api": ["api"],
  "tabler:arrows-split": ["api", "generic"],
  "tabler:box": ["generic", "document"],
  "tabler:cloud": ["cloud"],
  "tabler:cpu": ["server", "ai-agent", "tool"],
  "tabler:database": ["database", "memory"],
  "tabler:device-desktop": ["computer", "browser"],
  "tabler:list": ["queue", "document"],
  "tabler:load-balancer": ["api", "server"],
  "tabler:network": ["api", "generic", "cloud"],
  "tabler:router": ["api", "generic"],
  "tabler:server": ["server"],
  "tabler:shield-lock": ["tool", "api", "generic"],
  "tabler:world": ["browser", "cloud", "generic"],
  "fluent:alarm-clock": ["tool", "generic"],
  "fluent:battery": ["tool", "generic"],
  "fluent:books": ["document", "memory"],
  "fluent:brain": ["ai-agent", "generic"],
  "fluent:chart-increasing": ["tool", "generic"],
  "fluent:desktop-computer": ["computer", "browser"],
  "fluent:gear": ["tool", "server", "generic"],
  "fluent:globe": ["cloud", "browser", "generic"],
  "fluent:laptop": ["computer", "browser"],
  "fluent:locked": ["tool", "api", "generic"],
  "fluent:mobile-phone": ["computer", "browser"],
  "fluent:office-building": ["generic"],
  "fluent:package": ["document", "generic", "queue"],
};

export function actorArtworkSelection(nodeId: string, assetId: string) {
  const asset = catalog.get(assetId);
  if (!asset) throw Error("Unsupported pinned actor artwork: " + assetId);
  return { nodeId, assetId, sha256: asset.sha256 };
}

export const ACTOR_ARTWORK_TREATMENTS = [
  "flow-v2",
  "state-sequence-v1",
  "comparison-v2",
] as const;
export function supportsActorArtwork(treatment: unknown): boolean {
  return ACTOR_ARTWORK_TREATMENTS.some((kind) => kind === treatment);
}

export function actorArtworkIssue(
  binding: ActorArtwork,
  diagram: ObjectDiagramProps,
  treatment: unknown,
): string | undefined {
  if (
    !supportsActorArtwork(treatment) ||
    diagram.artworkPresentation ||
    diagram.transportPresentation ||
    diagram.groups.length
  )
    return "Explicit actor artwork requires a supported authored flow, state sequence or evidence composition without another artwork binding.";
  if (
    binding.nodes.length !== diagram.nodes.length ||
    new Set(binding.nodes.map((a) => a.nodeId)).size !== diagram.nodes.length
  )
    return "Select exactly one artwork identity for every semantic actor.";
  const styles = new Set<string>();
  for (const item of binding.nodes) {
    const node = diagram.nodes.find((n) => n.id === item.nodeId);
    const asset = catalog.get(item.assetId);
    if (
      !node ||
      !asset ||
      (binding.version === 1 && asset.style === "framepilot-contextual-v1") ||
      asset.sha256 !== item.sha256 ||
      !ACTOR_ARTWORK_ROLES[item.assetId]?.includes(node.kind)
    )
      return "Actor artwork must match an existing semantic role and its exact pinned source digest.";
    styles.add(asset.style);
  }
  if (styles.size !== 1)
    return "Actor artwork must use one illustration family per composition.";
  return undefined;
}
