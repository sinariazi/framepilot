import { z } from "zod";
import { ActorArtworkSchema, actorArtworkIssue } from "./actor-artwork.ts";
import {
  ArtworkSequencePropsSchema,
  artworkSequenceIssue,
} from "./artwork-sequence.ts";
import {
  AuthoredMotionSchema,
  authoredMotionIssue,
} from "./authored-motion.ts";
import {
  ConceptualDetailSchema,
  conceptualDetailIssue,
} from "./conceptual-detail.ts";
import { IllustratedCompositionV1Schema } from "./illustrated-composition.ts";
import {
  CacheWorkedExampleSchema,
  cacheExampleNarration,
  cacheExampleIssue,
  cacheExampleDiagram,
} from "./cache-worked-example.ts";
import {
  QueueWorkedExampleSchema,
  queueExampleNarration,
  queueExampleIssue,
  queueExampleDiagram,
} from "./queue-worked-example.ts";
import {
  IdSchema,
  LIMITS,
  SecondsSchema,
  hasDuplicateIds,
} from "./primitives.ts";

import {
  ObjectDiagramPropsSchema,
  ObjectDiagramPropsWireSchema,
} from "./diagram-objects.ts";

import {
  ObjectAnimationBindingSchema,
  SceneObjectAnimationSchema,
} from "./object-animations.ts";

const base = {
  id: IdSchema,
  estimatedDurationSec: SecondsSchema,
  narration: z.string().max(LIMITS.maxNarrationChars),
};
const headline = z.string().min(1).max(140);
const shortLabel = z.string().min(1).max(80);

const TypographyPropsSchema = z.strictObject({
  headline,
  subheadline: z.string().max(200).optional(),
  animation: z.enum(["fade-up", "typewriter", "scale-in"]),
});
export const FIGURE_ACTIONS = [
  "reading",
  "watering",
  "computer-work",
  "waving",
  "presenting",
  "walking-cycle",
  "celebrating",
] as const;
export const FigureActionSchema = z.enum(FIGURE_ACTIONS);
export type FigureAction = z.infer<typeof FigureActionSchema>;

export const FIGURE_ACTION_POSES = {
  reading: "sitting",
  watering: "standing",
  "computer-work": "sitting",
  waving: "standing",
  presenting: "standing",
  "walking-cycle": "walking",
  celebrating: "standing",
} as const satisfies Record<FigureAction, "standing" | "sitting" | "walking">;

export const PresentationBoardSchema = z.strictObject({
  title: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[^\r\n]+$/)
    .regex(/\S/),
  points: z
    .array(
      z
        .string()
        .min(1)
        .max(64)
        .regex(/^[^\r\n]+$/)
        .regex(/\S/),
    )
    .min(1)
    .max(3),
});
export type PresentationBoard = z.infer<typeof PresentationBoardSchema>;

const StickFigurePropsSchema = z.strictObject({
  action: FigureActionSchema.optional(),
  presentation: PresentationBoardSchema.optional(),
  character: z.enum(["person", "guide"]),
  pose: z.enum(["standing", "sitting", "thinking", "pointing", "walking"]),
  emotion: z.enum(["neutral", "happy", "sad", "confused", "determined"]),
  animation: z.enum(["idle", "walk", "gesture", "appear"]),
  label: shortLabel.optional(),
});
export const LegacyDiagramPropsSchema = z.strictObject({
  title: headline,
  layout: z.enum(["horizontal", "vertical", "radial"]),
  nodes: z
    .array(z.strictObject({ id: IdSchema, label: shortLabel }))
    .min(1)
    .max(LIMITS.maxNodes),
  edges: z
    .array(z.strictObject({ from: IdSchema, to: IdSchema }))
    .max(LIMITS.maxEdges),
  animation: z.enum(["reveal", "flow"]),
});
export const ChartProvenanceSchema = z.enum([
  "illustrative",
  "creator-provided",
]);
export type ChartProvenance = z.infer<typeof ChartProvenanceSchema>;

const ChartPropsSchema = z.strictObject({
  provenance: ChartProvenanceSchema.optional(),
  title: headline,
  xLabel: shortLabel,
  yLabel: shortLabel,
  values: z
    .array(z.number().finite().min(-1e9).max(1e9))
    .min(2)
    .max(LIMITS.maxChartValues),
  labels: z.array(shortLabel).min(2).max(LIMITS.maxChartValues).optional(),
  animation: z.enum(["draw-line", "grow-bars"]),
});

export const COMPARISON_SYMBOLS = [
  "hub",
  "network",
  "sequence",
  "cycle",
] as const;
export type ComparisonSymbol = (typeof COMPARISON_SYMBOLS)[number];

