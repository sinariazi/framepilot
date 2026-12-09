import { describe, expect, it } from "vitest";
import { captionBoundaryFrame } from "./caption-boundary-frame.ts";
import { compileChannelSemanticPlanV1 } from "./channel-semantic-plan.ts";
import {
  semanticPlan,
  semanticProfile,
  semanticReference,
  semanticSource,
} from "./channel-semantic-plan.fixture.ts";

const compile = (plan: unknown = semanticPlan, source = semanticSource) =>
  compileChannelSemanticPlanV1(
    semanticProfile,
    semanticReference,
    source,
    plan,
  );

describe("persistent channel semantic composition", () => {
  it("distinguishes loss, uncertainty, expectation, retry and actual acknowledgment", () => {
    const { at, phases } = compile();
    const [loss, uncertain, waiting, timeout, retry, ack, recap] = phases;
    expect(at(loss!.activeEndFrame - 1)).toMatchObject({
      event: { kind: "lost", from: 0, to: 1 },
      progress: 1,
    });
    expect(at(uncertain!.startFrame).objects[0]!.state).toBe("uncertain");
    expect(at(uncertain!.startFrame).progress).toBe(1);
    expect(at(waiting!.startFrame)).toMatchObject({
      event: { kind: "expected", from: 1, to: 0 },
      progress: 0,
    });
    expect(at(timeout!.startFrame).event?.kind).toBe("expected");
    expect(at(retry!.startFrame).event).toMatchObject({
      kind: "delivered",
      from: 0,
      to: 1,
      label: "Retry",
    });
    expect(at(ack!.startFrame).event).toMatchObject({
      kind: "delivered",
      from: 1,
      to: 0,
    });
    expect(at(recap!.startFrame).progress).toBe(1);
    expect(at(767).objects.map((object) => object.state)).toEqual([
      "ready",
      "completed",
      "neutral",
    ]);
  });

  it("holds completed motion through gaps and trailing padding", () => {
    const source = structuredClone(semanticSource);
    source.captions[0]!.startMs = 100;
    source.captions[0]!.endMs = 3000;
    const { at } = compile(semanticPlan, source);
    expect(at(0)).toMatchObject({ event: null, progress: 0, annotation: null });
    expect(at(0).objects.every((object) => object.state === "neutral")).toBe(
      true,
    );
    expect(at(92).progress).toBe(1);
    expect(at(767).progress).toBe(1);
  });

  it("does not expose mutable compiler state during out-of-order seeking", () => {
    const result = compile();
    const before = result.at(220);
    result.at(767);
    result.at(0);
    result.plan.objects[0]!.label = "Changed";
    result.phases[2]!.states[0] = "failed";
    result.at(220).objects[0]!.state = "failed";
    expect(result.at(220)).toEqual(before);
  });

  it("rejects roster drift, invalid endpoints, duplicate updates and missing captions", () => {
    const patches = [
      {
        ...semanticPlan,
        objects: [
          { kind: "person", label: "Person" },
          ...semanticPlan.objects.slice(1),
        ],
      },
      { ...semanticPlan, cues: semanticPlan.cues.slice(1) },
      { ...semanticPlan, cues: [...semanticPlan.cues].reverse() },
      {
        ...semanticPlan,
        cues: [
          { ...semanticPlan.cues[0], event: { kind: "hold" } },
          ...semanticPlan.cues.slice(1),
        ],
      },
      {
        ...semanticPlan,
        cues: [
          {
            ...semanticPlan.cues[0],
            event: { kind: "expected", from: 0, to: 2, label: "Invalid" },
          },
          ...semanticPlan.cues.slice(1),
        ],
      },
      {
        ...semanticPlan,
        cues: [
          {
            ...semanticPlan.cues[0],
            updates: [
              { object: 0, state: "waiting" },
              { object: 0, state: "ready" },
            ],
          },
          ...semanticPlan.cues.slice(1),
        ],
      },
    ];
    for (const patch of patches) expect(() => compile(patch)).toThrow();
  });

  it("covers every measured frame and rejects invalid seeking", () => {
    const { at, phases } = compile();
    expect(phases.map((phase) => phase.startFrame)).toEqual(
      semanticSource.captions.map((cue) =>
        captionBoundaryFrame(cue.startMs, 30),
      ),
    );
    for (let frame = 0; frame < 768; frame++) {
      const current = at(frame);
      expect(current.progress).toBeGreaterThanOrEqual(0);
      expect(current.progress).toBeLessThanOrEqual(1);
      expect(current.objects.map((object) => object.id)).toEqual([
        "object-0",
        "object-1",
        "object-2",
      ]);
    }
    for (const frame of [-1, 768, 0.5, NaN]) expect(() => at(frame)).toThrow();
  });
});
