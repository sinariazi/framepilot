import { z } from "zod";
import {
  ColorSchema,
  FormatSchema,
  IdSchema,
  LanguageSchema,
  LIMITS,
  TargetDurationSchema,
  VersionSchema,
  hasDuplicateIds,
} from "./primitives.ts";
import { SceneSchema, SceneWireSchema } from "./scenes.ts";

export const ThemeSchema = z.strictObject({
  schemaVersion: VersionSchema,
  id: IdSchema,
  name: z.string().min(1).max(80),
  background: ColorSchema,
  foreground: ColorSchema,
  accent: ColorSchema,
  font: z.enum(["sans", "serif", "mono"]),
});

// Optional, explicit initial generation allowlist. Absence preserves legacy
// automatic visual selection and historical brief fingerprints.
export const VISUAL_SOURCE_IDS = [
  "technical-artwork",
  "characters",
  "illustrated-storytelling",
  "diagrams",
  "charts",
  "whiteboard",
  "typography",
] as const;
export const VisualSourceSchema = z.enum(VISUAL_SOURCE_IDS);
export type VisualSource = z.infer<typeof VisualSourceSchema>;
export const VisualSourcesSchema = z
  .array(VisualSourceSchema)
  .min(1)
  .max(VISUAL_SOURCE_IDS.length)
  .refine((sources) => new Set(sources).size === sources.length, {
    message: "Visual sources must be unique.",
  });

export const CreativeBriefSchema = z
  .strictObject({
    schemaVersion: VersionSchema,
    topic: z.string().min(1).max(500),
    audience: z.string().min(1).max(200),
    tone: z.enum([
      "educational",
      "conversational",
      "professional",
      "reflective",
      "motivational",
    ]),
    language: LanguageSchema,
    targetDurationSec: TargetDurationSchema,
    format: FormatSchema,
    themeId: IdSchema,
    instructions: z.string().max(2000).optional(),
    visualSources: VisualSourcesSchema.optional(),
  })
  .superRefine((brief, ctx) => {
    if (brief.visualSources && brief.targetDurationSec > 120)
      ctx.addIssue({
        code: "custom",
        path: ["visualSources"],
        message:
          "Explicit visual source selection currently supports short videos up to 120 seconds.",
      });
  });

// The long-form path is deliberately bounded separately from short drafts.
export const MIN_DOCUMENTARY_SECONDS = 900;
export const MAX_DOCUMENTARY_SECONDS = 1200;

export function isDocumentaryDuration(seconds: number): boolean {
  return (
    Number.isInteger(seconds) &&
    seconds >= MIN_DOCUMENTARY_SECONDS &&
    seconds <= MAX_DOCUMENTARY_SECONDS
  );
}

export function supportsInitialDraftDuration(seconds: number): boolean {
  return (
    (Number.isInteger(seconds) && seconds >= 5 && seconds <= 120) ||
    isDocumentaryDuration(seconds)
  );
}

export const ScriptWireSchema = z.strictObject({
  schemaVersion: VersionSchema,
  title: z.string().min(1).max(160),
  language: LanguageSchema,
  segments: z
    .array(
      z.strictObject({
        id: IdSchema,
        heading: z.string().min(1).max(140),
        narration: z.string().min(1).max(LIMITS.maxNarrationChars),
      }),
    )
    .min(1)
    .max(LIMITS.maxScenes),
});

export const ScriptSchema = ScriptWireSchema.superRefine((script, ctx) => {
  if (hasDuplicateIds(script.segments))
    ctx.addIssue({
      code: "custom",
      path: ["segments"],
      message: "Script segment IDs must be unique.",
    });
});

const header = {
  schemaVersion: VersionSchema,
  title: z.string().min(1).max(160),
  format: FormatSchema,
  themeId: IdSchema,
};
export const StoryboardWireSchema = z.strictObject({
  ...header,
  scenes: z.array(SceneWireSchema).min(1).max(LIMITS.maxScenes),
});
export const StoryboardSchema = z
  .strictObject({
    ...header,
    scenes: z.array(SceneSchema).min(1).max(LIMITS.maxScenes),
  })
  .superRefine((storyboard, ctx) => {
    storyboard.scenes.forEach((scene, index) => {
      if (
        scene.type === "diagram" &&
        scene.objectAnimation &&
        scene.objectAnimation.fps !== storyboard.format.fps
      )
        ctx.addIssue({
          code: "custom",
          path: ["scenes", index, "objectAnimation", "fps"],
          message: "Animation frame rate must match the storyboard format.",
        });
    });
    if (hasDuplicateIds(storyboard.scenes))
      ctx.addIssue({
        code: "custom",
        path: ["scenes"],
        message: "Scene IDs must be unique.",
      });
    if (
      storyboard.scenes.reduce(
        (sum, scene) => sum + scene.estimatedDurationSec,
        0,
      ) > LIMITS.maxVideoSeconds
    )
      ctx.addIssue({
        code: "custom",
        path: ["scenes"],
        message: "Estimated video duration exceeds 30 minutes.",
      });
  });

// Provider-facing schemas describe only structural constraints. Every response
// must also pass the semantic validators above before it can be used.
export const getScriptJsonSchema = () =>
  z.toJSONSchema(ScriptWireSchema, { target: "draft-2020-12" });
export const getStoryboardJsonSchema = () =>
  z.toJSONSchema(StoryboardWireSchema, { target: "draft-2020-12" });

export type Theme = z.infer<typeof ThemeSchema>;
export type CreativeBrief = z.infer<typeof CreativeBriefSchema>;
export type Script = z.infer<typeof ScriptSchema>;
export type Storyboard = z.infer<typeof StoryboardSchema>;
