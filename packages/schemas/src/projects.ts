import { z } from "zod";
import { IdSchema, TimestampSchema, VersionSchema } from "./primitives.ts";
import { CreativeBriefSchema, StoryboardSchema } from "./storyboard.ts";
import { SceneProposalRequestSchema } from "./scene-proposals.ts";
import { NarrationSettingsSchema } from "./media.ts";

export const ProjectSchema = z.strictObject({
  schemaVersion: VersionSchema,
  id: IdSchema,
  title: z.string().min(1).max(160),
  createdAt: TimestampSchema,
  updatedAt: TimestampSchema,
  currentDraftRevisionId: IdSchema.optional(),
});
export const ProjectRevisionSchema = z
  .strictObject({
    schemaVersion: VersionSchema,
    id: IdSchema,
    projectId: IdSchema,
    revisionNumber: z.number().int().positive(),
    status: z.enum(["draft", "approved"]),
    brief: CreativeBriefSchema,
    storyboard: StoryboardSchema.optional(),
    createdAt: TimestampSchema,
    approvedAt: TimestampSchema.optional(),
  })
  .superRefine((revision, ctx) => {
    if (
      revision.status === "approved" &&
      (!revision.storyboard || !revision.approvedAt)
    )
      ctx.addIssue({
        code: "custom",
        path: ["status"],
        message:
          "Approved revisions require a storyboard and approval timestamp.",
      });
    if (revision.status === "draft" && revision.approvedAt)
      ctx.addIssue({
        code: "custom",
        path: ["approvedAt"],
        message: "Draft revisions cannot have an approval timestamp.",
      });
    if (
      revision.storyboard &&
      (revision.storyboard.themeId !== revision.brief.themeId ||
        revision.storyboard.format.width !== revision.brief.format.width ||
        revision.storyboard.format.height !== revision.brief.format.height ||
        revision.storyboard.format.fps !== revision.brief.format.fps)
    )
      ctx.addIssue({
        code: "custom",
        path: ["storyboard"],
        message: "Storyboard format and theme must match the brief.",
      });
  });

const job = {
  schemaVersion: VersionSchema,
  projectId: IdSchema,
  revisionId: IdSchema,
};
export const RegenerateMediaRequestSchema = z.strictObject({
  expectedManifestId: IdSchema,
  sceneId: IdSchema,
  mode: z.enum(["captions", "narration"]),
});
export type RegenerateMediaRequest = z.infer<
  typeof RegenerateMediaRequestSchema
>;
export const JobInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    ...job,
    kind: z.literal("generate-storyboard"),
    brief: CreativeBriefSchema,
  }),
  z.strictObject({
    ...job,
    kind: z.literal("regenerate-scene"),
    ...SceneProposalRequestSchema.shape,
  }),
  z.strictObject({
    ...job,
    kind: z.literal("prepare-media"),
    narrationSettings: NarrationSettingsSchema.optional(),
  }),
  z.strictObject({
    ...job,
    kind: z.literal("voice-preview"),
    narrationSettings: NarrationSettingsSchema,
  }),
  z.strictObject({
    ...job,
    kind: z.literal("regenerate-media"),
    ...RegenerateMediaRequestSchema.shape,
    narrationSettings: NarrationSettingsSchema,
  }),
  z.strictObject({
    ...job,
    kind: z.literal("prepare-brand-media"),
    presetId: IdSchema,
    presetVersion: z.number().int().min(1).max(2147483647),
    presetSha256: z.string().regex(/^[a-f0-9]{64}$/),
    narrationSettings: NarrationSettingsSchema,
  }),
  z.strictObject({ ...job, kind: z.literal("render"), manifestId: IdSchema }),
  z.strictObject({
    ...job,
    kind: z.literal("render-brand"),
    brandPlanId: IdSchema,
    brandPlanSha256: z.string().regex(/^[a-f0-9]{64}$/),
    captionMode: z.enum(["burned-in", "sidecar"]),
  }),
]);
export type Project = z.infer<typeof ProjectSchema>;
export type ProjectRevision = z.infer<typeof ProjectRevisionSchema>;
export type JobInput = z.infer<typeof JobInputSchema>;
