import { z } from "zod";
import { IdSchema } from "./primitives.ts";
import { CreativeBriefSchema, ThemeSchema } from "./storyboard.ts";
import { ProjectSchema } from "./projects.ts";

export const CreateProjectRequestSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(160),
    brief: CreativeBriefSchema,
    theme: ThemeSchema,
  })
  .superRefine(({ brief, theme }, ctx) => {
    if (
      brief.themeId !== theme.id ||
      !["en", "en-us"].includes(brief.language.toLowerCase()) ||
      brief.targetDurationSec > 120 ||
      !brief.topic.trim() ||
      !brief.audience.trim()
    )
      ctx.addIssue({
        code: "custom",
        path: ["brief"],
        message:
          "Workflow requires matching theme, English and a valid brief up to 120 seconds.",
      });
  });
export const ListRequestSchema = z.strictObject({
  limit: z.number().int().min(1).max(100),
  after: IdSchema.optional(),
});
export const RevisionSummarySchema = z.strictObject({
  id: IdSchema,
  revisionNumber: z.number().int().positive(),
  status: z.enum(["draft", "approved"]),
});
export const CreateProjectResponseSchema = z.strictObject({
  projectId: IdSchema,
  revisionId: IdSchema,
});
export const ProjectListResponseSchema = z.strictObject({
  projects: z.array(ProjectSchema),
  nextCursor: IdSchema.nullable(),
});
export const ProjectDetailResponseSchema = z.strictObject({
  project: ProjectSchema,
  revisions: z.array(RevisionSummarySchema),
  nextCursor: IdSchema.nullable(),
});
export const ApiErrorCodeSchema = z.enum([
  "INVALID_REQUEST",
  "FORBIDDEN",
  "NOT_FOUND",
  "METHOD_NOT_ALLOWED",
  "PAYLOAD_TOO_LARGE",
  "UNSUPPORTED_MEDIA_TYPE",
  "CONFLICT",
  "INTERNAL_ERROR",
]);
export const ApiErrorSchema = z.strictObject({
  error: z.strictObject({ code: ApiErrorCodeSchema, message: z.string() }),
});
export type CreateProjectRequest = z.infer<typeof CreateProjectRequestSchema>;
export type CreateProjectResponse = z.infer<typeof CreateProjectResponseSchema>;
export type ProjectListResponse = z.infer<typeof ProjectListResponseSchema>;
export type ProjectDetailResponse = z.infer<typeof ProjectDetailResponseSchema>;
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;
