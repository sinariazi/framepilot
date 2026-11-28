import { z } from "zod";

export const SCHEMA_VERSION = 1 as const;
export const LIMITS = {
  maxScenes: 120,
  maxSceneSeconds: 120,
  maxVideoSeconds: 1800,
  maxNarrationChars: 2400,
  maxNodes: 12,
  maxEdges: 24,
  maxChartValues: 60,
  maxCaptionsPerScene: 300,
} as const;

export const VersionSchema = z.literal(SCHEMA_VERSION);
export const IdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/);
export const ColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const LanguageSchema = z
  .string()
  .min(2)
  .max(35)
  .regex(/^[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{1,8})*$/);
export const SecondsSchema = z
  .number()
  .finite()
  .min(0.1)
  .max(LIMITS.maxSceneSeconds);
export const TargetDurationSchema = z
  .number()
  .int()
  .min(5)
  .max(LIMITS.maxVideoSeconds);
export const MillisecondsSchema = z
  .number()
  .int()
  .min(0)
  .max(LIMITS.maxVideoSeconds * 1000);
export const FrameIndexSchema = z
  .number()
  .int()
  .min(0)
  .max(LIMITS.maxVideoSeconds * 60);
export const FrameDurationSchema = FrameIndexSchema.min(1);
export const TimestampSchema = z.iso.datetime({ offset: true });
export const FormatSchema = z.union([
  z.strictObject({
    width: z.literal(1920),
    height: z.literal(1080),
    fps: z.union([z.literal(24), z.literal(30), z.literal(60)]),
  }),
  z.strictObject({
    width: z.literal(1080),
    height: z.literal(1920),
    fps: z.union([z.literal(24), z.literal(30), z.literal(60)]),
  }),
]);

export function hasDuplicateIds(items: readonly { id: string }[]): boolean {
  return new Set(items.map((item) => item.id)).size !== items.length;
}

export type VideoFormat = z.infer<typeof FormatSchema>;
