import { describe, expect, it } from "vitest";
import { compileIllustratedStoryBeatsV1 } from "./illustrated-story-beats.ts";

const source = {
  fps: 30,
  durationInFrames: 100,
  captions: [
    { id: "a", startMs: 1, endMs: 1001, text: "Notice." },
    { id: "b", startMs: 1001, endMs: 2000, text: "Think." },
    { id: "c", startMs: 2100, endMs: 3000, text: "Act." },
  ],
};
const plan = {
  version: 1,
  beats: [
    { id: "notice", captionId: "a", boundary: "start" },
    { id: "think", captionId: "b", boundary: "middle" },
    { id: "act", captionId: "c", boundary: "start" },
    { id: "outcome", captionId: "c", boundary: "end" },
  ],
};

describe("measured illustrated story beats", () => {
  it("uses the half-open caption convention and deterministic midpoints", () => {
    const { beats, at } = compileIllustratedStoryBeatsV1(source, plan);
    expect(beats.map((beat) => [beat.startFrame, beat.endFrame])).toEqual([
      [1, 45],
      [45, 63],
      [63, 90],
      [90, 100],
    ]);
    expect(at(0)).toMatchObject({
      id: "notice",
      beforeStart: true,
      progress: 0,
    });
    expect(at(44)).toMatchObject({ id: "notice", progress: 1 });
    expect(at(45)).toMatchObject({ id: "think", progress: 0 });
    expect(at(62)).toMatchObject({ id: "think", progress: 1 });
    expect(at(99)).toMatchObject({ id: "outcome", progress: 1 });
    expect(at(45)).toEqual(at(45));
  });

  it("does not allow callers to mutate later evaluations", () => {
    const { beats, at } = compileIllustratedStoryBeatsV1(source, plan);
    const before = at(45);
    beats[1]!.startFrame = 0;
    at(45).id = "changed";
    expect(at(45)).toEqual(before);
  });

  it.each([-1, 100, 1.5, NaN])("rejects frame %s", (frame) => {
    const { at } = compileIllustratedStoryBeatsV1(source, plan);
    expect(() => at(frame)).toThrow();
  });

  it("rejects missing references, duplicate IDs and unordered beats", () => {
    for (const patch of [
      { captionId: "missing" },
      { id: "notice" },
      { captionId: "a", boundary: "start" },
      { captionId: "c", boundary: "end" },
      { boundary: "arbitrary" },
      { startFrame: 12 },
    ]) {
      const beats = plan.beats.map((beat) => ({ ...beat }));
      beats[1] = { ...beats[1]!, ...patch };
      expect(() =>
        compileIllustratedStoryBeatsV1(source, { ...plan, beats }),
      ).toThrow();
    }
  });

  it("rejects invalid measured caption sources", () => {
    for (const input of [
      { ...source, durationInFrames: 89 },
      { ...source, fps: 29 },
      { ...source, captions: [source.captions[0], source.captions[0]] },
      {
        ...source,
        captions: [
          source.captions[0],
          { ...source.captions[1], startMs: 500 },
        ],
      },
    ]) {
      expect(() => compileIllustratedStoryBeatsV1(input, plan)).toThrow();
    }
  });
});