const comparisonText = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[^\r\n]+$/)
    .regex(/\S/);
const ComparisonSideSchema = z.strictObject({
  label: comparisonText(40),
  detail: comparisonText(80),
  symbol: z.enum(COMPARISON_SYMBOLS),
});
const ComparisonPropsSchema = z.strictObject({
  title: comparisonText(80),
  left: ComparisonSideSchema,
  right: ComparisonSideSchema,
  animation: z.enum(["reveal"]),
});

export const WHITEBOARD_SYMBOLS = [
  "observe",
  "idea",
  "action",
  "check",
] as const;
export type WhiteboardSymbol = (typeof WHITEBOARD_SYMBOLS)[number];
const WhiteboardStepSchema = z.strictObject({
  label: comparisonText(48),
  symbol: z.enum(WHITEBOARD_SYMBOLS),
});
const WhiteboardPropsSchema = z.strictObject({
  title: comparisonText(80),
  steps: z.array(WhiteboardStepSchema).min(2).max(4),
  animation: z.literal("draw"),
});

// Model-authored takeaways cannot carry attribution. Only creator-edited
// scenes may carry supplied quotation metadata; this is not source verification.
export const QuoteTakeawayPropsSchema = z.strictObject({
  mode: z.literal("takeaway"),
  text: comparisonText(220),
  animation: z.literal("reveal"),
});
const QuotePropsSchema = z.discriminatedUnion("mode", [
  QuoteTakeawayPropsSchema,
  z.strictObject({
    mode: z.literal("quotation"),
    text: comparisonText(220),
    attribution: comparisonText(80),
    source: comparisonText(100),
    animation: z.literal("reveal"),
  }),
]);

export const SceneWireSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...base,
    type: z.literal("typography"),
    props: TypographyPropsSchema,
  }),
  z.strictObject({
    ...base,
    type: z.literal("stick-figure"),
    props: StickFigurePropsSchema,
  }),
  z.strictObject({
    ...base,
    type: z.literal("diagram"),
    props: z.union([LegacyDiagramPropsSchema, ObjectDiagramPropsWireSchema]),
  }),
  z.strictObject({
    ...base,
    type: z.literal("line-chart"),
    props: ChartPropsSchema,
  }),
  z.strictObject({
    ...base,
    type: z.literal("bar-chart"),
    props: ChartPropsSchema,
  }),
  z.strictObject({
    ...base,
    type: z.literal("comparison"),
    props: ComparisonPropsSchema,
  }),
  z.strictObject({
    ...base,
    type: z.literal("whiteboard"),
    props: WhiteboardPropsSchema,
  }),
  z.strictObject({
    ...base,
    type: z.literal("quote"),
    props: QuotePropsSchema,
  }),
  z.strictObject({
    ...base,
    type: z.literal("illustrated-composition"),
    props: IllustratedCompositionV1Schema,
  }),
]);

// Provider-facing wire schemas deliberately remain unchanged until AI
// animation planning is separately qualified.
const [
  typography,
  figure,
  diagram,
  line,
  bar,
  comparison,
  whiteboard,
  quote,
  illustrated,
] = SceneWireSchema.options;
export const SceneDomainWireSchema = z.discriminatedUnion("type", [
  typography,
  figure,
  diagram.extend({
    objectAnimation: SceneObjectAnimationSchema.optional(),
    authoredMotion: AuthoredMotionSchema.optional(),
    cacheExample: CacheWorkedExampleSchema.optional(),
    queueExample: QueueWorkedExampleSchema.optional(),
    // Explicit explanatory world: emphasis, not simulated runtime state.
    visualIntent: z.literal("conceptual-v1").optional(),
    conceptualDetail: ConceptualDetailSchema.optional(),
    actorArtwork: ActorArtworkSchema.optional(),
  }),
  line,
  bar,
  comparison,
  whiteboard,
  quote,
  illustrated,
  z.strictObject({
    ...base,
    type: z.literal("artwork-sequence"),
    props: ArtworkSequencePropsSchema,
  }),
]);

