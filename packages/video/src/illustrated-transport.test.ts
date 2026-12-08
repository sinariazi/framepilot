import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ObjectAnimationBindingSchema,
  ObjectDiagramPropsSchema,
  ObjectAnimationPlanSchema,
  ThemeSchema,
} from "@framepilot/schemas";
import {
  IllustratedTransportVisual,
  transportFrame,
} from "./IllustratedTransportVisual.tsx";
import themeInput from "../../../examples/theme.json";

const diagram = ObjectDiagramPropsSchema.parse({
  objectVersion: 1,
  title: "Three-way handshake",
  layout: "horizontal",
  animation: "reveal",
  nodes: [
    { id: "client", label: "Client", kind: "browser" },
    { id: "server", label: "Server", kind: "server" },
  ],
  groups: [],
  edges: [
    { from: "client", to: "server" },
    { from: "server", to: "client" },
  ],
  transportPresentation: {
    version: 1,
    messages: [
      { from: "client", to: "server", label: "SYN" },
      { from: "server", to: "client", label: "SYN-ACK" },
      { from: "client", to: "server", label: "ACK" },
    ],
  },
});
const plan = ObjectAnimationPlanSchema.parse({
  animationVersion: 1,
  durationInFrames: 90,
  events: diagram.transportPresentation!.messages.map(({ from, to }, i) => ({
    id: "message-" + i,
    type: "packet",
    from,
    to,
    startFrame: i * 30,
    endFrame: (i + 1) * 30,
  })),
});
const theme = ThemeSchema.parse(themeInput);
describe("explicit illustrated transport", () => {
  it("requires a declared directed message and supported actors", () => {
    expect(
      ObjectDiagramPropsSchema.safeParse({
        ...diagram,
        transportPresentation: {
          version: 1,
          messages: [{ from: "client", to: "missing", label: "bad" }],
        },
      }).success,
    ).toBe(false);
    expect(
      ObjectDiagramPropsSchema.safeParse({
        ...diagram,
        nodes: diagram.nodes.slice(0, 1),
      }).success,
    ).toBe(false);
    expect(
      ObjectAnimationBindingSchema.safeParse({ diagram, plan }).success,
    ).toBe(true);
    expect(
      ObjectAnimationBindingSchema.safeParse({
        diagram,
        plan: { ...plan, events: plan.events.slice(0, 2) },
      }).success,
    ).toBe(false);
    expect(
      ObjectAnimationBindingSchema.safeParse({
        diagram,
        plan: {
          ...plan,
          events: plan.events.map((e, i) =>
            i === 1 ? { ...e, startFrame: 20 } : e,
          ),
        },
      }).success,
    ).toBe(false);
  });
  it("retains completed messages and deterministic caption-frame boundaries", () => {
    expect(transportFrame(plan, 0, 90)).toEqual({
      completed: 0,
      index: 0,
      progress: 0,
    });
    expect(transportFrame(plan, 30, 90)).toEqual({
      completed: 1,
      index: 1,
      progress: 0,
    });
    expect(transportFrame(plan, 89, 90)).toEqual({
      completed: 2,
      index: 2,
      progress: 1,
    });
    expect(() => transportFrame(plan, 90, 90)).toThrow();
  });
  for (const portrait of [false, true]) {
    const format = portrait
      ? ({ width: 1080, height: 1920, fps: 30 } as const)
      : ({ width: 1920, height: 1080, fps: 30 } as const);
    const render = (frame: number, animated = true) =>
      renderToStaticMarkup(
        createElement(IllustratedTransportVisual, {
          diagram,
          theme,
          format,
          durationInFrames: 90,
          frame,
          animationPlan: animated ? plan : undefined,
        }),
      );
    it(
      "renders readable labeled directional transfers in " +
        (portrait ? "portrait" : "landscape"),
      () => {
        const forward = render(15),
          reverse = render(45),
          last = render(89);
        expect(forward).toContain('data-transport-packet="SYN"');
        expect(reverse).toContain('data-transport-packet="SYN-ACK"');
        expect(reverse).toContain(
          'data-transport-actor="server" data-transport-role="sending"',
        );
        expect(last).toContain('data-transport-completed="2"');
        expect(last).toContain('data-transport-packet="ACK"');
        expect(render(45)).toBe(reverse);
        expect(render(45, false)).not.toContain("data-transport-packet=");
      },
    );
  }
});
