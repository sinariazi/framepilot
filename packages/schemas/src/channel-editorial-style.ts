import { z } from "zod";
import { IdSchema, TimestampSchema } from "./primitives.ts";
import {
  CreatorThemeReferenceV1Schema,
  StoredCreatorChannelV1Schema,
} from "./creator-channel.ts";
import { NarrationSettingsSchema } from "./media.ts";

const text = z.string().trim().min(1).max(4000);
const short = z.string().trim().min(1).max(200);
const rules = z.array(text).max(40);
const version = z.number().int().min(1).max(2147483647);
const digest = z.string().regex(/^[a-f0-9]{64}$/);

// Descriptive authoring data only. It is not a renderer DSL, a new preset
// kind, a rights grant, a model authorization, or an executable instruction.
export const ChannelEditorialStyleV1Schema = z.strictObject({
  schemaVersion: z.literal(1),
  channelId: IdSchema,
  channelEditVersion: version,
  version,
  reviewStatus: z.enum(["draft", "approved"]),
  identity: z.strictObject({
    audience: text,
    positioning: text,
    promise: text,
    topics: rules,
    exclusions: rules,
    language: short,
    factualStandard: text,
  }),
  storytelling: z.strictObject({
    tone: text,
    hook: text,
    structure: text,
    pacing: text,
    narrationStyle: text,
    narration: NarrationSettingsSchema,
    shortForm: text,
    longForm: text,
    endings: text,
    avoid: rules,
  }),
  artDirection: z.strictObject({
    visualLanguage: text,
    composition: text,
    environments: text,
    camera: text,
    typography: text,
    colorAndLighting: text,
    recurringObjects: rules,
    variation: text,
    avoid: rules,
  }),
  characters: z.array(z.strictObject({
    id: IdSchema,
    name: short,
    role: text,
    appearance: text,
    wardrobe: text,
    expressions: text,
    movement: text,
    continuity: text,
    rendererAssetIds: z.array(short).max(40),
    readiness: z.enum(["available", "requires-capability"]),
  })).max(40),
  characterPolicy: text,
  motion: z.strictObject({
    timing: text,
    transitions: text,
    cameraMotion: text,
    objectActions: text,
    emotionalOrTechnicalStates: text,
    avoid: rules,
  }),
  artwork: z.strictObject({
    selectionPolicy: text,
    roles: z.array(z.strictObject({
      role: short,
      assetIds: z.array(short).max(100),
      readiness: z.enum(["available", "requires-capability", "hold"]),
      use: text,
    })).max(100),
    forbidden: rules,
    rightsPolicy: text,
  }),
  sound: z.strictObject({
    voice: text,
    music: text,
    effects: text,
    mix: text,
    captions: text,
  }),
  packaging: z.strictObject({
    titles: text,
    thumbnails: text,
    descriptions: text,
    branding: text,
  }),
  references: z.array(z.strictObject({
    source: z.enum(["video", "channel", "uploaded-reference", "original-direction"]),
    locator: short,
    title: short,
    observations: z.array(z.strictObject({
      location: short,
      observation: text,
      adapt: text,
    })).min(1).max(40),
    doNotCopy: text,
  })).min(1).max(30),
  themeStyles: z.array(z.strictObject({
    reference: CreatorThemeReferenceV1Schema,
    description: text,
    variations: text,
    restrictions: rules,
  })).min(1).max(100),
  qualityGates: z.array(text).min(1).max(40),
  capabilityGaps: rules,
}).superRefine((style, ctx) => {
  for (const [path, ids] of [
    ["themeStyles", style.themeStyles.map((item) => item.reference.presetId)],
    ["characters", style.characters.map((item) => item.id)],
    ["artwork", style.artwork.roles.map((item) => item.role)],
  ] as const) {
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({ code: "custom", path: [path], message: "Duplicate identity." });
  }
});
export type ChannelEditorialStyleV1 = z.infer<typeof ChannelEditorialStyleV1Schema>;
export const StoredChannelEditorialStyleV1Schema = z.strictObject({
  style: ChannelEditorialStyleV1Schema,
  sha256: digest,
  createdAt: TimestampSchema,
});

export function editorialStyleMatchesChannel(styleInput: unknown, channelInput: unknown) {
  const style = ChannelEditorialStyleV1Schema.parse(styleInput);
  const channel = StoredCreatorChannelV1Schema.parse(channelInput);
  return style.channelId === channel.channel.id &&
    style.channelEditVersion === channel.editVersion &&
    style.themeStyles.length === channel.channel.themes.length &&
    channel.channel.themes.every((ref) => style.themeStyles.some(({ reference }) =>
      reference.presetId === ref.presetId &&
      reference.presetVersion === ref.presetVersion &&
      reference.sha256 === ref.sha256));
}

export const ChannelEditorialStyleViewSchema = z.strictObject({
  status: z.enum(["migration-pending", "missing", "draft", "stale", "approved"]),
  editorialStyle: StoredChannelEditorialStyleV1Schema.nullable(),
});
export type ChannelEditorialStyleView = z.infer<typeof ChannelEditorialStyleViewSchema>;
