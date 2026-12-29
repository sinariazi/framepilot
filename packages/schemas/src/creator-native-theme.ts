import { z } from "zod";
import { VersionSchema, IdSchema, TimestampSchema } from "./primitives.ts";
import {
  ThemeSchema,
  StoryboardSchema,
  productionVisualIssue,
  TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
  isMixedAuthoredVisualPolicy,
} from "./storyboard.ts";
import {
  CreateProjectRequestSchema,
  CreateProjectResponseSchema,
} from "./api.ts";
import { CreatorThemeReferenceV1Schema } from "./creator-channel.ts";
import {
  AuthoredPacingProfileIdSchema,
  MICHAEL_AUTHORED_PACING_PROFILE_ID,
  QWEN_AUTHORED_PACING_PROFILE_ID,
} from "./projects.ts";

// Separate native-production record kind in the SAME immutable preset registry.
// All fields are consumed by the ordinary Studio workflow. A locked profile
// or a full brand preset cannot be silently reduced to this contract.
export const NativeThemeV1Schema = z.strictObject({
  schemaVersion: VersionSchema,
  nativeWorkflow: z.literal(1),
  revision: z.number().int().min(1).max(2147483647),
  theme: ThemeSchema,
});
export const StoredNativeThemeV1Schema = z.strictObject({
  preset: NativeThemeV1Schema,
  sha256: CreatorThemeReferenceV1Schema.shape.sha256,
  createdAt: TimestampSchema,
});
export type NativeThemeV1 = z.infer<typeof NativeThemeV1Schema>;
export type StoredNativeThemeV1 = z.infer<typeof StoredNativeThemeV1Schema>;

export const NativeThemeListResponseSchema = z.strictObject({
  presets: z.array(StoredNativeThemeV1Schema).max(100),
  nextCursor: IdSchema.nullable(),
});
export const CreateNativeThemeRequestSchema = z.strictObject({
  preset: NativeThemeV1Schema,
});
export const AppendNativeThemeRequestSchema = z.strictObject({
  preset: NativeThemeV1Schema,
  expectedVersion: NativeThemeV1Schema.shape.revision,
});
export const CreateNativeVideoRequestSchema = z
  .strictObject({
    title: CreateProjectRequestSchema.shape.title,
    brief: CreateProjectRequestSchema.shape.brief,
    reference: CreatorThemeReferenceV1Schema,
    channelId: IdSchema.optional(),
    authoredStoryboard: StoryboardSchema.optional(),
    authoredPacingProfileId: AuthoredPacingProfileIdSchema.optional(),
    automaticPrivateExport:
      CreateProjectRequestSchema.shape.automaticPrivateExport,
  })
  .superRefine((request, ctx) => {
    // Reuse the existing production request validator, including duration,
    // topic, language, audience and Fast-mode restrictions. The actual saved
    // theme is verified and supplied on the server in the transaction.
    const validated = CreateProjectRequestSchema.safeParse({
      title: request.title,
      brief: request.brief,
      theme: {
        schemaVersion: 1,
        id: request.reference.presetId,
        name: "Validation",
        background: "#FFFFFF",
        foreground: "#000000",
        accent: "#000000",
        font: "sans",
        ...(request.brief.visualStyle
          ? { visualStyle: request.brief.visualStyle }
          : {}),
      },
      automaticPrivateExport: request.automaticPrivateExport,
    });
    if (
      isMixedAuthoredVisualPolicy(request.brief.documentaryVisualPolicy) &&
      !request.authoredStoryboard
    )
      ctx.addIssue({
        code: "custom",
        path: ["authoredStoryboard"],
        message: "Authored video requires a complete imported storyboard.",
      });
    if (request.authoredPacingProfileId && !request.authoredStoryboard)
      ctx.addIssue({
        code: "custom",
        path: ["authoredPacingProfileId"],
        message: "Authored pacing requires an imported storyboard.",
      });
    if (
      request.authoredPacingProfileId === MICHAEL_AUTHORED_PACING_PROFILE_ID &&
      (!["en", "en-us"].includes(request.brief.language.toLowerCase()) ||
        !isMixedAuthoredVisualPolicy(request.brief.documentaryVisualPolicy))
    )
      ctx.addIssue({
        code: "custom",
        path: ["authoredPacingProfileId"],
        message: "Michael requires a compatible English authored native video.",
      });
    if (
      request.authoredPacingProfileId === QWEN_AUTHORED_PACING_PROFILE_ID &&
      (!["en", "en-us"].includes(request.brief.language.toLowerCase()) ||
        !isMixedAuthoredVisualPolicy(request.brief.documentaryVisualPolicy))
    )
      ctx.addIssue({
        code: "custom",
        path: ["authoredPacingProfileId"],
        message: "Qwen requires a compatible English authored native video.",
      });
    if (request.authoredStoryboard) {
      const board = request.authoredStoryboard;
      if (
        request.automaticPrivateExport ||
        (request.brief.documentaryVisualPolicy !==
          TECHNICAL_DOCUMENTARY_VISUAL_POLICY &&
          !isMixedAuthoredVisualPolicy(
            request.brief.documentaryVisualPolicy,
          )) ||
        board.themeId !== request.brief.themeId ||
        board.format.width !== request.brief.format.width ||
        board.format.height !== request.brief.format.height ||
        board.format.fps !== request.brief.format.fps ||
        board.scenes.some((scene) => !scene.narration.trim()) ||
        Math.round(
          board.scenes.reduce(
            (sum, scene) => sum + scene.estimatedDurationSec,
            0,
          ) * 10,
        ) !==
          request.brief.targetDurationSec * 10 ||
        productionVisualIssue(
          request.brief,
          board.scenes.map((scene) => ({ scene })),
        )
      )
        ctx.addIssue({
          code: "custom",
          path: ["authoredStoryboard"],
          message:
            "Imported storyboard requires the exact brief, total duration, narration, selected visual policy and manual approval.",
        });
    }
    if (!validated.success)
      ctx.addIssue({
        code: "custom",
        path: ["brief"],
        message: "Invalid native production brief or theme identity.",
      });
  });
export type CreateNativeVideoRequest = z.infer<
  typeof CreateNativeVideoRequestSchema
>;
export const CreateNativeVideoResponseSchema =
  CreateProjectResponseSchema.extend({
    binding: StoredNativeThemeV1Schema,
  });
