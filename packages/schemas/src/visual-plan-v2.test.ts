import { describe, expect, it } from "vitest";
import { compileVisualPlanV1 } from "./visual-plan-v1.ts";
import { compileVisualPlanV2 } from "./visual-plan-v2.ts";
import {
  technicalPlan,
  technicalSource,
} from "./visual-plan-v2.fixture.ts";

describe("ordered measured multi-action plans", () => {
  it("allocates exact half-open frames to timeout then retransmission", () => {
    const { at, beats } = compileVisualPlanV2(technicalSource, technicalPlan);
    expect(
      beats.map(({ startFrame, activeEndFrame, endFrame }) => [
        startFrame,
        activeEndFrame,
        endFrame,
      ]),
    ).toEqual([
      [0, 90, 90],
      [90, 235, 235],
      [235, 285, 285],
      [285, 336, 336],
      [336, 387, 387],
      [387, 443, 452],
    ]);
    expect(at(235)).toMatchObject({ action: "wait", progress: 0 });
    expect(at(284)).toMatchObject({ action: "wait", progress: 1 });
    expect(at(285)).toMatchObject({ action: "send", progress: 0 });
    expect(at(335)).toMatchObject({ action: "send", progress: 1 });
    expect(at(442).progress).toBe(1);
    expect(at(451).progress).toBe(1);
    for (let frame = 0; frame < 452; frame++) {
      const current = at(frame);
      expect(current.progress).toBeGreaterThanOrEqual(0);
      expect(current.progress).toBeLessThanOrEqual(1);
      expect(current.startFrame).toBeLessThanOrEqual(frame);
      expect(current.endFrame).toBeGreaterThan(frame);
    }
  });

  it("preserves persistent state and deterministic seeking", () => {
    const result = compileVisualPlanV2(technicalSource, technicalPlan);
    const before = result.at(285);
    expect(before.objects[2]).toMatchObject({
      id: "object-2",
      clockAngle: 300,
      appearance: { kind: "clock", state: "running" },
    });
    result.at(451);
    result.at(0);
    result.plan.beats[2]![0]!.action = "show";
    result.beats[2]!.startFrame = 0;
    result.source.captions[0]!.text = "Changed";
    expect(result.at(285)).toEqual(before);
  });

  it("retains V1 action and appearance behavior for contiguous captions", () => {
    const source = {
      ...technicalSource,
      durationInFrames: 443,
      audioDurationMs: 14760,
    };
    const plan = {
      ...technicalPlan,
      version: 1,
      beats: technicalPlan.beats.map((group) => group[0]!),
    };
    const old = compileVisualPlanV1(source, plan);
    const current = compileVisualPlanV2(source, {
      ...plan,
      version: 2,
      beats: plan.beats.map((beat) => [beat]),
    });
    for (let frame = 0; frame < 443; frame++) {
      const { id: oldId, ...a } = old.at(frame);
      const { id: newId, ...b } = current.at(frame);
      expect(oldId).not.toBe(newId);
      expect(a).toEqual(b);
    }
  });

  it("holds the completed action across a caption gap", () => {
    const source = structuredClone(technicalSource);
    source.captions[2]!.endMs = 10000;
    const { at } = compileVisualPlanV2(source, technicalPlan);
    expect(at(299)).toMatchObject({ action: "send", progress: 1 });
    expect(at(335)).toMatchObject({ action: "send", progress: 1 });
    expect(at(336).action).toBe("wait");
  });

  it("changes character expression before avoidance within one caption", () => {
    const { at } = compileVisualPlanV2(technicalSource, {
      version: 2,
      title: "Task avoidance",
      objects: [
        { kind: "person", label: "Person" },
        { kind: "browser", label: "Task" },
      ],
      beats: [
        [
          { object: 0, action: "worry", target: null },
          { object: 0, action: "avoid", target: 1 },
        ],
        [{ object: 0, action: "avoid", target: 1 }],
        [{ object: 0, action: "relief", target: null }],
        [{ object: 0, action: "think", target: null }],
        [{ object: 0, action: "begin", target: 1 }],
      ],
    });
    expect(at(44).objects[0]!.appearance).toMatchObject({
      expression: "sad",
    });
    expect(at(45).objects[0]!.appearance).toMatchObject({
      expression: "neutral",
    });
    expect(at(45).objects[0]!.id).toBe(at(44).objects[0]!.id);
  });

  it("rejects empty or oversized groups, missing captions and illegal targets", () => {
    for (const patch of [
      [],
      Array(4).fill(technicalPlan.beats[0]![0]),
      [{ object: 0, action: "send", target: 2 }],
      [{ object: 2, action: "wait", target: null, startFrame: 12 }],
    ]) {
      const beats: unknown[] = structuredClone(technicalPlan.beats);
      beats[2] = patch;
      expect(() =>
        compileVisualPlanV2(technicalSource, { ...technicalPlan, beats }),
      ).toThrow();
    }
    expect(() =>
      compileVisualPlanV2(technicalSource, {
        ...technicalPlan,
        beats: technicalPlan.beats.slice(1),
      }),
    ).toThrow();
  });

  it("rejects action groups with insufficient measured frames", () => {
    const source = structuredClone(technicalSource);
    source.captions[2]!.endMs = 7850;
    expect(() => compileVisualPlanV2(source, technicalPlan)).toThrow(
      /Insufficient measured frames/,
    );
  });

  it.each([-1, 452, 0.5, NaN])("rejects invalid frame %s", (frame) => {
    const { at } = compileVisualPlanV2(technicalSource, technicalPlan);
    expect(() => at(frame)).toThrow();
  });
});
