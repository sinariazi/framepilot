import { z } from "zod";
import {
  APPROVED_HOSTED_MODELS,
  APPROVED_LOCAL_MODEL,
  isApprovedHostedModel,
  LEGACY_HOSTED_GENERATION_IDENTITY,
  LEGACY_LOCAL_MODEL,
} from "./ai-models.ts";
import { BrandPresetSchema } from "./brand-preset.ts";
import { ChannelEditorialAssetPackV1Schema } from "./channel-editorial-assets.ts";
import { IllustratedAssetKindV1Schema } from "./illustrated-composition.ts";
import { NarrationSettingsSchema } from "./media.ts";
import {
  FormatSchema,
  IdSchema,
  TargetDurationSchema,
  TimestampSchema,
} from "./primitives.ts";
import {
  CreativeBriefSchema,
  isDocumentaryDuration,
  supportsInitialDraftDuration,
} from "./storyboard.ts";
import { compileVisualPlanV2 } from "./visual-plan-v2.ts";

// Authoring-only extension of the FP-038 preset shape. The legacy preset
// and production APIs deliberately reject this extension until all consumers
// enforce it. theme.id and revision remain the stable version keys.
export const ChannelProfileV1Schema = BrandPresetSchema.extend({
  channel: z.strictObject({
    version: z.literal(1),
    audience: CreativeBriefSchema.shape.audience,
    tone: CreativeBriefSchema.shape.tone,
    language: z.literal("en"),
    narration: NarrationSettingsSchema,
    shortDefaultSec: z.number().int().min(5).max(120),
    documentaryDefaultSec: z.number().int().min(900).max(1200),
    visual: z
      .strictObject({
        packVersion: z.literal(1),
        directorVersion: z.literal(2),
        style: z.literal("focus-pair"),
        allowedAssets: z.array(IllustratedAssetKindV1Schema).min(2).max(5),
        characterAsset: z.enum(["none", "person-v1"]),
        editorialPack: ChannelEditorialAssetPackV1Schema.optional(),
      })
      .refine(
        (visual) =>
          new Set(visual.allowedAssets).size === visual.allowedAssets.length &&
          visual.allowedAssets.includes("person") ===
            (visual.characterAsset === "person-v1"),
        "Asset roster and character identity must agree.",
      ),
    thumbnailStyle: z.enum(["technical-diagram", "character-editorial"]),
    // Historical preferences remain readable in immutable profiles and
    // receipts. Preferences do not authorize a hosted request.
    preferredVisualModel: z.enum([
      APPROVED_LOCAL_MODEL,
      LEGACY_LOCAL_MODEL,
      ...APPROVED_HOSTED_MODELS,
      LEGACY_HOSTED_GENERATION_IDENTITY.model,
      "openai/gpt-6.2-sol",
    ]),
  }),
}).superRefine((profile, ctx) => {
  // Current long-form pacing calibration is Sarah at speed 1. Do not claim
  // a different voice/speed can use this measured pacing profile.
  if (
    profile.channel.narration.voiceId !== "af_sarah" ||
    profile.channel.narration.speed !== 1
  )
    ctx.addIssue({
      code: "custom",
      path: ["channel", "narration"],
      message: "Current channel documentary pacing requires Sarah at speed 1.",
    });
});

export type ChannelProfileV1 = z.infer<typeof ChannelProfileV1Schema>;

export const ActiveChannelProfileV1Schema = ChannelProfileV1Schema.refine(
  ({ channel: { preferredVisualModel } }) =>
    preferredVisualModel === APPROVED_LOCAL_MODEL ||
    isApprovedHostedModel(preferredVisualModel),
  {
    path: ["channel", "preferredVisualModel"],
    message: "Select an approved visual model for this profile version.",
  },
);

export const ChannelProfileRefV1Schema = z.strictObject({
  presetId: IdSchema,
  presetVersion: BrandPresetSchema.shape.revision,
});

export const ChannelVideoRequestV1Schema = z.strictObject({
  profile: ChannelProfileRefV1Schema,
  topic: CreativeBriefSchema.shape.topic,
  kind: z.enum(["short", "documentary"]),
  format: FormatSchema,
  targetDurationSec: TargetDurationSchema.optional(),
});

