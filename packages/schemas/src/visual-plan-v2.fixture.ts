import type { VisualPlanV2, VisualPlanningSourceV1 } from "./index.ts";

// Actual measured timing and narration from the failed technical pilot;
// action choices below are synthetic source-test fixtures, not AI output.
export const technicalSource: VisualPlanningSourceV1 = {
  version: 1,
  revisionId: "fixture",
  sceneId: "episode-03-scene-05",
  audioAssetId: "fixture",
  audioSha256: "a".repeat(64),
  audioDurationMs: 14825,
  fps: 30,
  durationInFrames: 452,
  captions: [
    {
      id: "cue-1",
      startMs: 0,
      endMs: 2980,
      text: "Packet loss can extend the connection setup.",
    },
    {
      id: "cue-2",
      startMs: 2980,
      endMs: 7820,
      text: "If the initiating SYN or the returning SYN ACK is lost,",
    },
    {
      id: "cue-3",
      startMs: 7820,
      endMs: 11180,
      text: "the relevant sender may retransmit after a timeout.",
    },
    {
      id: "cue-4",
      startMs: 11180,
      endMs: 12900,
      text: "Even a small message can therefore",
    },
    {
      id: "cue-5",
      startMs: 12900,
      endMs: 14760,
      text: "add substantial waiting time.",
    },
  ],
};

export const technicalPlan: VisualPlanV2 = {
  version: 2,
  title: "Packet loss and delay",
  objects: [
    { kind: "browser", label: "Browser" },
    { kind: "server", label: "Server" },
    { kind: "clock", label: "Time" },
  ],
  beats: [
    [{ object: 0, action: "lose", target: 1 }],
    [{ object: 0, action: "lose", target: 1 }],
    [
      { object: 2, action: "wait", target: null },
      { object: 0, action: "send", target: 1 },
    ],
    [{ object: 2, action: "wait", target: null }],
    [{ object: 2, action: "wait", target: null }],
  ],
};
