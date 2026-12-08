import { z } from "zod";
import { ChannelProfileRefV1Schema } from "./channel-profile.ts";
import { AssetSchema, NarrationSettingsSchema } from "./media.ts";
import { FormatSchema, IdSchema, LanguageSchema } from "./primitives.ts";
import { VisualPlanningSourceV1Schema } from "./visual-plan-v1.ts";

const digest = z.string().regex(/^[a-f0-9]{64}$/);

// This schema is only a structural contract. Authentication is performed
// by the Worker using its private journal key, never by trusting JSON.
export const ChannelNarrationReceiptV1Schema = z.strictObject({
  version: z.literal(1),
  projectId: IdSchema,
  revisionSha256: digest,
  profileSha256: digest,
  reference: ChannelProfileRefV1Schema,
  format: FormatSchema,
  settings: NarrationSettingsSchema,
  language: LanguageSchema,
  source: VisualPlanningSourceV1Schema,
  audioAsset: AssetSchema,
  speechSha256: digest,
  captionRecordSha256: digest,
  narrationSha256: digest,
  fingerprints: z.strictObject({ speech: digest, caption: digest }),
});

export type ChannelNarrationReceiptV1 = z.infer<
  typeof ChannelNarrationReceiptV1Schema
>;
