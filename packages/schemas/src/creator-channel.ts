import { z } from "zod";
import {
  ChannelProfileRefV1Schema,
  StoredChannelProfileSchema,
} from "./channel-profile.ts";
import { IdSchema, VersionSchema } from "./primitives.ts";

// Group existing immutable brand/profile versions. A creator channel is
// not itself a theme, an artwork registry, or a production configuration.
export const CreatorThemeReferenceV1Schema = ChannelProfileRefV1Schema.extend({
  sha256: StoredChannelProfileSchema.shape.sha256,
});

export const CreatorChannelV1Schema = z
  .strictObject({
    schemaVersion: VersionSchema,
    id: IdSchema,
    name: z.string().trim().min(1).max(80),
    themes: z.array(CreatorThemeReferenceV1Schema).min(1).max(100),
    defaultPresetId: IdSchema,
  })
  .superRefine((channel, ctx) => {
    const ids = new Set(channel.themes.map((theme) => theme.presetId));
    if (ids.size !== channel.themes.length)
      ctx.addIssue({
        code: "custom",
        path: ["themes"],
        message: "Each distinct theme has one selected version in a channel.",
      });
    if (!ids.has(channel.defaultPresetId))
      ctx.addIssue({
        code: "custom",
        path: ["defaultPresetId"],
        message: "Default theme must belong to this channel.",
      });
  });

export const StoredCreatorChannelV1Schema = z.strictObject({
  channel: CreatorChannelV1Schema,
  editVersion: z.number().int().min(1).max(2147483647),
});
export type StoredCreatorChannelV1 = z.infer<
  typeof StoredCreatorChannelV1Schema
>;

export const CreatorChannelListResponseSchema = z.strictObject({
  channels: z.array(StoredCreatorChannelV1Schema).max(100),
  nextCursor: IdSchema.nullable(),
});
export const CreateCreatorChannelRequestSchema = z.strictObject({
  channel: CreatorChannelV1Schema,
});
export const ReplaceCreatorChannelRequestSchema = z.strictObject({
  channel: CreatorChannelV1Schema,
  expectedEditVersion: StoredCreatorChannelV1Schema.shape.editVersion,
});

export type CreatorChannelV1 = z.infer<typeof CreatorChannelV1Schema>;
export type CreatorThemeReferenceV1 = z.infer<
  typeof CreatorThemeReferenceV1Schema
>;

// Only a channel-origin creation uses this resolver. Standalone creation
// resolves the exact saved preset independently, without channel membership.
// Never silently select another version or switch to the default on conflict.
export function resolveCreatorChannelThemeV1(
  channelInput: unknown,
  requestedThemeInput?: unknown,
): CreatorThemeReferenceV1 {
  const channel = CreatorChannelV1Schema.parse(channelInput);
  const requested =
    requestedThemeInput === undefined
      ? undefined
      : CreatorThemeReferenceV1Schema.parse(requestedThemeInput);
  const selected = channel.themes.find(
    (theme) =>
      theme.presetId === (requested?.presetId ?? channel.defaultPresetId),
  );
  if (!selected)
    throw new Error("Requested theme does not belong to this channel.");
  if (
    requested &&
    (requested.presetVersion !== selected.presetVersion ||
      requested.sha256 !== selected.sha256)
  )
    throw new Error("Requested channel theme version or digest changed.");
  return selected;
}
