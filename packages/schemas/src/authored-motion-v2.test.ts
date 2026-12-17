import { describe, expect, it } from "vitest";
import { AuthoredMotionSchema, resolveCaptionAnchors } from "./authored-motion.ts";
import { SceneSchema } from "./scenes.ts";
import { compileChoreographyCues } from "./choreography.ts";

const narration = "The worker appears. The route opens. Work begins. The worker fails. The worker leaves.";
const anchors = [
  { type: "enter", nodeId: "worker", phrase: "The worker appears" },
  { type: "draw", edge: "producer:worker", phrase: "The route opens" },
  { type: "packet", edge: "producer:worker", phrase: "Work begins" },
  { type: "state", nodeId: "worker", status: "failed", phrase: "The worker fails" },
  { type: "exit", nodeId: "worker", phrase: "The worker leaves" },
] as const;
const scene = {
  id: "visual-1",
  type: "diagram",
  narration,
  estimatedDurationSec: 10,
  props: {
    objectVersion: 1,
    title: "Illustrative worker lifecycle",
    layout: "horizontal",
    animation: "reveal",
    nodes: [
      { id: "producer", label: "Order Service", kind: "server" },
      { id: "worker", label: "Worker", kind: "server" },
    ],
    groups: [],
    edges: [{ from: "producer", to: "worker" }],
  },
  authoredMotion: { version: 2, anchors },
};
const captions = narration.split(/(?<=\.)\s+/).map((text, index) => ({
  id: "cue-" + index,
  text,
  startMs: index * 2000,
  endMs: (index + 1) * 2000,
}));
function compile(input: unknown) {
  const parsed = SceneSchema.parse(input);
  if (parsed.type !== "diagram" || !parsed.authoredMotion)
    throw Error("Expected authored diagram.");
  return compileChoreographyCues({
    scene: parsed,
    revisionId: "revision",
    audioAssetId: "audio",
    audioSha256: "a".repeat(64),
    audioDurationMs: 10000,
    captions,
    fps: 30,
    durationInFrames: 300,
  }, { cues: resolveCaptionAnchors(captions, parsed.authoredMotion.anchors) });
}

describe("authored motion v2", () => {
  it("preserves v1 eligibility and its exact cue representation", () => {
    expect(AuthoredMotionSchema.safeParse({ version: 1, anchors }).success).toBe(false);
    const old = AuthoredMotionSchema.parse({
      version: 1,
      anchors: [{ type: "highlight", nodeId: "worker", phrase: "Work begins" }],
    });
    expect(resolveCaptionAnchors(captions, old.anchors)).toEqual([
      { type: "highlight", nodeId: "worker", startCaptionId: "cue-2", endCaptionId: "cue-2" },
    ]);
  });

  it("compiles explicit actions in measured order using the existing compiler", () => {
    const { objectAnimation } = compile(scene);
    expect(objectAnimation.plan.events.map((event) => [event.type, event.startFrame, event.endFrame])).toEqual([
      ["enter", 0, 60], ["draw", 60, 120], ["packet", 120, 180],
      ["state", 180, 240], ["exit", 240, 300],
    ]);
    expect(objectAnimation.plan.events[3]).toMatchObject({ nodeId: "worker", status: "failed" });
  });

  it("retains conceptual highlight-only semantics and rejects unknown targets or phrases", () => {
    for (const bad of [
      { ...scene, visualIntent: "conceptual-v1" },
      { ...scene, authoredMotion: { version: 2, anchors: [{ ...anchors[0], nodeId: "missing" }] } },
      { ...scene, authoredMotion: { version: 2, anchors: [{ ...anchors[1], edge: "worker:producer" }] } },
      { ...scene, authoredMotion: { version: 2, anchors: [{ ...anchors[0], phrase: "invented words" }] } },
      { ...scene, authoredMotion: { version: 2, anchors: [...anchors].reverse() } },
    ]) expect(SceneSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects traffic before the declared entrance and after a blocked state", () => {
    const beforeEntrance = [
      { ...anchors[2], phrase: anchors[0].phrase },
      { ...anchors[0], phrase: anchors[1].phrase },
    ];
    expect(() => compile({ ...scene, authoredMotion: { version: 2, anchors: beforeEntrance } })).toThrow();
    const blocked = [
      { type: "state", nodeId: "producer", status: "blocked", phrase: anchors[0].phrase },
      anchors[2],
    ];
    expect(() => compile({ ...scene, authoredMotion: { version: 2, anchors: blocked } })).toThrow();
  });

  it("preserves the direction and status parameters and rejects missing measured phrases", () => {
    const motion = AuthoredMotionSchema.parse({
      version: 2,
      anchors: [
        { type: "move", nodeId: "worker", direction: "up", phrase: anchors[0].phrase },
        anchors[3],
      ],
    });
    expect(resolveCaptionAnchors(captions, motion.anchors)).toEqual([
      { type: "move", nodeId: "worker", direction: "up", startCaptionId: "cue-0", endCaptionId: "cue-0" },
      { type: "state", nodeId: "worker", status: "failed", startCaptionId: "cue-3", endCaptionId: "cue-3" },
    ]);
    expect(() => resolveCaptionAnchors(captions.slice(1), motion.anchors)).toThrow(/absent/);
  });
});
