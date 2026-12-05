import { z } from "zod";
import { IdSchema, LIMITS } from "./primitives.ts";
import { ObjectDiagramPropsSchema } from "./diagram-objects.ts";

export const OBJECT_ANIMATION_LIMITS = {
  maxEvents: 96,
  maxFrames: LIMITS.maxSceneSeconds * 60,
} as const;

const frame = z.number().int().min(0).max(OBJECT_ANIMATION_LIMITS.maxFrames);
const common = {
  id: IdSchema,
  startFrame: frame,
  endFrame: frame,
};
const node = { ...common, nodeId: IdSchema };
const edge = { ...common, from: IdSchema, to: IdSchema };

// All ranges are scene-local and half-open: [startFrame, endFrame).
// Presets are renderer-owned; no arbitrary transforms, CSS or executable code.
export const ObjectAnimationEventSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...node, type: z.literal("enter") }),
  z.strictObject({ ...node, type: z.literal("exit") }),
  z.strictObject({ ...node, type: z.literal("highlight") }),
  z.strictObject({ ...node, type: z.literal("pulse") }),
  z.strictObject({
    ...node,
    type: z.literal("move"),
    direction: z.enum(["left", "right", "up", "down"]),
  }),
  z.strictObject({ ...edge, type: z.literal("draw") }),
  z.strictObject({ ...edge, type: z.literal("packet") }),
]);

export type ObjectAnimationEvent = z.infer<typeof ObjectAnimationEventSchema>;

function channel(event: ObjectAnimationEvent): string {
  if ("from" in event) return "edge:" + event.from + ":" + event.to;
  const property =
    event.type === "enter" || event.type === "exit"
      ? "visibility"
      : event.type === "move"
        ? "movement"
        : "emphasis";
  return "node:" + event.nodeId + ":" + property;
}

export const ObjectAnimationPlanWireSchema = z.strictObject({
  animationVersion: z.literal(1),
  durationInFrames: frame.min(1),
  events: z
    .array(ObjectAnimationEventSchema)
    .max(OBJECT_ANIMATION_LIMITS.maxEvents),
});

export const ObjectAnimationPlanSchema =
  ObjectAnimationPlanWireSchema.superRefine((plan, ctx) => {
    const ids = new Set<string>();
    const channels = new Map<string, ObjectAnimationEvent[]>();
    plan.events.forEach((event, index) => {
      const issue = (field: string, message: string) =>
        ctx.addIssue({
          code: "custom",
          path: ["events", index, field],
          message,
        });
      if (ids.has(event.id)) issue("id", "Duplicate animation event ID.");
      ids.add(event.id);
      if (event.startFrame >= event.endFrame)
        issue("endFrame", "Animation range must have positive duration.");
      if (event.endFrame > plan.durationInFrames)
        issue("endFrame", "Animation exceeds the scene duration.");
      const key = channel(event);
      const previous = channels.get(key) ?? [];
      if (
        previous.some(
          (other) =>
            event.startFrame < other.endFrame &&
            other.startFrame < event.endFrame,
        )
      )
        issue("startFrame", "Animation overlaps the same property channel.");
      previous.push(event);
      channels.set(key, previous);
    });
  });

export type ObjectAnimationPlan = z.infer<typeof ObjectAnimationPlanSchema>;

// The detached binding validates both the plan and the actual diagram graph.
// A packet always follows a declared directed edge; return traffic requires
// its own reverse edge, rather than inventing a connection at render time.
export const ObjectAnimationBindingSchema = z
  .strictObject({
    diagram: ObjectDiagramPropsSchema,
    plan: ObjectAnimationPlanSchema,
  })
  .superRefine(({ diagram, plan }, ctx) => {
    const nodes = new Set(diagram.nodes.map((item) => item.id));
    const edges = new Set(
      diagram.edges.map((item) => item.from + ":" + item.to),
    );
    plan.events.forEach((event, index) => {
      const edge = "from" in event;
      const valid = edge
        ? edges.has(event.from + ":" + event.to)
        : nodes.has(event.nodeId);
      if (!valid)
        ctx.addIssue({
          code: "custom",
          path: ["plan", "events", index, edge ? "from" : "nodeId"],
          message: "Animation target must exist in the diagram.",
        });
    });
  });

// Never silently stretch, clamp or retime an approved plan when scene audio
// changes. FP-058 will compile explicit timing from narration separately.
export function validateObjectAnimationBinding(
  input: unknown,
  durationInFrames: number,
) {
  const binding = ObjectAnimationBindingSchema.parse(input);
  if (binding.plan.durationInFrames !== durationInFrames)
    throw new Error("Animation plan does not match resolved scene duration.");
  return binding;
}

export function getObjectAnimationJsonSchema() {
  return z.toJSONSchema(ObjectAnimationPlanWireSchema, {
    target: "draft-2020-12",
  });
}
