import {
  LIMITS,
  OBJECT_ANIMATION_LIMITS,
  ObjectDiagramPropsSchema,
  type ObjectAnimationEvent,
  type ObjectDiagramProps,
  type Scene,
  type VideoFormat,
} from "@framepilot/schemas";

export type DiagramScene = Extract<Scene, { type: "diagram" }>;
export type SceneAnimation = NonNullable<DiagramScene["objectAnimation"]>;
export type AnimationKind = ObjectAnimationEvent["type"];

export const animationKinds = [
  "enter",
  "exit",
  "highlight",
  "pulse",
  "move",
  "draw",
  "disconnect",
  "packet",
  "probe",
  "reject",
  "state",
] as const satisfies readonly AnimationKind[];

// This is a nominal single-scene estimate, not the resolved audio duration
// or the cumulative timeline allocator's final frame count.
export function estimatedAnimationFrames(seconds: number, fps: number) {
  if (
    !Number.isFinite(seconds) ||
    seconds < 0.1 ||
    seconds > LIMITS.maxSceneSeconds
  )
    return undefined;
  return Math.round(seconds * fps);
}

export function startAnimation(
  scene: DiagramScene,
  fps: VideoFormat["fps"],
): SceneAnimation | undefined {
  const durationInFrames = estimatedAnimationFrames(
    scene.estimatedDurationSec,
    fps,
  );
  if (
    scene.objectAnimation ||
    !durationInFrames ||
    !ObjectDiagramPropsSchema.safeParse(scene.props).success
  )
    return undefined;
  return {
    fps,
    plan: { animationVersion: 1, durationInFrames, events: [] },
  };
}

export function removeAnimation(scene: DiagramScene): DiagramScene {
  const next = { ...scene };
  delete next.objectAnimation;
  return next;
}

export function addAnimationEvent(
  diagram: ObjectDiagramProps,
  animation: SceneAnimation,
  type: AnimationKind,
  id: string,
): SceneAnimation {
  const { plan } = animation;
  if (
    !Number.isSafeInteger(plan.durationInFrames) ||
    plan.durationInFrames < 1 ||
    plan.durationInFrames > LIMITS.maxSceneSeconds * animation.fps ||
    plan.events.length >= OBJECT_ANIMATION_LIMITS.maxEvents ||
    plan.events.some((event) => event.id === id)
  )
    return animation;

  const common = {
    id,
    startFrame: 0,
    endFrame: Math.min(animation.fps, plan.durationInFrames),
  };
  let event: ObjectAnimationEvent;
  if (
    type === "draw" ||
    type === "packet" ||
    type === "probe" ||
    type === "disconnect"
  ) {
    const edge = diagram.edges[0];
    if (!edge) return animation;
    event = { ...common, ...edge, type };
  } else {
    const nodeId = diagram.nodes[0]?.id;
    if (!nodeId) return animation;
    event =
      type === "move"
        ? { ...common, type, nodeId, direction: "right" }
        : type === "state"
          ? { ...common, type, nodeId, status: "neutral" }
          : { ...common, type, nodeId };
  }
  // Draft edits may temporarily conflict. The shared scene/board validators
  // block saving until the creator resolves all invalid ranges and targets.
  return {
    ...animation,
    plan: { ...plan, events: [...plan.events, event] },
  };
}

export function replaceAnimationEvent(
  animation: SceneAnimation,
  replacement: ObjectAnimationEvent,
): SceneAnimation {
  if (!animation.plan.events.some((event) => event.id === replacement.id))
    return animation;
  return {
    ...animation,
    plan: {
      ...animation.plan,
      events: animation.plan.events.map((event) =>
        event.id === replacement.id ? replacement : event,
      ),
    },
  };
}

export function removeAnimationEvent(
  animation: SceneAnimation,
  id: string,
): SceneAnimation {
  return {
    ...animation,
    plan: {
      ...animation.plan,
      events: animation.plan.events.filter((event) => event.id !== id),
    },
  };
}
