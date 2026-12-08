import { describe, expect, it } from "vitest";
import { compileVisualPlanV1 } from "./visual-plan-v1.ts";

const source = {
  version: 1,
  revisionId: "revision",
  sceneId: "scene",
  audioAssetId: "audio",
  audioSha256: "a".repeat(64),
  audioDurationMs: 4000,
  fps: 30,
  durationInFrames: 120,
  captions: Array.from({ length: 4 }, (_, i) => ({
    id: "c-" + i,
    startMs: i * 1000,
    endMs: (i + 1) * 1000,
    text: "Segment " + i,
  })),
};
const plan = {
  version: 1,
  title: "Illustrative transfer",
  objects: [
    { kind: "browser", label: "Client" },
    { kind: "server", label: "Server" },
    { kind: "clock", label: "Time" },
  ],
  beats: [
    { object: 0, action: "lose", target: 1 },
    { object: 2, action: "wait", target: null },
    { object: 0, action: "send", target: 1 },
    { object: 2, action: "stop", target: null },
  ],
};

describe("automatic visual plan compiler", () => {
  it("binds ordered actions to measured captions", () => {
    const compiled = compileVisualPlanV1(source, plan);
    expect(compiled.at(0).action).toBe("lose");
    expect(compiled.at(29).progress).toBe(1);
    expect(compiled.at(30).action).toBe("wait");
    expect(compiled.at(60).action).toBe("send");
    expect(compiled.at(90).action).toBe("stop");
    expect(compiled.at(30).objects[2]!.appearance).toEqual({
      kind: "clock",
      state: "running",
    });
    expect(compiled.at(60).objects[2]!.clockAngle).toBe(180);
    expect(compiled.at(90).objects[2]!.clockAngle).toBe(360);
    expect(compiled.at(119).objects[2]!.clockAngle).toBe(360);
    expect(() => compiled.at(120)).toThrow();
  });

  it("preserves identity and is independent of seek order and mutation", () => {
    const compiled = compileVisualPlanV1(source, plan);
    const before = compiled.at(90);
    compiled.at(0);
    compiled.plan.objects[0]!.label = "Changed";
    compiled.beats[1]!.startFrame = 0;
    compiled.source.captions[0]!.text = "Changed";
    expect(compiled.at(90)).toEqual(before);
  });

  it.each([
    { object: 3 },
    { action: "think" },
    { target: 0 },
    { target: 2 },
    { target: null },
    { action: "show" },
    { action: "arbitrary" },
    { startFrame: 10 },
  ])("rejects invalid action %j", (patch) => {
    const beats = plan.beats.map((beat) => ({ ...beat }));
    beats[0] = { ...beats[0]!, ...patch };
    expect(() => compileVisualPlanV1(source, { ...plan, beats })).toThrow();
  });

  it("rejects unused objects and incomplete caption coverage", () => {
    expect(() =>
      compileVisualPlanV1(source, {
        ...plan,
        objects: [...plan.objects, { kind: "brain", label: "Brain" }],
      }),
    ).toThrow();
    expect(() =>
      compileVisualPlanV1(source, { ...plan, beats: plan.beats.slice(1) }),
    ).toThrow();
  });

  it("rejects conflicting or fabricated timing", () => {
    expect(() =>
      compileVisualPlanV1({ ...source, durationInFrames: 100 }, plan),
    ).toThrow();
    expect(() =>
      compileVisualPlanV1({ ...source, audioSha256: "invalid" }, plan),
    ).toThrow();
  });
});
