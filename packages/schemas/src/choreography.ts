import { z } from "zod";
import { resolveCaptionAnchors } from "./authored-motion.ts";
import { captionBoundaryFrame } from "./caption-boundary-frame.ts";
import { CaptionSchema } from "./media.ts";
import {
  IdSchema,
  FrameDurationSchema,
  LIMITS,
  MillisecondsSchema,
} from "./primitives.ts";
import { SceneSchema, type Scene } from "./scenes.ts";
import { ObjectDiagramPropsSchema } from "./diagram-objects.ts";
import {
  ObjectStatusSchema,
  SceneObjectAnimationSchema,
} from "./object-animations.ts";

export const MAX_CHOREOGRAPHY_CUES = 12;
const anchors = { startCaptionId: IdSchema, endCaptionId: IdSchema };
export const ChoreographyCuesSchema = z.strictObject({
  cues: z
    .array(
      z.union([
        z.strictObject({
          ...anchors,
          type: z.enum(["enter", "exit", "highlight", "pulse", "reject"]),
          nodeId: IdSchema,
        }),
        z.strictObject({
          ...anchors,
          type: z.literal("state"),
          nodeId: IdSchema,
          status: ObjectStatusSchema,
        }),
        z.strictObject({
          ...anchors,
          type: z.literal("move"),
          nodeId: IdSchema,
          direction: z.enum(["left", "right", "up", "down"]),
        }),
        z.strictObject({
          ...anchors,
          type: z.enum(["draw", "packet", "probe", "disconnect"]),
          edge: z
            .string()
            .regex(
              /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}:[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/,
            ),
        }),
      ]),
    )
    .min(1)
    .max(MAX_CHOREOGRAPHY_CUES),
});

export const ChoreographySourceSchema = z.strictObject({
  revisionId: IdSchema,
  scene: SceneSchema,
  audioAssetId: IdSchema,
  audioSha256: z.string().regex(/^[a-f0-9]{64}$/),
  audioDurationMs: MillisecondsSchema.min(1),
  captions: z.array(CaptionSchema).min(1).max(LIMITS.maxCaptionsPerScene),
  fps: z.union([z.literal(24), z.literal(30), z.literal(60)]),
  durationInFrames: FrameDurationSchema,
});

export const ChoreographyBindingSchema = z.strictObject({
  source: ChoreographySourceSchema,
  timingPrecision: z.literal("caption-segment"),
  continuity: z
    .enum([
      "adjacent-architecture-v1",
      "adjacent-architecture-topology-v2",
      "adjacent-architecture-entrance-v3",
      "adjacent-architecture-lifecycle-v4",
      "adjacent-architecture-disconnect-v5",
      "adjacent-architecture-causal-v6",
    ])
    .optional(),
  cues: ChoreographyCuesSchema.shape.cues,
  objectAnimation: SceneObjectAnimationSchema,
  origin: z.enum(["ai", "creator"]),
  model: z.string().min(1).max(200).optional(),
  promptVersion: z.string().min(1).max(100).optional(),
});

export type ChoreographyBinding = z.infer<typeof ChoreographyBindingSchema>;
export type ChoreographySource = z.infer<typeof ChoreographySourceSchema>;

export function choreographyCueContext(
  scene: Scene,
  captions: ChoreographySource["captions"],
  allowDisconnect = false,
) {
  if (
    scene.type !== "diagram" ||
    !("objectVersion" in scene.props) ||
    scene.objectAnimation ||
    !scene.narration.trim() ||
    !captions.length ||
    captions.some((caption) => !caption.text.trim())
  )
    throw new Error(
      "Unanimated semantic diagram with measured captions required.",
    );
  const diagram = ObjectDiagramPropsSchema.parse(scene.props);
  const edges = new Map(
    diagram.edges.map((edge) => [edge.from + ":" + edge.to, edge]),
  );
  const captionId = z.enum(captions.map((caption) => caption.id));
  const common = {
    startCaptionId: captionId,
    endCaptionId: captionId,
  };
  const nodeId = z.enum(diagram.nodes.map((node) => node.id));
  const nodeAction = z.strictObject({
    ...common,
    type: z.enum(["enter", "exit", "highlight", "pulse", "reject"]),
    nodeId,
  });
  const stateAction = z.strictObject({
    ...common,
    type: z.literal("state"),
    nodeId,
    status: ObjectStatusSchema,
  });
  const moveAction = z.strictObject({
    ...common,
    type: z.literal("move"),
    nodeId,
    direction: z.enum(["left", "right", "up", "down"]),
  });
  const edgeAction = z.strictObject({
    ...common,
    type: z.enum(
      allowDisconnect
        ? (["draw", "packet", "probe", "disconnect"] as const)
        : (["draw", "packet", "probe"] as const),
    ),
    edge: z.enum([...edges.keys()]),
  });
  const conceptual = scene.visualIntent === "conceptual-v1";
  const highlight = z.strictObject({
    ...common,
    type: z.literal("highlight"),
    nodeId,
  });
  const wire = z.strictObject({
    cues: z
      .array(
        conceptual
          ? highlight
          : edges.size
            ? z.union([nodeAction, stateAction, moveAction, edgeAction])
            : z.union([nodeAction, stateAction, moveAction]),
      )
      .min(1)
      .max(MAX_CHOREOGRAPHY_CUES),
  });
  return { diagram, captions, edges, wire };
}

