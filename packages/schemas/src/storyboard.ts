import { z } from "zod";
import { stateContinuityIssue } from "./authored-state-continuity.ts";
import { NativeBrandPresentationV1Schema } from "./brand-presentation.ts";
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
import {
  SceneSchema,
  SceneWireSchema,
  SceneDomainWireSchema,
  type Scene,
} from "./scenes.ts";
import {
  CacheWorkedExampleSchema,
  cacheExampleIssue,
  cacheExampleNarration,
} from "./cache-worked-example.ts";
import {
  QueueWorkedExampleSchema,
  queueExampleIssue,
  queueExampleNarration,
} from "./queue-worked-example.ts";
import {
  architectureArtworkForDiagram,
  requiresArchitectureArtwork,
  type ArchitectureArtworkBinding,
} from "./diagram-objects.ts";

// Opt-in art direction. No default field: retain all historic theme digests.
export const PsychologyCartoonStyleSchema = z.literal("psychology-cartoon-v1");
export const ThemeSchema = z.strictObject({
  schemaVersion: VersionSchema,
  id: IdSchema,
  name: z.string().min(1).max(80),
  background: ColorSchema,
  foreground: ColorSchema,
  accent: ColorSchema,
  font: z.enum(["sans", "serif", "mono"]),
  visualStyle: PsychologyCartoonStyleSchema.optional(),
  brandPresentation: NativeBrandPresentationV1Schema.optional(),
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

// Explicit master-documentary policy; short child briefs use existing visual sources.
export const TECHNICAL_DOCUMENTARY_VISUAL_POLICY = "technical-documentary-v1";
// Opt-in external authoring only; automatic technical generation remains v1.
export const AUTHORED_DOCUMENTARY_VISUAL_POLICY =
  "authored-technical-documentary-v2";
// Opt-in native import across the shared ordinary-theme duration range.
export const AUTHORED_NATIVE_VISUAL_POLICY = "authored-native-video-v1";

export const AUTHORED_ARTWORK_VISUAL_POLICY = "authored-native-artwork-v1";
export const AUTHORED_COMPOSED_ARTWORK_VISUAL_POLICY =
  "authored-native-artwork-v2";
export const AUTHORED_ILLUSTRATED_VISUAL_POLICY =
  "authored-native-illustrated-v1";

export function isAuthoredNativeVisualPolicy(policy: unknown): boolean {
  return (
    policy === AUTHORED_NATIVE_VISUAL_POLICY ||
    policy === AUTHORED_ARTWORK_VISUAL_POLICY ||
    policy === AUTHORED_COMPOSED_ARTWORK_VISUAL_POLICY ||
    policy === AUTHORED_ILLUSTRATED_VISUAL_POLICY
  );
}
export function isMixedAuthoredVisualPolicy(policy: unknown): boolean {
  return (
    policy === AUTHORED_DOCUMENTARY_VISUAL_POLICY ||
    isAuthoredNativeVisualPolicy(policy)
  );
}

export function supportsAuthoredNativeDuration(seconds: number): boolean {
  return Number.isInteger(seconds) && seconds >= 5 && seconds <= 1200;
}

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
    visualStyle: PsychologyCartoonStyleSchema.optional(),
    documentaryVisualPolicy: z
      .enum([
        TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
        AUTHORED_DOCUMENTARY_VISUAL_POLICY,
        AUTHORED_NATIVE_VISUAL_POLICY,
        AUTHORED_ARTWORK_VISUAL_POLICY,
        AUTHORED_COMPOSED_ARTWORK_VISUAL_POLICY,
        AUTHORED_ILLUSTRATED_VISUAL_POLICY,
      ])
      .optional(),
  })
  .superRefine((brief, ctx) => {
    if (
      brief.documentaryVisualPolicy &&
      (!(isAuthoredNativeVisualPolicy(brief.documentaryVisualPolicy)
        ? supportsAuthoredNativeDuration(brief.targetDurationSec)
        : isDocumentaryDuration(brief.targetDurationSec)) ||
        (brief.documentaryVisualPolicy === AUTHORED_ILLUSTRATED_VISUAL_POLICY
          ? brief.visualStyle !== "psychology-cartoon-v1"
          : brief.visualStyle !== undefined) ||
        brief.visualSources ||
        !["en", "en-us"].includes(brief.language.toLowerCase()))
    )
      ctx.addIssue({
        code: "custom",
        path: ["documentaryVisualPolicy"],
        message: isAuthoredNativeVisualPolicy(brief.documentaryVisualPolicy)
          ? "Authored native video requires a 5–1200 second English brief with the matching visual policy and no short visual-source allowlist."
          : "Technical documentary policy requires a 900–1200 second English ordinary-theme brief without a short visual-source allowlist.",
      });
    if (
      brief.visualStyle === "psychology-cartoon-v1" &&
      ((brief.targetDurationSec > 120 &&
        brief.documentaryVisualPolicy !== AUTHORED_ILLUSTRATED_VISUAL_POLICY) ||
        softwareArchitectureTopic(brief.topic) ||
        (brief.visualSources !== undefined &&
          (brief.visualSources.length !== 1 ||
            brief.visualSources[0] !== "illustrated-storytelling")))
    )
      ctx.addIssue({
        code: "custom",
        path: ["visualStyle"],
        message:
          "Psychology cartoon v1 requires a short non-architecture video with illustrated storytelling.",
      });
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

export const ScriptSchema = ScriptWireSchema.extend({
  segments: z
    .array(
      ScriptWireSchema.shape.segments.element.extend({
        cacheExample: CacheWorkedExampleSchema.optional(),
        queueExample: QueueWorkedExampleSchema.optional(),
      }),
    )
    .min(1)
    .max(LIMITS.maxScenes),
}).superRefine((script, ctx) => {
  const examples = script.segments.flatMap((segment) =>
    [segment.cacheExample, segment.queueExample].filter(Boolean),
  );
  if (examples.length > 1)
    ctx.addIssue({
      code: "custom",
      path: ["segments"],
      message: "At most one structured mechanism example per draft.",
    });
  for (const [index, segment] of script.segments.entries())
    if (segment.cacheExample) {
      const issue = cacheExampleIssue(segment.cacheExample);
      if (
        issue ||
        segment.narration !== cacheExampleNarration(segment.cacheExample)
      )
        ctx.addIssue({
          code: "custom",
          path: ["segments", index, "cacheExample"],
          message: issue ?? "Narration must preserve the authored phases.",
        });
    }
  for (const [index, segment] of script.segments.entries())
    if (segment.queueExample) {
      const issue = queueExampleIssue(segment.queueExample);
      if (
        issue ||
        segment.narration !== queueExampleNarration(segment.queueExample)
      )
        ctx.addIssue({
          code: "custom",
          path: ["segments", index, "queueExample"],
          message:
            issue ?? "Narration must preserve the authored queue phases.",
        });
    }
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
      const continuation = stateContinuityIssue(
        scene,
        storyboard.scenes[index - 1],
      );
      if (continuation)
        ctx.addIssue({
          code: "custom",
          path: ["scenes", index, "conceptualDetail", "continuity"],
          message: continuation,
        });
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

export const getAuthoredStoryboardJsonSchema = () =>
  z.toJSONSchema(
    StoryboardWireSchema.extend({
      scenes: z.array(SceneDomainWireSchema).min(1).max(LIMITS.maxScenes),
    }),
    { target: "draft-2020-12" },
  );

export type Theme = z.infer<typeof ThemeSchema>;
export type CreativeBrief = z.infer<typeof CreativeBriefSchema>;
export type Script = z.infer<typeof ScriptSchema>;
export type Storyboard = z.infer<typeof StoryboardSchema>;

// Reuse the saved visual-source contract, not another production mode.
// Recognize common software architecture subjects even when AI selection or
// conflicting manual families were supplied. This is a conservative topic
// heuristic; ambiguous/unrecognized technical topics use the explicit profile.
export function softwareArchitectureTopic(topic: string): boolean {
  if (
    /\b(?:electrical|electricity|wiring|appliances?|magnetic coils?|voltage)\b/i.test(
      topic,
    )
  )
    return false;
  return /\b(?:circuit breakers?|cascading failures?|load balanc(?:er|ers|ing)|microservices?|distributed systems?|software architecture|system design|cloud computing|cloud architecture|kubernetes|docker|aws|azure|google cloud|api gateways?|apis?|databases?|message queues?|kafka|redis|network protocols?|packet loss|http|tcp|dns|git|ci\/cd|devops|containers?|software engineering|backend|frontend|web servers?|reverse prox(?:y|ies)|rate limit(?:er|ing|s)?|cache(?:s|ing)?|service mesh|event[- ]driven|llms?|large language models?|ai agents?)\b/i.test(
    topic,
  );
}

// Default selection is an allowlist of existing visual families, not a
// fabricated asset or a second model call. Unknown topics can use any of
// these when the narrated situation warrants it; primitive decorative
// whiteboard/comparison symbols are opt-in, not an automatic fallback.
export const DEFAULT_VISUAL_SOURCES: readonly VisualSource[] = [
  "technical-artwork",
  "illustrated-storytelling",
  "characters",
  "diagrams",
  "typography",
];
const HUMAN_VISUAL_SOURCES: readonly VisualSource[] = [
  "illustrated-storytelling",
  "characters",
  "diagrams",
  "typography",
];
type VisualBrief = Pick<
  CreativeBrief,
  | "topic"
  | "visualSources"
  | "targetDurationSec"
  | "visualStyle"
  | "documentaryVisualPolicy"
>;

export function recommendedVisualSources(topic: string): VisualSource[] {
  if (softwareArchitectureTopic(topic)) return ["technical-artwork"];
  if (
    /\b(?:psychology|procrastination|habits?|emotions?|anxiety|relationships?|motivation|cognitive|memory|mental health|human behavior|human behaviour|decision[- ]making|uncertainty|attention|stress|confidence|social comparison)\b/i.test(
      topic,
    )
  )
    return [...HUMAN_VISUAL_SOURCES];
  return [...DEFAULT_VISUAL_SOURCES];
}

function usesRecommendedSources(brief: VisualBrief): boolean {
  const sources = recommendedVisualSources(brief.topic);
  return (
    !brief.visualSources ||
    (brief.visualSources.length === sources.length &&
      sources.every((source) => brief.visualSources!.includes(source)))
  );
}

// The recommended human-content profile excludes standard architecture
// artwork and rejects unresolved typed diagrams. Offer only the existing
// plain conceptual diagram contract to its short-form storyboard planner.
export function recommendedPlainConceptualDiagrams(
  brief: VisualBrief,
): boolean {
  return (
    brief.targetDurationSec <= 120 &&
    !!brief.visualSources &&
    usesRecommendedSources(brief) &&
    brief.visualSources.includes("diagrams") &&
    !brief.visualSources.includes("technical-artwork")
  );
}

export function standardTechnicalArtworkRequired(
  brief: VisualBrief,
  narrative = "",
): boolean {
  if (brief.visualStyle === "psychology-cartoon-v1") return false;
  // Mixed authored policy validates eligible artwork per scene, not by topic.
  if (isMixedAuthoredVisualPolicy(brief.documentaryVisualPolicy)) return false;
  if (brief.documentaryVisualPolicy === TECHNICAL_DOCUMENTARY_VISUAL_POLICY)
    return isDocumentaryDuration(brief.targetDurationSec);
  if (brief.targetDurationSec > 120) return false;
  return (
    softwareArchitectureTopic(brief.topic) ||
    (brief.visualSources?.length === 1 &&
      brief.visualSources[0] === "technical-artwork") ||
    (usesRecommendedSources(brief) &&
      recommendedVisualSources(brief.topic).includes("technical-artwork") &&
      softwareArchitectureTopic(brief.topic + " " + narrative))
  );
}

// Both new short creation workflows persist the same recommended families.
// Explicit selections remain intact, except recognized software architecture
// subjects whose mandatory catalog-only policy is shown before submission.
// Historical stored briefs are not rewritten.
export function productionVisualBrief(brief: CreativeBrief): CreativeBrief {
  if (isMixedAuthoredVisualPolicy(brief.documentaryVisualPolicy)) return brief;
  if (brief.visualStyle === "psychology-cartoon-v1")
    return CreativeBriefSchema.parse({
      ...brief,
      visualSources: ["illustrated-storytelling"],
    });
  if (brief.targetDurationSec > 120) return brief;
  const visualSources = standardTechnicalArtworkRequired(brief)
    ? ["technical-artwork"]
    : (brief.visualSources ?? recommendedVisualSources(brief.topic));
  return CreativeBriefSchema.parse({ ...brief, visualSources });
}

// Use the actual script as a second domain signal without extra inference.
// The original saved allowlist remains unchanged; every downstream boundary
// can derive the same decision from the frozen narration.
export function storyboardVisualBrief(
  brief: CreativeBrief,
  narrative: string,
): CreativeBrief {
  return brief.targetDurationSec <= 120 &&
    standardTechnicalArtworkRequired(brief, narrative)
    ? CreativeBriefSchema.parse({
        ...brief,
        visualSources: ["technical-artwork"],
      })
    : brief;
}

export function visualSourceForScene(scene: Scene): VisualSource | undefined {
  switch (scene.type) {
    case "diagram":
      if ("objectVersion" in scene.props) {
        if (architectureArtworkForDiagram(scene.props, 2))
          return "technical-artwork";
        if (requiresArchitectureArtwork(scene.props)) return undefined;
      }
      return "diagrams";
    case "stick-figure":
      return "characters";
    case "artwork-sequence":
      return undefined;
    case "illustrated-composition":
      return "illustrated-storytelling";
    case "line-chart":
    case "bar-chart":
      return "charts";
    case "whiteboard":
    case "comparison":
      return "whiteboard";
    case "typography":
    case "quote":
      return "typography";
  }
}

export function productionVisualIssue(
  brief: VisualBrief,
  entries: readonly {
    scene: Scene;
    architectureArtwork?: ArchitectureArtworkBinding;
    choreography?: { origin: "ai" | "creator" };
    executionBinding?: unknown;
    illustratedMotion?: { origin: "ai" | "creator" };
  }[],
  requireBinding = false,
): string | undefined {
  if (brief.documentaryVisualPolicy === AUTHORED_ILLUSTRATED_VISUAL_POLICY) {
    if (brief.visualStyle !== "psychology-cartoon-v1")
      return "Authored illustrated production requires the psychology cartoon theme.";

    if (
      entries.some(
        ({ scene }) =>
          scene.type !== "illustrated-composition" ||
          scene.props.storybook === undefined ||
          scene.props.authoredCharacterActions === undefined,
      )
    )
      return "Authored illustrated production requires supported storybook compositions with authored character actions.";

    if (
      requireBinding &&
      entries.some((entry) => entry.illustratedMotion?.origin !== "creator")
    )
      return "Authored illustrated production requires creator-authored measured character-action bindings.";

    return undefined;
  }
  if (
    brief.documentaryVisualPolicy === AUTHORED_COMPOSED_ARTWORK_VISUAL_POLICY
  ) {
    const composed = entries.flatMap(({ scene }) =>
      scene.type === "diagram" && scene.actorArtwork && scene.conceptualDetail
        ? [scene]
        : [],
    );
    if (
      entries.some(({ scene }) =>
        ["whiteboard", "comparison", "artwork-sequence"].includes(scene.type),
      )
    )
      return "Icon-only and legacy sketch compositions are not eligible for composed artwork videos.";
    if (
      entries.some(
        ({ scene }) =>
          scene.type === "diagram" &&
          !scene.actorArtwork &&
          !(scene.cacheExample || scene.queueExample),
      )
    )
      return "Authored explanatory diagrams need a supported actor-artwork treatment or an existing structured mechanism.";
    if (composed.length < Math.max(1, Math.ceil(entries.length / 3)))
      return "Use substantive actor-artwork compositions in at least one third of scenes.";
    if (
      entries.length >= 6 &&
      new Set(composed.map((scene) => scene.conceptualDetail!.kind)).size < 2
    )
      return "Longer storyboards need distinct flow, state or evidence composition families.";
    // Scene IDs and captions alone cannot make an otherwise identical composition new.
    // Reusing a topology for a genuinely different state or evidence is valid.
    const signatures = new Set<string>();
    for (const scene of composed) {
      const signature = JSON.stringify(
        {
          actors: scene.props,
          artwork: scene.actorArtwork,
          detail: scene.conceptualDetail,
        },
        (key, value) =>
          ["phrase", "intro", "summary", "note", "title"].includes(key)
            ? undefined
            : value,
      );
      if (signatures.has(signature))
        return "Do not repeat the same actor composition without changed visual evidence.";
      signatures.add(signature);
    }
    return authoredDocumentaryVisualIssue(entries, requireBinding);
  }
  if (
    entries.some(({ scene }) => scene.type === "diagram" && scene.actorArtwork)
  )
    return "Composed actor artwork requires the authored-native-artwork-v2 policy.";
  if (brief.documentaryVisualPolicy === AUTHORED_ARTWORK_VISUAL_POLICY) {
    if (
      entries.some(
        ({ scene }) =>
          scene.type === "whiteboard" || scene.type === "comparison",
      )
    )
      return "Legacy sketch compositions are not eligible for authored artwork videos.";
    if (
      entries.filter(({ scene }) => scene.type === "artwork-sequence").length <
      Math.ceil(entries.length / 3)
    )
      return "Authored artwork videos require pinned artwork sequences in at least one third of scenes.";
    const signatures = new Set<string>();
    const selectedIds = new Set<string>();
    for (const { scene } of entries) {
      if (scene.type !== "artwork-sequence") continue;
      const signature = scene.props.phases
        .map((phase) =>
          phase.assets
            .map((asset) => asset.id)
            .sort()
            .join("|"),
        )
        .join("/");
      if (signatures.has(signature))
        return "Do not repeat the same artwork sequence across different scenes.";
      signatures.add(signature);
      for (const phase of scene.props.phases)
        for (const asset of phase.assets) selectedIds.add(asset.id);
    }
    if (entries.length >= 6 && selectedIds.size < 4)
      return "Use at least four distinct pinned artwork assets in longer authored storyboards.";
    return authoredDocumentaryVisualIssue(entries, requireBinding);
  }
  if (entries.some(({ scene }) => scene.type === "artwork-sequence"))
    return "Explicit artwork sequences require the authored-native-artwork-v1 policy.";
  if (isMixedAuthoredVisualPolicy(brief.documentaryVisualPolicy))
    return authoredDocumentaryVisualIssue(entries, requireBinding);
  // Style validation is independent of the topic classifier and is also
  // used for one-scene repair, manual approval and measured export.
  for (const [index, { scene }] of entries.entries()) {
    const staged =
      scene.type === "illustrated-composition" &&
      (scene.props.cartoonStage !== undefined ||
        scene.props.storybook !== undefined);
    if (brief.visualStyle === "psychology-cartoon-v1" ? !staged : staged)
      return (
        "Cartoon staging mismatch at scene " +
        (index + 1) +
        ". Use explicit supported cartoon stages only for the psychology cartoon theme; preserve the script."
      );
  }
  const narrative = entries.map(({ scene }) => scene.narration).join(" ");
  if (standardTechnicalArtworkRequired(brief, narrative))
    return standardTechnicalArtworkIssue(entries, requireBinding);
  if (!brief.visualSources) return undefined;
  for (const [index, entry] of entries.entries()) {
    const source = visualSourceForScene(entry.scene);
    if (!source || !brief.visualSources.includes(source))
      return (
        "Visual source at scene " +
        (index + 1) +
        " is " +
        (source ?? "unsupported architecture artwork") +
        ". Allowed visual sources: " +
        brief.visualSources.join(", ") +
        ". Regenerate using only these families, keeping every script ID and narration."
      );
    // Default conceptual diagrams may use plain labeled relations, never
    // semantic glyphs masquerading as specific objects.
    if (
      usesRecommendedSources(brief) &&
      source === "diagrams" &&
      entry.scene.type === "diagram" &&
      "objectVersion" in entry.scene.props
    )
      return (
        "Unsupported object artwork at scene " +
        (index + 1) +
        ". Use a truthful supported illustrated object or a plain conceptual diagram, not a substitute glyph."
      );
    if (requireBinding && source === "technical-artwork") {
      const issue = standardTechnicalArtworkIssue([entry], true);
      if (issue)
        return "Missing standard artwork binding at scene " + (index + 1) + ".";
    }
  }
  return undefined;
}

// Same fail-closed check for model output, transactional workflow and frozen
// render inputs. The existing resolver is the sole source of eligible roles.
export function standardTechnicalArtworkIssue(
  entries: readonly {
    scene: Scene;
    architectureArtwork?: ArchitectureArtworkBinding;
  }[],
  requireBinding = false,
): string | undefined {
  for (const [index, entry] of entries.entries()) {
    const { scene } = entry;
    const artwork =
      scene.type === "diagram" && "objectVersion" in scene.props
        ? architectureArtworkForDiagram(scene.props, 2)
        : undefined;
    if (
      !artwork ||
      (requireBinding &&
        JSON.stringify(entry.architectureArtwork) !== JSON.stringify(artwork))
    )
      return (
        "Standard technical artwork required at scene " +
        (index + 1) +
        ". Use a flat semantic architecture diagram with two to four exact supported roles and version-2 catalog artwork. No generic glyph, whiteboard, comparison, text-only or unsupported-role fallback."
      );
  }
  return undefined;
}

// External authoring may deliberately choose existing native composition
// families. This is not a fallback or permission for AI generation.
export function authoredDocumentaryVisualIssue(
  entries: readonly {
    scene: Scene;
    architectureArtwork?: ArchitectureArtworkBinding;
    choreography?: { origin: "ai" | "creator" };
    executionBinding?: unknown;
  }[],
  requireBinding = false,
): string | undefined {
  for (const [index, entry] of entries.entries()) {
    const { scene } = entry;
    const prefix = "Authored documentary scene " + (index + 1) + ": ";
    if (!scene.narration.trim()) return prefix + "Narration required.";
    switch (scene.type) {
      case "diagram": {
        // Source-backed actor selections are already validated in SceneSchema.
        // Never substitute an inferred standard binding or an unrelated logo.
        const artworkIssue = scene.actorArtwork
          ? undefined
          : standardTechnicalArtworkIssue([entry], requireBinding);
        if (artworkIssue) return prefix + artworkIssue;
        if (!(scene.authoredMotion || scene.queueExample || scene.cacheExample))
          return (
            prefix +
            "Explicit authored phrase motion or a structured mechanism is required."
          );
        if (
          scene.conceptualDetail &&
          ![
            "state-sequence-v1",
            "comparison-v1",
            "comparison-v2",
            "flow-v1",
            "flow-v2",
          ].includes(scene.conceptualDetail.kind)
        )
          return (
            prefix +
            "Use a generic authored visual treatment, not a legacy review adapter."
          );
        if (
          requireBinding &&
          (scene.authoredMotion
            ? entry.choreography?.origin !== "creator"
            : !entry.executionBinding)
        )
          return (
            prefix + "Missing measured authored motion or structured execution."
          );
        break;
      }
      case "line-chart":
      case "bar-chart":
        if (
          !scene.props.provenance ||
          !scene.props.labels ||
          scene.props.labels.some((label) => !label.trim()) ||
          !scene.props.xLabel.trim() ||
          !scene.props.yLabel.trim()
        )
          return (
            prefix +
            "Charts require explicit provenance, axes and labels for every value."
          );
        break;
      case "artwork-sequence":
      case "typography":
      case "comparison":
      case "whiteboard":
        break;
      case "quote":
        if (scene.props.mode !== "takeaway")
          return (
            prefix + "Only authored takeaway text is supported by this policy."
          );
        break;
      default:
        return prefix + "Unsupported authored composition family.";
    }
  }
  return undefined;
}