export const SceneSchema = SceneDomainWireSchema.superRefine((scene, ctx) => {
  if (scene.type === "artwork-sequence") {
    const issue = artworkSequenceIssue(scene.props, scene.narration);
    if (issue)
      ctx.addIssue({ code: "custom", path: ["props"], message: issue });
  }
  if (scene.type === "diagram" && scene.actorArtwork) {
    const issue =
      !("objectVersion" in scene.props) ||
      scene.visualIntent !== "conceptual-v1"
        ? "Pinned actor artwork requires a conceptual semantic graph."
        : actorArtworkIssue(
            scene.actorArtwork,
            scene.props,
            scene.conceptualDetail?.kind,
          );
    if (issue)
      ctx.addIssue({ code: "custom", path: ["actorArtwork"], message: issue });
  }
  if (scene.type === "diagram" && scene.authoredMotion) {
    const issue =
      !("objectVersion" in scene.props) ||
      scene.objectAnimation ||
      scene.queueExample ||
      scene.cacheExample ||
      scene.props.transportPresentation
        ? "Authored phrase motion requires an unanimated semantic diagram, without another execution contract."
        : authoredMotionIssue(
            scene.authoredMotion,
            scene.narration,
            scene.props,
            scene.visualIntent === "conceptual-v1",
          );
    if (issue)
      ctx.addIssue({
        code: "custom",
        path: ["authoredMotion"],
        message: issue,
      });
  }
  if (scene.type === "diagram" && scene.conceptualDetail) {
    const detail = scene.conceptualDetail;
    if (
      ((detail.kind === "flow-v2" && detail.direction === "guided-v1") ||
        (detail.kind === "state-sequence-v1" &&
          (detail.presentation === "layered-actors-v1" ||
            detail.presentation === "mechanism-board-v1")) ||
        (detail.kind === "comparison-v2" &&
          (detail.presentation === "instructional-v1" ||
            detail.presentation === "integrated-v1" ||
            detail.phases.some((phase) =>
              phase.panels.some((p) => p.type === "unit-stack-v1"),
            )))) &&
      scene.actorArtwork?.version !== 2
    )
      ctx.addIssue({
        code: "custom",
        path: ["actorArtwork"],
        message:
          "Guided flows, layered states, mechanism boards, instructional panels and unit stacks require version 2 pinned actor artwork.",
      });
    const issue =
      scene.visualIntent !== "conceptual-v1" ||
      !("objectVersion" in scene.props)
        ? "Illustrative details require a conceptual architecture scene."
        : conceptualDetailIssue(
            scene.conceptualDetail,
            scene.narration,
            scene.props,
          );
    if (issue)
      ctx.addIssue({
        code: "custom",
        path: ["conceptualDetail"],
        message: issue,
      });
  }
  if (scene.type === "diagram" && scene.visualIntent === "conceptual-v1") {
    const props = scene.props;
    if (
      scene.cacheExample ||
      scene.queueExample ||
      !("objectVersion" in props) ||
      props.animation !== "reveal" ||
      props.transportPresentation ||
      props.groups.length ||
      props.nodes.length < 2
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["visualIntent"],
        message:
          "Conceptual architecture requires a flat reveal diagram, not an execution example.",
      });
    } else {
      const reached = new Set([props.nodes[0]!.id]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const edge of props.edges) {
          if (reached.has(edge.from) || reached.has(edge.to)) {
            if (!reached.has(edge.from) || !reached.has(edge.to))
              changed = true;
            reached.add(edge.from);
            reached.add(edge.to);
          }
        }
      }
      if (props.nodes.some((node) => !reached.has(node.id)))
        ctx.addIssue({
          code: "custom",
          path: ["props", "edges"],
          message:
            "Conceptual architecture graph must connect every displayed component.",
        });
    }
    if (
      scene.objectAnimation?.plan.events.some(
        (event) => event.type !== "highlight",
      )
    )
      ctx.addIssue({
        code: "custom",
        path: ["objectAnimation"],
        message:
          "Conceptual architecture permits caption-grounded highlights only, not operational states or transfers.",
      });
  }
  if (scene.type === "diagram" && scene.cacheExample) {
    const example = scene.cacheExample;
    const expected = cacheExampleDiagram(
      scene.id,
      example,
      scene.props.layout === "vertical",
    );
    const issue = cacheExampleIssue(example);
    if (
      issue ||
      scene.narration !== cacheExampleNarration(example) ||
      scene.objectAnimation ||
      !("objectVersion" in scene.props) ||
      scene.props.layout !== expected.layout ||
      scene.props.title !== expected.title ||
      scene.props.animation !== "flow" ||
      scene.props.groups.length ||
      scene.props.transportPresentation ||
      scene.props.nodes.length !== expected.nodes.length ||
      scene.props.nodes.some((node, index) => {
        const wanted = expected.nodes[index]!;
        return (
          node.id !== wanted.id ||
          node.label !== wanted.label ||
          node.kind !== wanted.kind ||
          node.groupId !== undefined
        );
      }) ||
      scene.props.edges.length !== expected.edges.length ||
      scene.props.edges.some(
        (edge, index) =>
          edge.from !== expected.edges[index]!.from ||
          edge.to !== expected.edges[index]!.to,
      )
    )
      ctx.addIssue({
        code: "custom",
        path: ["cacheExample"],
        message:
          issue ??
          "Cache example must preserve its authored narration and canonical graph.",
      });
  }
  if (scene.type === "diagram" && scene.queueExample) {
    const props = scene.props;
    const expected = queueExampleDiagram(
      props.title,
      props.layout === "vertical",
    );
    const issue = queueExampleIssue(scene.queueExample);
    if (
      issue ||
      scene.cacheExample ||
      scene.visualIntent ||
      scene.objectAnimation ||
      scene.narration !== queueExampleNarration(scene.queueExample) ||
      !("objectVersion" in props) ||
      props.animation !== "flow" ||
      props.groups.length ||
      props.transportPresentation ||
      props.nodes.length !== expected.nodes.length ||
      props.nodes.some(
        (node, i) =>
          node.id !== expected.nodes[i]!.id ||
          node.kind !== expected.nodes[i]!.kind ||
          node.label !== expected.nodes[i]!.label ||
          node.groupId !== undefined,
      ) ||
      props.edges.length !== expected.edges.length ||
      props.edges.some(
        (edge, i) =>
          edge.from !== expected.edges[i]!.from ||
          edge.to !== expected.edges[i]!.to,
      )
    )
      ctx.addIssue({
        code: "custom",
        path: ["queueExample"],
        message:
          issue ??
          "Queue example must preserve its authored phases and canonical graph.",
      });
  }
  if (scene.type === "stick-figure" && scene.props.action) {
    const { action, pose, animation } = scene.props;
    if (
      pose !== FIGURE_ACTION_POSES[action] ||
      (animation !== "idle" && animation !== "appear")
    )
      ctx.addIssue({
        code: "custom",
        path: ["props", "action"],
        message:
          "Reading and computer work require sitting; watering, waving, presenting and celebrating require standing; walking-cycle requires walking. Actions support idle or appear animation.",
      });
  }
  if (
    scene.type === "stick-figure" &&
    scene.props.presentation &&
    scene.props.action !== "presenting"
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["props", "presentation"],
      message: "A presentation board requires the presenting action.",
    });
  }
  if (scene.type === "diagram" && "objectVersion" in scene.props) {
    const result = ObjectDiagramPropsSchema.safeParse(scene.props);
    if (result.success && scene.objectAnimation) {
      const binding = ObjectAnimationBindingSchema.safeParse({
        diagram: result.data,
        plan: scene.objectAnimation.plan,
      });
      if (!binding.success)
        for (const issue of binding.error.issues)
          ctx.addIssue({
            code: "custom",
            path: ["objectAnimation", ...issue.path],
            message: issue.message,
          });
    }
    if (!result.success)
      for (const issue of result.error.issues)
        ctx.addIssue({
          code: "custom",
          path: ["props", ...issue.path],
          message: issue.message,
        });
  } else if (scene.type === "diagram") {
    if (scene.objectAnimation)
      ctx.addIssue({
        code: "custom",
        path: ["objectAnimation"],
        message: "Object animation requires a versioned semantic diagram.",
      });
    const { nodes, edges } = scene.props;
    if (hasDuplicateIds(nodes))
      ctx.addIssue({
        code: "custom",
        path: ["props", "nodes"],
        message: "Diagram node IDs must be unique.",
      });
    const ids = new Set(nodes.map((node) => node.id));
    const seen = new Set<string>();
    edges.forEach((edge, index) => {
      const key = edge.from + ":" + edge.to;
      if (
        !ids.has(edge.from) ||
        !ids.has(edge.to) ||
        edge.from === edge.to ||
        seen.has(key)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["props", "edges", index],
          message:
            "Diagram edges must be unique and connect distinct existing nodes.",
        });
      }
      seen.add(key);
    });
  }
  if (scene.type === "line-chart" || scene.type === "bar-chart") {
    const { labels, values, animation } = scene.props;
    if (labels && labels.length !== values.length)
      ctx.addIssue({
        code: "custom",
        path: ["props", "labels"],
        message: "Chart labels must match the number of values.",
      });
    if (animation !== (scene.type === "line-chart" ? "draw-line" : "grow-bars"))
      ctx.addIssue({
        code: "custom",
        path: ["props", "animation"],
        message: "Animation must match the chart type.",
      });
  }
});

export type Scene = z.infer<typeof SceneSchema>;
export type SceneType = Scene["type"];