export function resolveChannelProfileV1(
  profileInput: unknown,
  referenceInput: unknown,
) {
  const profile = ChannelProfileV1Schema.parse(profileInput);
  const reference = ChannelProfileRefV1Schema.parse(referenceInput);
  if (
    profile.theme.id !== reference.presetId ||
    profile.revision !== reference.presetVersion
  )
    throw new Error("Channel profile identity or version mismatch.");
  return profile;
}

// Only video-specific fields are accepted from the caller. Identity settings
// derive from the exact selected profile; no implicit latest-version lookup.
export function resolveChannelVideoV1(
  profileInput: unknown,
  requestInput: unknown,
) {
  const request = ChannelVideoRequestV1Schema.parse(requestInput);
  const profile = resolveChannelProfileV1(profileInput, request.profile);
  const { channel, ...brand } = profile;
  const duration =
    request.targetDurationSec ??
    (request.kind === "short"
      ? channel.shortDefaultSec
      : channel.documentaryDefaultSec);
  if (
    !supportsInitialDraftDuration(duration) ||
    isDocumentaryDuration(duration) !== (request.kind === "documentary")
  )
    throw new Error("Requested duration is incompatible with video kind.");
  const brief = CreativeBriefSchema.parse({
    schemaVersion: 1,
    topic: request.topic,
    audience: channel.audience,
    tone: channel.tone,
    language: channel.language,
    targetDurationSec: duration,
    format: request.format,
    themeId: brand.theme.id,
  });
  return {
    reference: request.profile,
    profileSnapshot: profile,
    brand: BrandPresetSchema.parse(brand),
    brief,
    narrationSettings: NarrationSettingsSchema.parse(channel.narration),
    preferredVisualModel: channel.preferredVisualModel,
  };
}

// Validate the real V2 plan, then enforce the locked channel asset roster.
// Do not substitute disallowed assets or generate a missing action.
export function compileChannelVisualPlanV1(
  profileInput: unknown,
  referenceInput: unknown,
  sourceInput: unknown,
  planInput: unknown,
) {
  const profile = resolveChannelProfileV1(profileInput, referenceInput);
  const compiled = compileVisualPlanV2(sourceInput, planInput);
  const allowed = new Set(profile.channel.visual.allowedAssets);
  if (compiled.plan.objects.some((object) => !allowed.has(object.kind)))
    throw new Error("Visual plan uses an asset outside the channel roster.");
  if (
    compiled.plan.objects.filter((object) => object.kind === "person").length >
    1
  )
    throw new Error("Current channel pack supports one recurring person.");
  return {
    ...compiled,
    profileSnapshot: profile,
    theme: BrandPresetSchema.shape.theme.parse(profile.theme),
  };
}

const channelDigest = z.string().regex(/^[a-f0-9]{64}$/);
export const StoredChannelProfileSchema = z.strictObject({
  profile: ChannelProfileV1Schema,
  sha256: channelDigest,
  createdAt: TimestampSchema,
});
export const ChannelProfileListResponseSchema = z.strictObject({
  profiles: z.array(StoredChannelProfileSchema).max(100),
  nextCursor: IdSchema.nullable(),
});
export const ChannelProfileHistoryResponseSchema = z.strictObject({
  versions: z.array(StoredChannelProfileSchema).max(100),
  nextBefore: BrandPresetSchema.shape.revision.nullable(),
});
export const CreateChannelProfileRequestSchema = z.strictObject({
  profile: ActiveChannelProfileV1Schema,
});
export const AppendChannelProfileRequestSchema = z.strictObject({
  profile: ActiveChannelProfileV1Schema,
  expectedVersion: BrandPresetSchema.shape.revision,
});
export const CreateChannelDraftRequestSchema = z.strictObject({
  title: z.string().trim().min(1).max(160),
  request: ChannelVideoRequestV1Schema,
  expectedSha256: channelDigest,
});
export const CreateChannelDraftResponseSchema = z.strictObject({
  projectId: IdSchema,
  revisionId: IdSchema,
  binding: StoredChannelProfileSchema,
});
