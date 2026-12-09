import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ChannelProfileV1Schema,
  compileChannelSemanticPlanV1,
  type ChannelSemanticPlanV1,
} from "@framepilot/schemas";
import systems from "../../../examples/channel-systems-of-tomorrow-cinematic.json" with { type: "json" };
import { MechanismWorld, mechanismFrame, mechanismTopology } from "./MechanismWorld.tsx";

function fixture() {
  const profile = ChannelProfileV1Schema.parse(systems);
  const reference = { presetId: profile.theme.id, presetVersion: profile.revision };
  const cues: ChannelSemanticPlanV1["cues"] = [
    { captionId: "intro", updates: [], event: { kind: "none" }, annotation: null },
    { captionId: "prepare", updates: [{ object: 0, state: "processing" }], event: { kind: "none" }, annotation: null },
    { captionId: "request", updates: [{ object: 0, state: "waiting" }, { object: 1, state: "processing" }], event: { kind: "delivered", from: 0, to: 1, label: "Status request" }, annotation: null },
    { captionId: "forward", updates: [], event: { kind: "delivered", from: 1, to: 2, label: "Service check" }, annotation: null },
    { captionId: "hold", updates: [], event: { kind: "hold" }, annotation: null },
    { captionId: "lost", updates: [{ object: 2, state: "timed-out" }], event: { kind: "lost", from: 2, to: 1, label: "Response lost" }, annotation: null },
    { captionId: "expected", updates: [], event: { kind: "expected", from: 1, to: 0, label: "Expected result" }, annotation: null },
    { captionId: "finish", updates: [{ object: 0, state: "uncertain" }], event: { kind: "none" }, annotation: null },
  ];
  const source = {
    version: 1,
    revisionId: "mechanism-test",
    sceneId: "mechanism-test-scene",
    audioAssetId: "mechanism-test-audio",
    audioSha256: "a".repeat(64),
    audioDurationMs: cues.length * 3000,
    fps: 30,
    durationInFrames: cues.length * 90,
    captions: cues.map(({ captionId }, i) => ({
      id: captionId,
      text: ["Meet the agent, tool and external service.", "The agent prepares a check.", "The agent requests status from the tool.", "The tool checks the external service.", "The request has arrived.", "The service response is lost.", "The agent expects a result.", "The agent remains uncertain."][i]!,
      startMs: i * 3000,
      endMs: (i + 1) * 3000,
    })),
  };
  const plan: ChannelSemanticPlanV1 = {
    version: 1,
    kind: "channel-semantic-composition",
    title: "Check an external service",
    objects: [
      { kind: "ai-agent", label: "Agent" },
      { kind: "tool", label: "Status tool" },
      { kind: "server", label: "External service" },
      { kind: "memory", label: "Context" },
    ],
    cues,
  };
  return { profile, reference, source, plan };
}

describe("private multi-participant mechanism world", () => {
  it.each([false, true])("preserves actors, states, exact transfer timing and caption media (portrait: %s)", (portrait) => {
    const props = fixture();
    const before = JSON.stringify(props);
    const compiled = compileChannelSemanticPlanV1(props.profile, props.reference, props.source, props.plan);
    const format = portrait ? { width: 1080, height: 1920, fps: 30 } : { width: 1920, height: 1080, fps: 30 };
    const render = (frame: number) => renderToStaticMarkup(createElement(MechanismWorld, { composition: compiled, format, frame, burnedIn: true }));
    expect(mechanismTopology(compiled)).toEqual({ actors: [0, 1, 2], edges: [{ from: 0, to: 1 }, { from: 1, to: 2 }, { from: 2, to: 1 }, { from: 1, to: 0 }] });
    const first = render(0);
    expect(first).toContain('data-mechanism-shot="overview"');
    expect(first).toContain('data-mechanism-actor="object-3"');
    expect(first).toContain("External service");
    expect(render(110)).toContain('data-mechanism-shot="focus"');
    expect(render(210)).toContain('data-mechanism-transfer="0:1"');
    const forwarded = render(300);
    expect(forwarded).toContain('data-mechanism-transfer="1:2"');
    expect(forwarded).toContain("Service check");
    expect(mechanismFrame(compiled, 375, portrait).state.progress).toBe(1);
    expect(render(500)).toContain('data-mechanism-loss="true"');
    expect(render(500)).not.toContain("data-mechanism-packet");
    expect(render(560)).not.toContain("data-mechanism-packet");
    expect(render(560)).toContain('data-event-kind="expected"');
    expect(render(650)).not.toContain("data-mechanism-transfer");
    expect(render(300)).toBe(forwarded);
    expect([first, forwarded, render(500), render(650)].join("")).not.toMatch(/NaN|Infinity/);
    expect(JSON.stringify(props)).toBe(before);
  });

  it("does not invent a missing participant and rejects invalid endpoints", () => {
    const props = fixture();
    props.plan.objects = props.plan.objects.slice(0, 2);
    props.plan.cues = props.plan.cues.map((cue) => ({ ...cue, updates: cue.updates.filter(({ object }) => object < 2), event: "from" in cue.event && (cue.event.from >= 2 || cue.event.to >= 2) || cue.event.kind === "hold" ? { kind: "none" } : cue.event }));
    const compiled = compileChannelSemanticPlanV1(props.profile, props.reference, props.source, props.plan);
    expect(mechanismTopology(compiled).actors).toEqual([0, 1]);
    expect(mechanismFrame(compiled, 300, false).positions).toHaveLength(2);
    props.plan.cues[3]!.event = { kind: "delivered", from: 1, to: 2, label: "Invalid target" };
    expect(() => compileChannelSemanticPlanV1(props.profile, props.reference, props.source, props.plan)).toThrow("Invalid semantic communication endpoints");
  });
});
