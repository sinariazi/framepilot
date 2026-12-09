import { z } from "zod";

// Named art directions refer to immutable renderer variants, not to files
// or external art. Coordinates are expressed in each renderer's own space.
export const channelEditorialWorlds = {
  "system-workspace-v1": {
    category: "technology",
    tags: ["architecture", "controller", "tool", "data-flow"],
    meaning: "Layered controller and tool bay with connected data paths.",
    required: ["ai-agent", "tool"],
    optional: ["memory", "database"],
    anchors: ["controller-port", "tool-port", "context-bay"],
    source: "Original FramePilot vector artwork (MIT repository license)",
  },
  "illustrated-study-v1": {
    category: "environment",
    tags: ["desk", "attention", "character", "everyday"],
    meaning:
      "A seated recurring person, desk, laptop and phone in a warm study.",
    required: ["person", "laptop", "phone"],
    optional: ["clock", "document"],
    anchors: ["keyboard", "phone-rest", "right-hand"],
    source: "Original FramePilot vector artwork (MIT repository license)",
  },
} as const;
export const ChannelEditorialWorldSchema = z.enum(
  Object.keys(
    channelEditorialWorlds,
  ) as (keyof typeof channelEditorialWorlds)[],
);

// Renderer-owned extension pack. IDs and meanings are immutable at v1.
// The same glyph can appear only in profiles which explicitly opt into it.
export const channelEditorialAssets = {
  "ai-agent": {
    category: "technology",
    meaning: "agent controller or decision loop",
  },
  tool: {
    category: "technology",
    meaning: "callable software tool, not a human",
  },
  memory: {
    category: "technology",
    meaning: "stored context or working memory",
  },
  database: { category: "technology", meaning: "structured data store" },
  document: { category: "everyday", meaning: "document or written task" },
  laptop: { category: "everyday", meaning: "work or study device" },
  phone: { category: "everyday", meaning: "handheld phone or distraction" },
} as const;

export type ChannelEditorialAssetKind = keyof typeof channelEditorialAssets;
export const ChannelEditorialAssetKindSchema = z.enum(
  Object.keys(channelEditorialAssets) as ChannelEditorialAssetKind[],
);

export function isChannelEditorialAssetKind(
  kind: string,
): kind is ChannelEditorialAssetKind {
  return Object.hasOwn(channelEditorialAssets, kind);
}

export const ChannelEditorialAssetPackV1Schema = z
  .strictObject({
    version: z.literal(1),
    allowedAssets: z.array(ChannelEditorialAssetKindSchema).min(1).max(7),
    allowedWorlds: z
      .array(ChannelEditorialWorldSchema)
      .min(1)
      .max(2)
      .optional(),
  })
  .refine(
    (pack) =>
      new Set(pack.allowedAssets).size === pack.allowedAssets.length &&
      new Set(pack.allowedWorlds).size === (pack.allowedWorlds?.length ?? 0),
    "Editorial assets and worlds must be unique.",
  );
