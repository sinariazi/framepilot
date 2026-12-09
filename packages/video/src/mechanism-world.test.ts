import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ChannelProfileV1Schema,
  compileChannelSemanticPlanV1,
  ChannelSemanticPlanV1Schema,
  type VideoFormat,
} from "@framepilot/schemas";
import systems from "../../../examples/channel-systems-of-tomorrow-cinematic.json" with { type: "json" };
import {
  MechanismWorld,
  mechanismFrame,
  mechanismTopology,
} from "./MechanismWorld.tsx";
import authored from "../../../examples/qualification/fp060-mechanism-fixture.json" with { type: "json" };

function fixture() {
  const profile = ChannelProfileV1Schema.parse(systems);
  const reference = {
    presetId: profile.theme.id,
    presetVersion: profile.revision,
  };
  const source = structuredClone(authored.source);
  const plan = ChannelSemanticPlanV1Schema.parse(authored.plan);
  return { profile, reference, source, plan };
}

describe("private multi-participant mechanism world", () => {
  it.each([false, true])(
    "preserves actors, states, exact transfer timing and caption media (portrait: %s)",
    (portrait) => {
      const props = fixture();
      const before = JSON.stringify(props);
      const compiled = compileChannelSemanticPlanV1(
        props.profile,
        props.reference,
        props.source,
        props.plan,
      );
      const format: VideoFormat = portrait
        ? { width: 1080, height: 1920, fps: 30 }
        : { width: 1920, height: 1080, fps: 30 };
      const render = (frame: number) =>
        renderToStaticMarkup(
          createElement(MechanismWorld, {
            composition: compiled,
            format,
            frame,
            burnedIn: true,
          }),
        );
      expect(mechanismTopology(compiled)).toEqual({
        actors: [0, 1, 2],
        edges: [
          { from: 0, to: 1 },
          { from: 1, to: 2 },
          { from: 2, to: 1 },
          { from: 1, to: 0 },
        ],
      });
      const first = render(0);
      expect(first).toContain('data-mechanism-shot="overview"');
      expect(first).toContain('data-mechanism-actor="object-3"');
      expect(first).toContain('data-mechanism-actor="object-2"');
      expect(first.replace(/<\/text><text[^>]*>/g, " ")).toContain(
        "External service",
      );
      expect(render(110)).toContain('data-mechanism-shot="focus"');
      expect(render(210)).toContain('data-mechanism-transfer="0:1"');
      const forwarded = render(300);
      expect(forwarded).toContain('data-mechanism-transfer="1:2"');
      expect(forwarded.replace(/<\/text><text[^>]*>/g, " ")).toContain(
        "Service check",
      );
      expect(mechanismFrame(compiled, 375, portrait).state.progress).toBe(1);
      expect(render(500)).toContain('data-mechanism-loss="true"');
      expect(render(500)).not.toContain("data-mechanism-packet");
      expect(render(560)).not.toContain("data-mechanism-packet");
      expect(render(560)).toContain('data-event-kind="expected"');
      expect(render(650)).not.toContain("data-mechanism-transfer");
      expect(render(300)).toBe(forwarded);
      expect([first, forwarded, render(500), render(650)].join("")).not.toMatch(
        /NaN|Infinity/,
      );
      expect(JSON.stringify(props)).toBe(before);
    },
  );

  it("does not invent a missing participant and rejects invalid endpoints", () => {
    const props = fixture();
    props.plan.objects = props.plan.objects.slice(0, 2);
    props.plan.cues = props.plan.cues.map((cue): typeof cue => ({
      ...cue,
      updates: cue.updates.filter(({ object }) => object < 2),
      event:
        ("from" in cue.event && (cue.event.from >= 2 || cue.event.to >= 2)) ||
        cue.event.kind === "hold"
          ? { kind: "none" }
          : cue.event,
    }));
    const compiled = compileChannelSemanticPlanV1(
      props.profile,
      props.reference,
      props.source,
      props.plan,
    );
    expect(mechanismTopology(compiled).actors).toEqual([0, 1]);
    expect(mechanismFrame(compiled, 300, false).positions).toHaveLength(2);
    props.plan.cues[3]!.event = {
      kind: "delivered",
      from: 1,
      to: 2,
      label: "Invalid target",
    };
    expect(() =>
      compileChannelSemanticPlanV1(
        props.profile,
        props.reference,
        props.source,
        props.plan,
      ),
    ).toThrow("Invalid semantic communication endpoints");
  });
});
