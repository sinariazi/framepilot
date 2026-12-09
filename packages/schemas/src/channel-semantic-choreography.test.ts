import { describe, expect, it } from "vitest";
import { compileChannelSemanticPlanV1 } from "./channel-semantic-plan.ts";
import { compileChannelSemanticChoreographyV1 } from "./channel-semantic-choreography.ts";
import { semanticChoreography } from "./channel-semantic-choreography.fixture.ts";
import {
  semanticPlan,
  semanticProfile,
  semanticReference,
  semanticSource,
} from "./channel-semantic-plan.fixture.ts";

function setup() {
  const composition = compileChannelSemanticPlanV1(
    semanticProfile,
    semanticReference,
    semanticSource,
    semanticPlan,
  );
  return {
    composition,
    motion: compileChannelSemanticChoreographyV1(
      composition,
      semanticChoreography,
    ),
  };
}

describe("semantic choreography", () => {
  it("uses deterministic bounded shot transitions and preserves source states", () => {
    const { composition, motion } = setup();
    const start = composition.phases[1]!.startFrame;
    expect(motion.at(start)).toMatchObject({
      shot: "focus",
      previousShot: "event",
      focus: 0,
      mix: 0,
    });
    expect(motion.at(start + 6).mix).toBe(0.5);
    expect(motion.at(start + 12).mix).toBe(1);
    const expected = motion.at(start + 6);
    motion.at(767);
    expect(motion.at(start + 6)).toEqual(expected);
    expect(composition.at(start).objects[0]!.state).toBe("uncertain");
  });

  it("advances the clock across the waiting interval and freezes at timeout", () => {
    const { composition, motion } = setup();
    const start = composition.phases[2]!.startFrame;
    const end = composition.phases[3]!.startFrame;
    expect(motion.at(start).clocks[2]).toBe(0);
    expect(motion.at(start + 10).clocks[2]).toBeGreaterThan(0);
    expect(motion.at(end - 1).clocks[2]).toBeLessThan(1);
    expect(motion.at(end).clocks[2]).toBe(1);
    expect(motion.at(767).clocks[2]).toBeNull();
    expect(composition.at(end).event?.kind).toBe("expected");
  });

  it("rejects unknown shots, wrong cue order and invalid object focus", () => {
    const { composition } = setup();
    for (const cue of [
      { ...semanticChoreography.cues[0], shot: "arbitrary" },
      { ...semanticChoreography.cues[0], captionId: "cue-2" },
      { ...semanticChoreography.cues[0], shot: "focus", focus: 3 },
      { ...semanticChoreography.cues[0], focus: 0 },
    ]) {
      expect(() =>
        compileChannelSemanticChoreographyV1(composition, {
          ...semanticChoreography,
          cues: [cue, ...semanticChoreography.cues.slice(1)],
        }),
      ).toThrow();
    }
  });

  it("covers every measured frame and rejects invalid frame access", () => {
    const { motion } = setup();
    for (let frame = 0; frame < 768; frame++) {
      const result = motion.at(frame);
      expect(result.mix).toBeGreaterThanOrEqual(0);
      expect(result.mix).toBeLessThanOrEqual(1);
      expect(result.captionIndex).toBeGreaterThanOrEqual(0);
      for (const progress of result.clocks) {
        if (progress === null) continue;
        expect(progress).toBeGreaterThanOrEqual(0);
        expect(progress).toBeLessThanOrEqual(1);
      }
    }
    expect(() => motion.at(-1)).toThrow();
    expect(() => motion.at(768)).toThrow();
  });
});
