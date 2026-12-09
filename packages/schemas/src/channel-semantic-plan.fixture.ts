import profileInput from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };
import { ChannelProfileV1Schema } from "./channel-profile.ts";
import type { ChannelSemanticPlanV1 } from "./channel-semantic-plan.ts";
import type { VisualPlanningSourceV1 } from "./visual-plan-v1.ts";

export const semanticProfile = ChannelProfileV1Schema.parse(profileInput);
export const semanticReference = {
  presetId: semanticProfile.theme.id,
  presetVersion: semanticProfile.revision,
};

// Historical measured timing, but synthetic IDs/hash and hand-authored
// visual instructions. This is not a generated or authenticated candidate.
export const semanticSource: VisualPlanningSourceV1 = {
  version: 1,
  revisionId: "semantic-fixture",
  sceneId: "retry-explanation",
  audioAssetId: "fixture",
  audioSha256: "a".repeat(64),
  audioDurationMs: 25598,
  fps: 30,
  durationInFrames: 768,
  captions: [
    {
      id: "cue-1",
      startMs: 0,
      endMs: 3160,
      text: "A network can lose a packet for many different reasons.",
    },
    {
      id: "cue-2",
      startMs: 3160,
      endMs: 6440,
      text: "A sender cannot always tell whether the packet arrived.",
    },
    {
      id: "cue-3",
      startMs: 6440,
      endMs: 9160,
      text: "It waits for an acknowledgment from the receiver.",
    },
    {
      id: "cue-4",
      startMs: 9160,
      endMs: 11920,
      text: "If the acknowledgment does not arrive before the timeout,",
    },
    {
      id: "cue-5",
      startMs: 11920,
      endMs: 13880,
      text: "the sender can try again.",
    },
    {
      id: "cue-6",
      startMs: 13880,
      endMs: 17760,
      text: "A successful retry allows the conversation to continue.",
    },
    {
      id: "cue-7",
      startMs: 17760,
      endMs: 20560,
      text: "Reliable protocols use this basic idea",
    },
    {
      id: "cue-8",
      startMs: 20560,
      endMs: 22720,
      text: "to recover from temporary failures",
    },
    {
      id: "cue-9",
      startMs: 22720,
      endMs: 25520,
      text: "without requiring a person to restart the connection.",
    },
  ],
};

export const semanticPlan: ChannelSemanticPlanV1 = {
  version: 1,
  kind: "channel-semantic-composition",
  title: "How networks recover",
  objects: [
    { kind: "browser", label: "Sender" },
    { kind: "server", label: "Receiver" },
    { kind: "clock", label: "Timer" },
  ],
  cues: [
    {
      captionId: "cue-1",
      updates: [],
      event: { kind: "lost", from: 0, to: 1, label: "Packet" },
      annotation: "A packet is lost",
    },
    {
      captionId: "cue-2",
      updates: [{ object: 0, state: "uncertain" }],
      event: { kind: "hold" },
      annotation: "Sender has no delivery confirmation",
    },
    {
      captionId: "cue-3",
      updates: [
        { object: 0, state: "waiting" },
        { object: 2, state: "waiting" },
      ],
      event: { kind: "expected", from: 1, to: 0, label: "Acknowledgment" },
      annotation: "Awaiting a response",
    },
    {
      captionId: "cue-4",
      updates: [
        { object: 0, state: "timed-out" },
        { object: 2, state: "timed-out" },
      ],
      event: { kind: "hold" },
      annotation: "No acknowledgment before timeout",
    },
    {
      captionId: "cue-5",
      updates: [{ object: 0, state: "recovering" }],
      event: { kind: "delivered", from: 0, to: 1, label: "Retry" },
      annotation: "Retransmit the packet",
    },
    {
      captionId: "cue-6",
      updates: [
        { object: 0, state: "waiting" },
        { object: 1, state: "completed" },
      ],
      event: { kind: "delivered", from: 1, to: 0, label: "Acknowledgment" },
      annotation: "Receiver confirms the retry",
    },
    {
      captionId: "cue-7",
      updates: [
        { object: 0, state: "ready" },
        { object: 2, state: "neutral" },
      ],
      event: { kind: "hold" },
      annotation: "Reliable protocol",
    },
    {
      captionId: "cue-8",
      updates: [],
      event: { kind: "hold" },
      annotation: "Connection recovered",
    },
    {
      captionId: "cue-9",
      updates: [],
      event: { kind: "hold" },
      annotation: "Automatic recovery, no manual restart",
    },
  ],
};
