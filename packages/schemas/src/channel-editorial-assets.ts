import { z } from "zod";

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
  })
  .refine(
    (pack) => new Set(pack.allowedAssets).size === pack.allowedAssets.length,
    "Editorial assets must be unique.",
  );
