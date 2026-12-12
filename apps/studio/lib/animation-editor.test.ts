import { describe, expect, it } from "vitest";
import {
  ObjectDiagramPropsSchema,
  SceneSchema,
  type Storyboard,
} from "@framepilot/schemas";
import {
  addAnimationEvent,
  animationKinds,
  estimatedAnimationFrames,
  removeAnimation,
  removeAnimationEvent,
  replaceAnimationEvent,
  startAnimation,
  type DiagramScene,
} from "./animation-editor.ts";
import {
  approvalIssues,
  duplicateScene,
  validateStoryboard,
} from "./storyboard-editor.ts";

const diagram = ObjectDiagramPropsSchema.parse({
  objectVersion: 1,
  title: "Request",
  layout: "horizontal",
  animation: "reveal",
  nodes: [
    { id: "client", label: "Client", kind: "browser" },
    { id: "api", label: "API", kind: "api" },
  ],
  groups: [],
  edges: [{ from: "client", to: "api" }],
});
const scene: DiagramScene = {
  id: "scene",
  type: "diagram",
  narration: "Send a request.",
  estimatedDurationSec: 3,
  props: diagram,
};
const initial = startAnimation(scene, 30)!;
const board: Storyboard = {
  schemaVersion: 1,
  title: "Test",
  format: { width: 1920, height: 1080, fps: 30 },
  themeId: "minimal-ink",
  scenes: [scene],
};

describe("draft animation editing", () => {
  it.each([24, 30, 60] as const)(
    "initializes an explicit plan at %i fps",
    (fps) => {
      const plan = startAnimation(scene, fps)!;
      expect(plan).toEqual({
        fps,
        plan: { animationVersion: 1, durationInFrames: 3 * fps, events: [] },
      });
      expect(
        SceneSchema.safeParse({ ...scene, objectAnimation: plan }).success,
      ).toBe(true);
      expect(scene.objectAnimation).toBeUndefined();
    },
  );

  it("uses a nominal estimate and rejects invalid durations", () => {
    expect(estimatedAnimationFrames(0.15, 30)).toBe(5);
    for (const seconds of [NaN, Infinity, 0, 121])
      expect(estimatedAnimationFrames(seconds, 30)).toBeUndefined();
  });

  it.each(animationKinds.filter((kind) => kind !== "probe"))(
    "adds a valid %s event with stable identity",
    (kind) => {
      const next = addAnimationEvent(diagram, initial, kind, "event");
      expect(next.plan.events[0]).toMatchObject({
        id: "event",
        type: kind,
        startFrame: 0,
        endFrame: 30,
      });
      expect(
        SceneSchema.safeParse({ ...scene, objectAnimation: next }).success,
      ).toBe(true);
      expect(initial.plan.events).toEqual([]);
    },
  );

  it("retains a probe draft but blocks saving until its sender is in trial", () => {
    const next = addAnimationEvent(diagram, initial, "probe", "event");
    expect(next.plan.events).toEqual([
      { id: "event", type: "probe", from: "client", to: "api", startFrame: 0, endFrame: 30 },
    ]);
    const draft = { ...scene, objectAnimation: next };
    const checked = SceneSchema.safeParse(draft);
    expect(checked.success).toBe(false);
    if (checked.success) throw Error("Expected missing trial state");
    expect(checked.error.issues.map((issue) => issue.message)).toContain(
      "A recovery probe requires an explicit trial state.",
    );
    expect(approvalIssues({ ...board, scenes: [draft] }).length).toBeGreaterThan(0);
    expect(initial.plan.events).toEqual([]);
  });

  it("accepts a probe after the creator explicitly sets its sender to trial", () => {
    const state = addAnimationEvent(diagram, initial, "state", "trial-state");
    const event = state.plan.events[0]!;
    if (event.type !== "state") throw Error("Expected state event");
    const trial = replaceAnimationEvent(state, { ...event, status: "trial" });
    const next = addAnimationEvent(diagram, trial, "probe", "event");
    expect(next.plan.events[1]).toMatchObject({
      id: "event",
      type: "probe",
      from: "client",
      to: "api",
      startFrame: 0,
      endFrame: 30,
    });
    expect(SceneSchema.safeParse({ ...scene, objectAnimation: next }).success).toBe(true);
    expect(state.plan.events[0]).toMatchObject({ status: "neutral" });
    expect(trial.plan.events).toHaveLength(1);
  });

  it("does not invent a connection or reuse an event ID", () => {
    expect(
      addAnimationEvent({ ...diagram, edges: [] }, initial, "packet", "one"),
    ).toBe(initial);
    const next = addAnimationEvent(diagram, initial, "draw", "one");
    expect(addAnimationEvent(diagram, next, "packet", "one")).toBe(next);
  });

  it("enforces the event count limit and valid authored duration", () => {
    let next = initial;
    for (let i = 0; i < 96; i++)
      next = addAnimationEvent(diagram, next, "pulse", "event-" + i);
    expect(next.plan.events).toHaveLength(96);
    expect(addAnimationEvent(diagram, next, "pulse", "extra")).toBe(next);
    const invalid = {
      ...initial,
      plan: { ...initial.plan, durationInFrames: 0 },
    };
    expect(addAnimationEvent(diagram, invalid, "pulse", "one")).toBe(invalid);
  });

  it("retains invalid draft edits and blocks save and approval", () => {
    const next = addAnimationEvent(diagram, initial, "packet", "one");
    const event = next.plan.events[0]!;
    const changed = replaceAnimationEvent(next, { ...event, endFrame: 91 });
    const invalid = {
      ...board,
      scenes: [{ ...scene, objectAnimation: changed }],
    };
    expect(validateStoryboard(invalid).length).toBeGreaterThan(0);
    expect(approvalIssues(invalid).length).toBeGreaterThan(0);
    expect(next.plan.events[0]!.endFrame).toBe(30);
  });

  it("preserves orphaned events for explicit repair after a graph edit", () => {
    const next = addAnimationEvent(diagram, initial, "packet", "one");
    const orphaned = {
      ...scene,
      props: { ...diagram, edges: [] },
      objectAnimation: next,
    };
    expect(SceneSchema.safeParse(orphaned).success).toBe(false);
    expect(orphaned.objectAnimation.plan.events).toHaveLength(1);
    const repaired = {
      ...orphaned,
      objectAnimation: removeAnimationEvent(next, "one"),
    };
    expect(SceneSchema.safeParse(repaired).success).toBe(true);
    expect(next.plan.events).toHaveLength(1);
  });

  it("removes a plan without modifying the original scene", () => {
    const animated = { ...scene, objectAnimation: initial };
    expect(startAnimation(animated, 30)).toBeUndefined();
    expect(removeAnimation(animated)).toEqual(scene);
    expect(animated.objectAnimation).toBe(initial);
  });

  it("duplicates scene-local plans without sharing mutable event objects", () => {
    const next = addAnimationEvent(diagram, initial, "highlight", "one");
    const source = { ...scene, objectAnimation: next };
    const duplicated = duplicateScene(
      { ...board, scenes: [source] },
      scene.id,
      "copy",
    );
    expect(validateStoryboard(duplicated)).toEqual([]);
    const copy = duplicated.scenes[1]!;
    if (copy.type !== "diagram") throw Error("Expected diagram");
    expect(copy.objectAnimation).toEqual(source.objectAnimation);
    expect(copy.objectAnimation).not.toBe(source.objectAnimation);
    expect(copy.objectAnimation?.plan.events[0]).not.toBe(
      source.objectAnimation.plan.events[0],
    );
  });
});
