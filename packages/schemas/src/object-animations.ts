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

export const ObjectStatusSchema = z.enum([
  "neutral",
  "ready",
  "blocked",
  "trial",
  "succeeded",
  "failed",
]);
export type ObjectStatus = z.infer<typeof ObjectStatusSchema>;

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
  z.strictObject({ ...edge, type: z.literal("disconnect") }),
  z.strictObject({ ...edge, type: z.literal("packet") }),
  z.strictObject({ ...edge, type: z.literal("probe") }),
  z.strictObject({ ...node, type: z.literal("reject") }),
  z.strictObject({
    ...node,
    type: z.literal("state"),
    status: ObjectStatusSchema,
  }),
]);

export type ObjectAnimationEvent = z.infer<typeof ObjectAnimationEventSchema>;

function channel(event: ObjectAnimationEvent): string {
  if ("from" in event) return "edge:" + event.from + ":" + event.to;
  const property =
    event.type === "enter" || event.type === "exit"
      ? "visibility"
      : event.type === "move"
        ? "movement"
        : event.type === "state" || event.type === "reject"
          ? event.type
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

// The persisted plan records its authored frame rate as well as frame count.
export const SceneObjectAnimationSchema = z
  .strictObject({
    fps: z.union([z.literal(24), z.literal(30), z.literal(60)]),
    plan: ObjectAnimationPlanSchema,
  })
  .superRefine(({ fps, plan }, ctx) => {
    if (plan.durationInFrames > LIMITS.maxSceneSeconds * fps)
      ctx.addIssue({
        code: "custom",
        path: ["plan", "durationInFrames"],
        message: "Animation exceeds the format-specific duration limit.",
      });
  });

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

    // Validate temporal prerequisites before persistence, not just rendering.
    const ordered = [...plan.events].sort(
      (a, b) => a.startFrame - b.startFrame,
    );
    if (diagram.transportPresentation) {
      const messages = diagram.transportPresentation.messages;
      if (
        ordered.length !== messages.length ||
        ordered.some(
          (event, index) =>
            event.type !== "packet" ||
            event.from !== messages[index]?.from ||
            event.to !== messages[index]?.to ||
            (index > 0 && event.startFrame < ordered[index - 1]!.endFrame),
        )
      )
        ctx.addIssue({
          code: "custom",
          path: ["plan", "events"],
          message:
            "Transport presentation requires the exact sequential packet message plan.",
        });
    }
    const visibility = new Map(
      diagram.nodes.map((node) => [
        node.id,
        ordered.filter(
          (event) =>
            "nodeId" in event &&
            event.nodeId === node.id &&
            (event.type === "enter" || event.type === "exit"),
        ),
      ]),
    );
    const issue = (event: ObjectAnimationEvent, message: string) =>
      ctx.addIssue({
        code: "custom",
        path: ["plan", "events", plan.events.indexOf(event)],
        message,
      });
    for (const list of visibility.values()) {
      list.forEach((event, index) => {
        if (event.type === list[index - 1]?.type)
          issue(event, "Entrance and exit events must alternate.");
      });
    }
    // State is persistent from its start frame, not a transient highlight.
    // A blocked sender cannot forward traffic, and a local rejection
    // cannot simultaneously be presented as a delivered outgoing packet.
    const states = (id: string, at: number) =>
      ordered
        .filter(
          (event) =>
            event.type === "state" &&
            event.nodeId === id &&
            event.startFrame <= at,
        )
        .at(-1);
    for (const event of ordered) {
      if (event.type !== "packet" && event.type !== "probe") continue;
      const initial = states(event.from, event.startFrame);
      if (initial?.type === "state" && initial.status === "blocked")
        issue(event, "Blocked objects cannot forward traffic.");
      if (
        event.type === "probe" &&
        !(initial?.type === "state" && initial.status === "trial")
      )
        issue(event, "A recovery probe requires an explicit trial state.");
      if (
        ordered.some(
          (other) =>
            (other.type === "state" &&
              other.status === "blocked" &&
              other.nodeId === event.from &&
              other.startFrame > event.startFrame &&
              other.startFrame < event.endFrame) ||
            (other.type === "reject" &&
              other.nodeId === event.from &&
              other.startFrame < event.endFrame &&
              event.startFrame < other.endFrame),
        )
      )
        issue(
          event,
          "Forwarded traffic conflicts with a blocked or rejected request.",
        );
    }
    for (const edge of diagram.edges) {
      const list = ordered.filter(
        (event) =>
          "from" in event && event.from === edge.from && event.to === edge.to,
      );
      const draws = list.filter((event) => event.type === "draw");
      for (const event of draws.slice(1))
        issue(event, "An edge may be drawn only once.");
      const disconnects = list.filter((event) => event.type === "disconnect");
      for (const event of disconnects.slice(1))
        issue(event, "An edge may be disconnected only once.");
      for (const event of list) {
        if (
          disconnects[0] &&
          event.type !== "disconnect" &&
          event.endFrame > disconnects[0].startFrame
        )
          issue(
            event,
            "Route actions must finish before disconnection begins.",
          );
        if (
          event.type === "disconnect" &&
          draws[0] &&
          event.startFrame < draws[0].endFrame
        )
          issue(event, "Disconnection requires a fully drawn edge.");
        for (const id of [edge.from, edge.to]) {
          const transitions = visibility.get(id) ?? [];
          const previous = transitions
            .filter((item) => item.endFrame <= event.startFrame)
            .at(-1);
          const visible = previous
            ? previous.type === "enter"
            : transitions[0]?.type !== "enter";
          if (
            !visible ||
            transitions.some(
              (item) =>
                item.startFrame < event.endFrame &&
                event.startFrame < item.endFrame,
            )
          )
            issue(event, "Animated edges require visible endpoint objects.");
        }
        if (
          (event.type === "packet" || event.type === "probe") &&
          draws[0] &&
          event.startFrame < draws[0].endFrame
        )
          issue(event, "A packet requires a fully drawn edge.");
      }
    }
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