// This is the single deterministic compiler for AI, persistence and edits.
export function compileChoreographyCues(
  source: ChoreographySource,
  input: unknown,
  allowDisconnect = false,
) {
  const { scene, captions, fps, durationInFrames } =
    ChoreographySourceSchema.parse(source);
  const ctx = choreographyCueContext(scene, captions, allowDisconnect);
  const candidate = ctx.wire.safeParse(input);
  if (!candidate.success)
    throw new Error("Invalid narration choreography cues.");
  const cues = candidate.data.cues;
  const events = [];
  const indices = new Map(
    ctx.captions.map((caption, index) => [caption.id, index]),
  );
  let previousEnd = -1;
  let cursor = 0;
  while (cursor < cues.length) {
    const first = cues[cursor]!;
    const start = indices.get(first.startCaptionId)!;
    const end = indices.get(first.endCaptionId)!;
    if (start > end || start <= previousEnd)
      throw new Error(
        "Cue windows must be chronological and disjoint or identical.",
      );
    let next = cursor + 1;
    while (
      next < cues.length &&
      cues[next]!.startCaptionId === first.startCaptionId &&
      cues[next]!.endCaptionId === first.endCaptionId
    )
      next++;
    // Use the same half-open timestamp-to-frame convention as captions.
    const startFrame = captionBoundaryFrame(ctx.captions[start]!.startMs, fps);
    const endFrame = captionBoundaryFrame(ctx.captions[end]!.endMs, fps);
    const frames = endFrame - startFrame;
    const count = next - cursor;
    if (frames < count || endFrame > durationInFrames)
      throw new Error(
        "Caption window has insufficient frames for its actions.",
      );
    for (let i = cursor; i < next; i++) {
      const action = cues[i]!;
      const timing = {
        id: "narration-" + (i + 1),
        startFrame: startFrame + Math.floor(((i - cursor) * frames) / count),
        endFrame: startFrame + Math.floor(((i - cursor + 1) * frames) / count),
      };
      if ("edge" in action) {
        const edge = ctx.edges.get(action.edge)!;
        events.push({
          ...timing,
          type: action.type,
          from: edge.from,
          to: edge.to,
        });
      } else if (action.type === "state") {
        events.push({
          ...timing,
          type: action.type,
          nodeId: action.nodeId,
          status: action.status,
        });
      } else if (action.type === "move") {
        events.push({
          ...timing,
          type: action.type,
          nodeId: action.nodeId,
          direction: action.direction,
        });
      } else {
        events.push({ ...timing, type: action.type, nodeId: action.nodeId });
      }
    }
    previousEnd = end;
    cursor = next;
  }
  const animation = SceneObjectAnimationSchema.safeParse({
    fps,
    plan: {
      animationVersion: 1,
      durationInFrames,
      events,
    },
  });
  // A render-only projection carries frame motion, not the pre-measurement
  // authored directive. The approved scene and binding source stay intact.
  const projected = {...scene};
  if (projected.type === "diagram") delete projected.authoredMotion;
  if (
    !animation.success ||
    !SceneSchema.safeParse({
      ...projected,
      objectAnimation: animation.data,
    }).success
  )
    throw new Error(
      "Choreography violates diagram references or animation prerequisites.",
    );
  return { cues, objectAnimation: animation.data };
}

export function matchesChoreography(
  binding: ChoreographyBinding,
  source: ChoreographySource,
) {
  try {
    if (
      JSON.stringify(binding.source) !==
        JSON.stringify(ChoreographySourceSchema.parse(source)) ||
      (source.scene.type === "diagram" &&
        source.scene.visualIntent === "conceptual-v1" &&
        binding.continuity !== undefined) ||
      (binding.origin === "ai" && (!binding.model || !binding.promptVersion)) ||
      (binding.origin === "creator" &&
        (binding.model !== undefined || binding.promptVersion !== undefined))
    )
      return false;
    if (source.scene.type === "diagram" && source.scene.authoredMotion) {
      if (binding.origin !== "creator" || binding.continuity !== undefined)
        return false;
      const expected = ChoreographyCuesSchema.parse({
        cues: resolveCaptionAnchors(source.captions, source.scene.authoredMotion.anchors),
      });
      if (JSON.stringify(expected.cues) !== JSON.stringify(binding.cues))
        return false;
    }
    const compiled = compileChoreographyCues(
      source,
      { cues: binding.cues },
      binding.continuity === "adjacent-architecture-disconnect-v5" ||
        binding.continuity === "adjacent-architecture-causal-v6",
    );
    return (
      JSON.stringify(compiled.objectAnimation) ===
      JSON.stringify(binding.objectAnimation)
    );
  } catch {
    return false;
  }
}
