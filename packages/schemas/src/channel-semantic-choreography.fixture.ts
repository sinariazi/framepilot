import type { ChannelSemanticChoreographyV1 } from "./channel-semantic-choreography.ts";

// Hand-authored shot choices for the existing reference composition.
export const semanticChoreography: ChannelSemanticChoreographyV1 = {
  version: 1,
  kind: "channel-semantic-choreography",
  cues: [
    { captionId: "cue-1", shot: "event", focus: null },
    { captionId: "cue-2", shot: "focus", focus: 0 },
    { captionId: "cue-3", shot: "focus", focus: 2 },
    { captionId: "cue-4", shot: "focus", focus: 2 },
    { captionId: "cue-5", shot: "event", focus: null },
    { captionId: "cue-6", shot: "event", focus: null },
    { captionId: "cue-7", shot: "wide", focus: null },
    { captionId: "cue-8", shot: "recap", focus: null },
    { captionId: "cue-9", shot: "focus", focus: 0 },
  ],
};
