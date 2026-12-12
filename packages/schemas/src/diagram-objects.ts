import { z } from "zod";
import { IdSchema, LIMITS } from "./primitives.ts";

// Renderer-owned object categories. No arbitrary SVG, URLs, CSS,
// executable properties or third-party icon references.
export const DIAGRAM_OBJECT_KINDS = [
  "generic",
  "server",
  "database",
  "cloud",
  "api",
  "user",
  "browser",
  "computer",
  "queue",
  "document",
  "tool",
  "memory",
  "ai-agent",
] as const;

export const DiagramObjectKindSchema = z.enum(DIAGRAM_OBJECT_KINDS);
export type DiagramObjectKind = z.infer<typeof DiagramObjectKindSchema>;

export const DIAGRAM_OBJECT_LIMITS = {
  maxNodes: LIMITS.maxNodes,
  maxEdges: LIMITS.maxEdges,
  maxGroups: 4,
  maxGroupDepth: 2,
  maxLabelChars: 40,
  maxTitleChars: 80,
} as const;

const text = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[^\r\n]+$/)
    .regex(/\S/);

export const DiagramObjectNodeSchema = z.strictObject({
  id: IdSchema,
  label: text(DIAGRAM_OBJECT_LIMITS.maxLabelChars),
  kind: DiagramObjectKindSchema,
  groupId: IdSchema.optional(),
});

export const DiagramObjectGroupSchema = z.strictObject({
  id: IdSchema,
  label: text(DIAGRAM_OBJECT_LIMITS.maxLabelChars),
  parentId: IdSchema.optional(),
});

export const DiagramObjectEdgeSchema = z.strictObject({
  from: IdSchema,
  to: IdSchema,
});

// Renderer-owned binding into the retained artwork packs, not a second catalog.
export const ArchitectureArtworkBindingSchema = z.strictObject({
  version: z.literal(1),
  nodes: z
    .array(
      z.strictObject({
        nodeId: IdSchema,
        assetId: z.enum([
          "framepilot:gateway-v1",
          "framepilot:browser-v1",
          "tabler:server",
          "tabler:database",
          "tabler:cloud",
          "tabler:api",
          "tabler:device-desktop",
        ]),
      }),
    )
    .min(2)
    .max(4),
});
export type ArchitectureArtworkBinding = z.infer<
  typeof ArchitectureArtworkBindingSchema
>;

// A bounded vocabulary of ordinary application-domain roles, not product
// names. The semantic server category must also agree. Keep the original
// display label; only the choice of generic server artwork is normalized.
const applicationServiceRole =
  /^(?:inventory|catalog|order|payment|billing|shipping|delivery|checkout|cart|customer|account|identity|authentication|authorization|notification|search|pricing|booking|reporting|profile|session|user|product|recommendation|storage) service$/;

// Exact, vendor-neutral semantic aliases only. Unknown names (including
// named cloud products) must not be assigned a generic or unrelated logo.
export function requiresArchitectureArtwork(
  diagram: ObjectDiagramProps,
): boolean {
  return (
    !diagram.groups.length &&
    !diagram.transportPresentation &&
    diagram.nodes.length >= 2 &&
    diagram.nodes.length <= 4 &&
    diagram.nodes.some((node) =>
      ["api", "server", "cloud", "database"].includes(node.kind),
    ) &&
    diagram.nodes.every((node) =>
      [
        "generic",
        "api",
        "server",
        "cloud",
        "database",
        "computer",
        "browser",
      ].includes(node.kind),
    )
  );
}

export function architectureArtworkForDiagram(diagram: {
  nodes: readonly z.infer<typeof DiagramObjectNodeSchema>[];
  groups: readonly unknown[];
  transportPresentation?: unknown;
}): ArchitectureArtworkBinding | undefined {
  if (
    diagram.groups.length ||
    diagram.transportPresentation ||
    diagram.nodes.length < 2 ||
    diagram.nodes.length > 4
  )
    return undefined;
  const nodes: ArchitectureArtworkBinding["nodes"] = [];
  for (const node of diagram.nodes) {
    const label = node.label
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ")
      .replace(
        / \((?:open|closed|half-open|blocked|healthy|unhealthy|failed|ready|trial|recovering)\)$/,
        "",
      );
    let assetId:
      ArchitectureArtworkBinding["nodes"][number]["assetId"] | undefined;
    if (
      ["api", "generic"].includes(node.kind) &&
      [
        "gateway",
        "api gateway",
        "request gateway",
        "circuit breaker",
        "circuit breaker gateway",
        "gateway (circuit breaker)",
        "api gateway (circuit breaker)",
      ].includes(label)
    )
      assetId = "framepilot:gateway-v1";
    else if (
      ["server", "generic"].includes(node.kind) &&
      ([
        "server",
        "service",
        "backend",
        "backend service",
        "remote service",
        "downstream service",
        "external service",
        "upstream service",
        "target service",
        "protected service",
        "failing service",
        "healthy service",
      ].includes(label) ||
        (node.kind === "server" && applicationServiceRole.test(label)))
    )
      assetId = "tabler:server";
    else if (
      node.kind === "browser" &&
      ["browser", "web browser"].includes(label)
    )
      assetId = "framepilot:browser-v1";
    else if (
      node.kind === "computer" &&
      ["computer", "desktop", "desktop client", "client"].includes(label)
    )
      assetId = "tabler:device-desktop";
    else if (
      node.kind === "database" &&
      ["database", "data store"].includes(label)
    )
      assetId = "tabler:database";
    else if (
      node.kind === "cloud" &&
      ["cloud", "cloud environment"].includes(label)
    )
      assetId = "tabler:cloud";
    else if (node.kind === "api" && label === "api") assetId = "tabler:api";
    if (!assetId) return undefined;
    nodes.push({ nodeId: node.id, assetId });
  }
  return { version: 1, nodes };
}

