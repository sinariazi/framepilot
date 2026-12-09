import technicalProfile from "../../../examples/channel-systems-of-tomorrow-cinematic.json" with { type: "json" };
import humanProfile from "../../../examples/channel-the-human-paradox-cinematic.json" with { type: "json" };
import { ChannelProfileV1Schema } from "./channel-profile.ts";
import type { ChannelEditorialLayoutV1 } from "./channel-editorial-layout.ts";
import type { ChannelSemanticPlanV1 } from "./channel-semantic-plan.ts";
import type { ChannelSemanticChoreographyV1 } from "./channel-semantic-choreography.ts";
import type { ChannelVisualBeatTrack } from "./channel-visual-beats.ts";

type Spec = {
  id: string;
  title: string;
  lines: string[];
  objects: ChannelSemanticPlanV1["objects"];
  visualBeats: ChannelVisualBeatTrack;
  cinematic?: ChannelEditorialLayoutV1["cinematic"];
};
const specs: Spec[] = [
  {
    id: "weather-station",
    title: "Weather readings during an outage",
    lines: [
      "A remote weather station has one job: keep a record of the temperature.",
      "Inspect the reading first, before committing it to the local record.",
      "The station needs a temporary buffer, not the long-term archive.",
      "The gateway asks the sensor for a reading; the sensor sends it back.",
      "A stored reading is evidence, not proof it reached the central server.",
    ],
    objects: [
      { kind: "gateway", label: "Station gateway" },
      { kind: "sensor", label: "Temperature sensor" },
      { kind: "queue", label: "Local buffer" },
      { kind: "database", label: "Archive" },
    ],
    visualBeats: {
      version: 1,
      beats: [
        {
          captionId: "beat-1",
          boundary: "start",
          kind: "goal",
          actor: 0,
          assignment: "Keep a temperature record",
        },
        {
          captionId: "beat-2",
          boundary: "start",
          kind: "operation",
          object: 1,
          action: "inspect",
        },
        {
          captionId: "beat-3",
          boundary: "start",
          kind: "choice",
          options: [2, 3],
          selected: 2,
        },
        {
          captionId: "beat-4",
          boundary: "start",
          kind: "communication",
          transfers: [
            { from: 0, to: 1, kind: "delivered", label: "Read sensor" },
            { from: 1, to: 0, kind: "delivered", label: "Temperature" },
          ],
        },
        {
          captionId: "beat-5",
          boundary: "start",
          kind: "evidence",
          object: 2,
          observed: "Reading stored",
          limitation: "Delivery not confirmed",
        },
      ],
    },
  },
  {
    id: "recall-at-the-library",
    title: "Try recall before checking the answer",
    lines: [
      "You're at the library, revising a chapter from your notes.",
      "Instead of reading it again immediately, try to recall one idea.",
      "Write what you remember, then compare your note with the book.",
      "A correct answer this time doesn't tell you what you'll remember tomorrow.",
    ],
    objects: [
      { kind: "person", label: "Learner" },
      { kind: "notebook", label: "Recall from memory" },
      { kind: "book", label: "Check the chapter" },
    ],
    cinematic: {
      world: "illustrated-study-v2",
      backdrop: "reading-room-v1",
      cast: "person-v1-study",
      task: "notebook",
      prop: null,
      shots: [
        {
          fromCaptionId: "beat-1",
          camera: "room",
          action: "consider",
          expression: "confused",
        },
        {
          fromCaptionId: "beat-2",
          camera: "person",
          action: "gesture",
          expression: "neutral",
        },
        {
          fromCaptionId: "beat-3",
          camera: "task",
          action: "start-work",
          expression: "determined",
        },
      ],
    },
    visualBeats: {
      version: 1,
      beats: [
        { captionId: "beat-1", boundary: "start", kind: "establish" },
        {
          captionId: "beat-2",
          boundary: "middle",
          kind: "choice",
          options: [1, 2],
          selected: 1,
        },
        { captionId: "beat-3", boundary: "start", kind: "establish" },
        {
          captionId: "beat-3",
          boundary: "middle",
          kind: "operation",
          object: 2,
          action: "inspect",
        },
        {
          captionId: "beat-4",
          boundary: "start",
          kind: "evidence",
          object: 1,
          observed: "Recalled this time",
          limitation: "Tomorrow still unknown",
        },
      ],
    },
  },
];

// Renderer/transport fixtures only, not model output, receipts or production
// input. The deliberately synthetic timing has no claimed matching audio.
export function reusableBeatFixture(index: 0 | 1) {
  const spec = specs[index]!;
  const profile = ChannelProfileV1Schema.parse(
    index === 0 ? technicalProfile : humanProfile,
  );
  const reference = {
    presetId: profile.theme.id,
    presetVersion: profile.revision,
  };
  const captions = spec.lines.map((text, i) => ({
    id: "beat-" + (i + 1),
    text,
    startMs: 4000 * i,
    endMs: 4000 * (i + 1),
  }));
  const plan: ChannelSemanticPlanV1 = {
    version: 1,
    kind: "channel-semantic-composition",
    objects: spec.objects,
    title: spec.title,
    cues: captions.map(({ id }) => ({
      captionId: id,
      updates: [],
      annotation: null,
      event: { kind: "none" },
    })),
  };
  const choreography: ChannelSemanticChoreographyV1 = {
    version: 1,
    kind: "channel-semantic-choreography",
    cues: captions.map(({ id }) => ({
      captionId: id,
      shot: "wide",
      focus: null,
    })),
  };
  const layoutTrack: ChannelEditorialLayoutV1 = {
    version: 1,
    kind: "channel-editorial-layout",
    visualBeats: spec.visualBeats,
    ...(spec.cinematic ? { cinematic: spec.cinematic } : {}),
    cues: captions.map(({ id }) => ({
      captionId: id,
      layout: "default",
      order: [],
    })),
  };
  return structuredClone({
    profile,
    reference,
    plan,
    choreography,
    layoutTrack,
    presentation: "editorial-v1" as const,
    source: {
      version: 1,
      revisionId: "fixture-beats",
      sceneId: spec.id,
      audioAssetId: "fixture-silent",
      audioSha256: "a".repeat(64),
      audioDurationMs: spec.lines.length * 4000,
      fps: 30,
      durationInFrames: spec.lines.length * 120,
      captions,
    },
  });
}
