import { describe, expect, it } from "vitest";
import {
  OBJECT_ANIMATION_LIMITS,
  ObjectAnimationBindingSchema,
  ObjectAnimationPlanSchema,
  getObjectAnimationJsonSchema,
  validateObjectAnimationBinding,
} from "./object-animations.ts";
import { ObjectDiagramPropsSchema } from "./diagram-objects.ts";

const diagram = ObjectDiagramPropsSchema.parse({
  objectVersion: 1,
  title: "Request and response",
  layout: "horizontal",
  animation: "flow",
  nodes: [
    { id: "client", label: "Browser", kind: "browser" },
    { id: "api", label: "API", kind: "api" },
  ],
  groups: [],
  edges: [
    { from: "client", to: "api" },
    { from: "api", to: "client" },
  ],
});

const enter = {
  id: "enter-client",
  type: "enter",
  nodeId: "client",
  startFrame: 0,
  endFrame: 10,
};

const packet = {
  id: "request",
  type: "packet",
  from: "client",
  to: "api",
  startFrame: 20,
  endFrame: 40,
};

function plan(events: unknown[]) {
  return { animationVersion: 1, durationInFrames: 90, events };
}

describe("detached object animation contract", () => {
  it.each(["enter", "exit", "highlight", "pulse"])(
    "accepts the node preset %s",
    (type) => {
      const value = plan([{ ...enter, type }]);
      expect(ObjectAnimationPlanSchema.parse(value)).toEqual(value);
    },
  );

  it.each(["left", "right", "up", "down"])(
    "accepts bounded movement preset %s",
    (direction) => {
      const value = plan([{ ...enter, type: "move", direction }]);
      expect(ObjectAnimationPlanSchema.parse(value)).toEqual(value);
    },
  );

  it.each(["draw", "packet"])("accepts edge preset %s", (type) => {
    const value = plan([{ ...packet, type }]);
    expect(ObjectAnimationPlanSchema.parse(value)).toEqual(value);
  });

  it("preserves event identity and exact frame ranges", () => {
    const value = {
      diagram,
      plan: plan([
        enter,
        packet,
        {
          ...packet,
          id: "response",
          from: "api",
          to: "client",
          startFrame: 40,
          endFrame: 60,
        },
      ]),
    };
    const before = structuredClone(value);
    expect(validateObjectAnimationBinding(value, 90)).toEqual(before);
    expect(value).toEqual(before);
  });

  it("allows an explicit empty plan without implicit events", () => {
    expect(ObjectAnimationPlanSchema.parse(plan([])).events).toEqual([]);
  });

  it.each([
    { startFrame: -1 },
    { startFrame: 0.5 },
    { endFrame: 0 },
    { startFrame: 11 },
    { endFrame: 91 },
    { endFrame: Infinity },
    { type: "execute" },
    { css: "arbitrary" },
    { direction: "left" },
  ])("rejects malformed or out-of-bounds events %j", (patch) => {
    expect(
      ObjectAnimationPlanSchema.safeParse(plan([{ ...enter, ...patch }]))
        .success,
    ).toBe(false);
  });

  it.each([0, -1, 0.5, OBJECT_ANIMATION_LIMITS.maxFrames + 1])(
    "rejects invalid scene duration %s",
    (durationInFrames) => {
      expect(
        ObjectAnimationPlanSchema.safeParse({
          ...plan([]),
          durationInFrames,
        }).success,
      ).toBe(false);
    },
  );

  it("accepts a one-frame range ending at the scene boundary", () => {
    expect(
      ObjectAnimationPlanSchema.safeParse(
        plan([{ ...enter, startFrame: 89, endFrame: 90 }]),
      ).success,
    ).toBe(true);
  });

  it("rejects unknown versions and excessive event counts", () => {
    expect(
      ObjectAnimationPlanSchema.safeParse({
        ...plan([]),
        animationVersion: 2,
      }).success,
    ).toBe(false);
    const events = Array.from(
      { length: OBJECT_ANIMATION_LIMITS.maxEvents + 1 },
      (_, i) => ({ ...enter, id: "event-" + i }),
    );
    expect(ObjectAnimationPlanSchema.safeParse(plan(events)).success).toBe(
      false,
    );
  });

  it("rejects duplicate event IDs even on different targets", () => {
    const value = plan([enter, { ...enter, nodeId: "api" }]);
    expect(ObjectAnimationPlanSchema.safeParse(value).success).toBe(false);
  });

  it("allows adjacent half-open ranges and concurrent separate channels", () => {
    const value = plan([
      enter,
      { ...enter, id: "second", startFrame: 10, endFrame: 20 },
      { ...enter, id: "emphasis", type: "highlight" },
      { ...enter, id: "other", nodeId: "api" },
    ]);
    expect(ObjectAnimationPlanSchema.safeParse(value).success).toBe(true);
  });

  it.each(["enter", "exit"])(
    "rejects overlapping visibility events with %s",
    (type) => {
      const value = plan([
        enter,
        { ...enter, id: "overlap", type, startFrame: 5, endFrame: 15 },
      ]);
      expect(ObjectAnimationPlanSchema.safeParse(value).success).toBe(false);
    },
  );

  it("rejects overlapping emphasis and edge channels", () => {
    const emphasis = { ...enter, type: "highlight" };
    expect(
      ObjectAnimationPlanSchema.safeParse(
        plan([emphasis, { ...emphasis, id: "pulse", type: "pulse" }]),
      ).success,
    ).toBe(false);
    expect(
      ObjectAnimationPlanSchema.safeParse(
        plan([packet, { ...packet, id: "draw", type: "draw" }]),
      ).success,
    ).toBe(false);
  });

  it("rejects missing node and directed edge references", () => {
    for (const event of [
      { ...enter, nodeId: "missing" },
      { ...packet, to: "missing" },
      { ...packet, to: "client" },
    ]) {
      expect(
        ObjectAnimationBindingSchema.safeParse({
          diagram,
          plan: plan([event]),
        }).success,
      ).toBe(false);
    }
    const oneWay = { ...diagram, edges: diagram.edges.slice(0, 1) };
    expect(
      ObjectAnimationBindingSchema.safeParse({
        diagram: oneWay,
        plan: plan([{ ...packet, from: "api", to: "client" }]),
      }).success,
    ).toBe(false);
  });

  it("rejects a mismatch with the resolved scene duration", () => {
    expect(() =>
      validateObjectAnimationBinding({ diagram, plan: plan([enter]) }, 89),
    ).toThrow("Animation plan does not match resolved scene duration.");
  });

  it("exposes only the structural schema for provider use", () => {
    const schema = JSON.stringify(getObjectAnimationJsonSchema());
    expect(schema).toContain('"animationVersion"');
    expect(schema).toContain('"packet"');
    expect(schema).toContain('"additionalProperties":false');
  });
});