// Explicit versioned contract. Legacy diagram props remain a separate
// strict branch; provider generation is gated independently.
export const ObjectDiagramPropsWireSchema = z.strictObject({
  objectVersion: z.literal(1),
  title: text(DIAGRAM_OBJECT_LIMITS.maxTitleChars),
  layout: z.enum(["horizontal", "vertical"]),
  nodes: z
    .array(DiagramObjectNodeSchema)
    .min(1)
    .max(DIAGRAM_OBJECT_LIMITS.maxNodes),
  groups: z
    .array(DiagramObjectGroupSchema)
    .max(DIAGRAM_OBJECT_LIMITS.maxGroups),
  edges: z.array(DiagramObjectEdgeSchema).max(DIAGRAM_OBJECT_LIMITS.maxEdges),
  animation: z.enum(["reveal", "flow"]),
  artworkPresentation: ArchitectureArtworkBindingSchema.optional(),
  // Explicit creator-owned presentation, not offered to current AI grammars.
  transportPresentation: z
    .strictObject({
      version: z.literal(1),
      messages: z
        .array(
          z.strictObject({
            from: IdSchema,
            to: IdSchema,
            label: text(16),
          }),
        )
        .min(1)
        .max(5),
    })
    .optional(),
});

export type DiagramObjectNode = z.infer<typeof DiagramObjectNodeSchema>;
export type DiagramObjectGroup = z.infer<typeof DiagramObjectGroupSchema>;
export type DiagramObjectEdge = z.infer<typeof DiagramObjectEdgeSchema>;

function ancestors(
  id: string,
  groups: ReadonlyMap<string, DiagramObjectGroup>,
): string[] | null {
  const result: string[] = [];
  const seen = new Set<string>();
  let current: string | undefined = id;

  while (current !== undefined) {
    const group = groups.get(current);

    if (
      !group ||
      seen.has(current) ||
      result.length >= DIAGRAM_OBJECT_LIMITS.maxGroupDepth
    ) {
      return null;
    }

    result.push(current);
    seen.add(current);
    current = group.parentId;
  }

  return result;
}

export const ObjectDiagramPropsSchema =
  ObjectDiagramPropsWireSchema.superRefine((value, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });

    const nodeIds = new Set<string>();
    const groupIds = new Set<string>();

    value.nodes.forEach((node, index) => {
      if (nodeIds.has(node.id)) {
        issue(["nodes", index, "id"], "Duplicate diagram node ID.");
      }
      nodeIds.add(node.id);
    });

    value.groups.forEach((group, index) => {
      if (groupIds.has(group.id) || nodeIds.has(group.id)) {
        issue(["groups", index, "id"], "Duplicate diagram object ID.");
      }
      groupIds.add(group.id);
    });

    const groups = new Map(value.groups.map((group) => [group.id, group]));

    value.groups.forEach((group, index) => {
      if (ancestors(group.id, groups) === null) {
        issue(
          ["groups", index, "parentId"],
          "Group hierarchy must resolve, be acyclic and stay within the depth limit.",
        );
      }
    });

    const occupied = new Set<string>();

    value.nodes.forEach((node, index) => {
      if (node.groupId === undefined) return;

      const chain = ancestors(node.groupId, groups);

      if (chain === null) {
        issue(
          ["nodes", index, "groupId"],
          "Node must reference a valid group hierarchy.",
        );
        return;
      }

      chain.forEach((id) => occupied.add(id));
    });

    value.groups.forEach((group, index) => {
      if (!occupied.has(group.id)) {
        issue(
          ["groups", index],
          "Every group must contain at least one descendant node.",
        );
      }
    });

    const seenEdges = new Set<string>();

    value.edges.forEach((edge, index) => {
      const key = `${edge.from}:${edge.to}`;

      if (
        edge.from === edge.to ||
        !nodeIds.has(edge.from) ||
        !nodeIds.has(edge.to) ||
        seenEdges.has(key)
      ) {
        issue(
          ["edges", index],
          "Edges must uniquely connect distinct existing nodes.",
        );
      }

      seenEdges.add(key);
    });
    if (
      value.artworkPresentation &&
      JSON.stringify(value.artworkPresentation) !==
        JSON.stringify(architectureArtworkForDiagram(value))
    )
      issue(
        ["artworkPresentation"],
        "Artwork must match the exact supported semantic roles.",
      );
    if (value.transportPresentation) {
      if (
        value.nodes.length !== 2 ||
        value.groups.length ||
        value.nodes[0]?.kind !== "browser" ||
        value.nodes[1]?.kind !== "server" ||
        value.nodes.some((node) => node.label.length > 20) ||
        value.animation !== "reveal"
      )
        issue(
          ["transportPresentation"],
          "Transport presentation requires a browser and server, in order, without groups and with reveal.",
        );
      for (const [
        index,
        message,
      ] of value.transportPresentation.messages.entries())
        if (!seenEdges.has(message.from + ":" + message.to))
          issue(
            ["transportPresentation", "messages", index],
            "Message requires a declared directed edge.",
          );
    }
  });

export type ObjectDiagramProps = z.infer<typeof ObjectDiagramPropsSchema>;

export function getObjectDiagramJsonSchema() {
  return z.toJSONSchema(
    ObjectDiagramPropsWireSchema.omit({
      transportPresentation: true,
      artworkPresentation: true,
    }),
    {
      target: "draft-2020-12",
    },
  );
}
