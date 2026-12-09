import { z } from "zod";

export const originalEditorialArtwork = {
  version: 1,
  source: "Original FramePilot vector artwork",
  license: "MIT",
} as const;

export const cinematicBackdrops = {
  "sunset-study-v1": {
    family: "study",
    meaning: "Domestic room in warm sunset light",
  },
  "reading-room-v1": {
    family: "study",
    meaning: "Quiet public reading room surrounded by books",
  },
  "rainy-cafe-v1": {
    family: "study",
    meaning: "Daylit cafe with a rain-streaked street window",
  },
  "blueprint-v1": {
    family: "system",
    meaning: "Dark layered engineering visualization",
  },
  "equipment-hall-v1": {
    family: "system",
    meaning: "Rack-lined equipment hall with perspective and floor guides",
  },
} as const;

export const CinematicBackdropSchema = z.enum(
  Object.keys(cinematicBackdrops) as (keyof typeof cinematicBackdrops)[],
);
export const CinematicCastSchema = z.enum([
  "person-v1-study",
  "person-v2-study",
]);
export type CinematicBackdrop = z.infer<typeof CinematicBackdropSchema>;
export type CinematicCast = z.infer<typeof CinematicCastSchema>;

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
  "system-workspace-v2": {
    category: "technology",
    tags: ["architecture", "system-roles", "data-flow"],
    meaning:
      "Interchangeable processor, endpoint and contextual modules in a selected technical backdrop.",
    required: [],
    optional: [
      "ai-agent",
      "gateway",
      "tool",
      "queue",
      "sensor",
      "memory",
      "database",
    ],
    anchors: ["controller-port", "tool-port", "context-bay"],
    source: "Original FramePilot vector artwork (MIT repository license)",
  },
  "illustrated-study-v2": {
    category: "environment",
    tags: ["character", "everyday", "task", "interchangeable"],
    meaning:
      "Recurring seated cast in a chosen room, working on a selected task and optionally interacting with a handheld prop.",
    required: ["person"],
    optional: [
      "laptop",
      "notebook",
      "book",
      "document",
      "phone",
      "mug",
      "clock",
    ],
    anchors: ["task-surface", "prop-rest", "right-hand"],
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
  notebook: {
    category: "everyday",
    meaning: "open notebook or handwritten task",
  },
  book: { category: "everyday", meaning: "handheld reading material" },
  mug: { category: "everyday", meaning: "mug for an observed pause or break" },
  attention: {
    category: "psychology",
    meaning:
      "subjective attention directed toward a task or nearby object, not a medical model",
  },
  gateway: {
    category: "technology",
    meaning: "entry point that forwards or filters requests",
  },
  queue: {
    category: "technology",
    meaning: "ordered holding area for pending work",
  },
  sensor: {
    category: "technology",
    meaning: "source of readings or observations",
  },
} as const;

export const cinematicSystemRoles = {
  "ai-agent": "processor",
  gateway: "processor",
  tool: "endpoint",
  queue: "endpoint",
  sensor: "endpoint",
  memory: "context",
  database: "context",
} as const;

export function cinematicSystemRole(kind: string) {
  return Object.hasOwn(cinematicSystemRoles, kind)
    ? cinematicSystemRoles[kind as keyof typeof cinematicSystemRoles]
    : undefined;
}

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
    allowedAssets: z
      .array(ChannelEditorialAssetKindSchema)
      .min(1)
      .max(ChannelEditorialAssetKindSchema.options.length),
    allowedWorlds: z
      .array(ChannelEditorialWorldSchema)
      .min(1)
      .max(4)
      .optional(),
    scenery: z
      .strictObject({
        backdrops: z
          .array(CinematicBackdropSchema)
          .min(1)
          .max(CinematicBackdropSchema.options.length),
        cast: CinematicCastSchema.optional(),
      })
      .optional(),
  })
  .refine(
    (pack) =>
      new Set(pack.allowedAssets).size === pack.allowedAssets.length &&
      new Set(pack.allowedWorlds).size === (pack.allowedWorlds?.length ?? 0) &&
      new Set(pack.scenery?.backdrops).size ===
        (pack.scenery?.backdrops.length ?? 0),
    "Editorial assets and worlds must be unique.",
  );