describe("directed route disconnection", () => {
  const disconnect = {
    ...packet,
    id: "disconnect",
    type: "disconnect",
    startFrame: 40,
    endFrame: 50,
  };
  const reverse = {
    ...packet,
    id: "reverse",
    from: "api",
    to: "client",
    startFrame: 50,
    endFrame: 60,
  };
  it("allows completed forward traffic, disconnection and independent reverse traffic", () => {
    const binding = { diagram, plan: plan([packet, disconnect, reverse]) };
    expect(validateObjectAnimationBinding(binding, 90)).toEqual(binding);
  });
  it.each([
    { ...packet, startFrame: 35, endFrame: 45 },
    { ...packet, startFrame: 50, endFrame: 60 },
    { ...packet, id: "redraw", type: "draw", startFrame: 50, endFrame: 60 },
    { ...disconnect, id: "repeat", startFrame: 50, endFrame: 60 },
  ])(
    "rejects traffic or reactivation during or after disconnection: %j",
    (event) => {
      expect(
        ObjectAnimationBindingSchema.safeParse({
          diagram,
          plan: plan([disconnect, event]),
        }).success,
      ).toBe(false);
    },
  );
  it("requires a real directed edge and visible endpoints", () => {
    const missing = { ...disconnect, to: "missing" };
    expect(
      ObjectAnimationBindingSchema.safeParse({ diagram, plan: plan([missing]) })
        .success,
    ).toBe(false);
    const exit = { ...enter, type: "exit", startFrame: 30, endFrame: 40 };
    expect(
      ObjectAnimationBindingSchema.safeParse({
        diagram,
        plan: plan([exit, disconnect]),
      }).success,
    ).toBe(false);
  });
});
