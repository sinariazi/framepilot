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
import { SceneSchema, SceneWireSchema, type Scene } from "./scenes.ts";
import { architectureArtworkForDiagram, type ArchitectureArtworkBinding } from "./diagram-objects.ts";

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


// Reuse the saved visual-source contract, not another production mode.
// Recognize common software architecture subjects even when AI selection or
// conflicting manual families were supplied. This is a conservative topic
// heuristic; ambiguous/unrecognized technical topics use the explicit profile.
export function softwareArchitectureTopic(topic: string): boolean {
  if (/\b(?:electrical|electricity|wiring|appliances?|magnetic coils?|voltage)\b/i.test(topic)) return false;
  return /\b(?:circuit breakers?|cascading failures?|load balanc(?:er|ers|ing)|microservices?|distributed systems?|software architecture|system design|cloud computing|cloud architecture|kubernetes|docker|aws|azure|google cloud|api gateways?|apis?|databases?|message queues?|kafka|redis|network protocols?|packet loss|http|tcp|dns|git|ci\/cd|devops|containers?|software engineering|backend|frontend|web servers?|reverse prox(?:y|ies)|rate limit(?:er|ing|s)?|cache(?:s|ing)?|service mesh|event[- ]driven|llms?|large language models?|ai agents?)\b/i.test(topic);
}

export function standardTechnicalArtworkRequired(
  brief: Pick<CreativeBrief, "topic" | "visualSources">,
): boolean {
  return softwareArchitectureTopic(brief.topic) ||
    (brief.visualSources?.length === 1 && brief.visualSources[0] === "technical-artwork");
}

// New automatic projects default to the technical profile, not unrestricted
// icon selection. Explicit nontechnical choices remain available for other
// niches. Persist the normalized brief once, before the job is enqueued.
export function productionVisualBrief(brief: CreativeBrief, automatic = false): CreativeBrief {
  if (brief.targetDurationSec > 120) return brief;
  if (standardTechnicalArtworkRequired(brief) || (automatic && !brief.visualSources))
    return CreativeBriefSchema.parse({ ...brief, visualSources: ["technical-artwork"] });
  return brief;
}

// Same fail-closed check for model output, transactional workflow and frozen
// render inputs. The existing resolver is the sole source of eligible roles.
export function standardTechnicalArtworkIssue(
  entries: readonly { scene: Scene; architectureArtwork?: ArchitectureArtworkBinding }[],
  requireBinding = false,
): string | undefined {
  for (const [index, entry] of entries.entries()) {
    const { scene } = entry;
    const artwork = scene.type === "diagram" && "objectVersion" in scene.props
      ? architectureArtworkForDiagram(scene.props, 2)
      : undefined;
    if (!artwork || (requireBinding && JSON.stringify(entry.architectureArtwork) !== JSON.stringify(artwork)))
      return "Standard technical artwork required at scene " + (index + 1) +
        ". Use a flat semantic architecture diagram with two to four exact supported roles and version-2 catalog artwork. No generic glyph, whiteboard, comparison, text-only or unsupported-role fallback.";
  }
  return undefined;
}
