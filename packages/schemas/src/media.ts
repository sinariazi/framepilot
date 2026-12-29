import { z } from "zod";
import {
  IdSchema,
  MillisecondsSchema,
  TimestampSchema,
  VersionSchema,
} from "./primitives.ts";

const common = {
  schemaVersion: VersionSchema,
  id: IdSchema,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sizeBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  createdAt: TimestampSchema,
  provenance: z.strictObject({
    source: z.enum(["generated", "imported", "built-in"]),
    provider: z.string().min(1).max(100).optional(),
    license: z.string().min(1).max(200).optional(),
  }),
};
const dimensions = {
  width: z.number().int().min(1).max(8192),
  height: z.number().int().min(1).max(8192),
};
const duration = MillisecondsSchema.min(1);

export const AssetSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    ...common,
    kind: z.literal("audio"),
    mimeType: z.enum(["audio/wav", "audio/mpeg", "audio/mp4", "audio/ogg"]),
    durationMs: duration,
  }),
  z.strictObject({
    ...common,
    kind: z.literal("image"),
    mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
    ...dimensions,
  }),
  z.strictObject({
    ...common,
    kind: z.literal("video"),
    mimeType: z.literal("video/mp4"),
    ...dimensions,
    durationMs: duration,
  }),
]);
// Storage paths are resolved by the asset repository, never supplied by AI.

export const CaptionSchema = z
  .strictObject({
    id: IdSchema,
    startMs: MillisecondsSchema,
    endMs: MillisecondsSchema,
    text: z.string().min(1).max(300),
  })
  .refine((cue) => cue.endMs > cue.startMs, {
    path: ["endMs"],
    message: "Caption end must be after its start.",
  });

export type Asset = z.infer<typeof AssetSchema>;
export type Caption = z.infer<typeof CaptionSchema>;

/** Immutable narration options captured at media job submission. */
export const LegacyNarrationSettingsSchema = z.strictObject({
  voiceId: z.enum(["af_sarah", "af_heart"]),
  speed: z.number().finite().min(0.75).max(1.25),
});
export const QWEN_AUTHORED_VOICE_ID = "sina_clone_v1";
export const NarrationSettingsSchema = z
  .strictObject({
    voiceId: z.enum([
      "af_sarah",
      "af_heart",
      "am_michael",
      QWEN_AUTHORED_VOICE_ID,
    ]),
    speed: z.number().finite().min(0.75).max(1.25),
  })
  .refine((value) => value.voiceId !== "am_michael" || value.speed === 1, {
    path: ["speed"],
    message: "Michael requires calibrated speed 1.",
  })
  .refine(
    (value) => value.voiceId !== QWEN_AUTHORED_VOICE_ID || value.speed === 1,
    {
      path: ["speed"],
      message: "Qwen cloned voice requires calibrated speed 1.",
    },
  );
export type NarrationSettings = z.infer<typeof NarrationSettingsSchema>;
export const DEFAULT_NARRATION_SETTINGS: Readonly<NarrationSettings> =
  Object.freeze({ voiceId: "af_sarah", speed: 1 });
