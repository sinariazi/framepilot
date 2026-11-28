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
// Storage paths are resolved by the future asset repository, never supplied by AI.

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
