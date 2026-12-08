import {
  compileIllustratedChoreographyV1,
  type IllustratedChoreographyV1,
} from "./illustrated-choreography.ts";
import { compileIllustratedStoryBeatsV1 } from "./illustrated-story-beats.ts";

// Authored educational illustration, not a medical model or universal cause.
export const PROCRASTINATION_PREVIEW_SEGMENTS = [
  {
    id: "intention",
    text: "You intend to start a task, but it feels difficult.",
  },
  {
    id: "discomfort",
    text: "The discomfort can make another activity seem more appealing.",
  },
  {
    id: "avoidance",
    text: "Instead of starting, you reach for a distraction.",
  },
  { id: "relief", text: "Avoiding the task can bring a moment of relief." },
  {
    id: "pressure",
    text: "Time passes, and the unfinished task may feel more stressful.",
  },
  {
    id: "start",
    text: "Try one small action to make starting feel more manageable.",
  },
] as const;

export function compileProcrastinationPreviewV1(input: unknown) {
  const { source } = compileIllustratedChoreographyV1(input);
  const { captions, fps, durationInFrames } = source;
  if (
    source.sceneId !== "procrastination-preview" ||
    source.composition.layout !== "character-story" ||
    source.composition.objects.map((object) => object.kind).join(",") !==
      "person,browser,brain,clock" ||
    captions.length !== PROCRASTINATION_PREVIEW_SEGMENTS.length ||
    PROCRASTINATION_PREVIEW_SEGMENTS.some(
      (segment, index) =>
        captions[index]?.id !== segment.id ||
        captions[index]?.text !== segment.text,
    )
  )
    throw new Error("Unexpected psychology preview source.");
  const story = compileIllustratedStoryBeatsV1(
    { captions, fps, durationInFrames },
    {
      version: 1,
      beats: PROCRASTINATION_PREVIEW_SEGMENTS.map((segment) => ({
        id: segment.id,
        captionId: segment.id,
        boundary: "start",
      })),
    },
  );
  return { source, beats: story.beats, at: story.at };
}

export function psychologyPreviewSource(
  timing: Pick<
    IllustratedChoreographyV1,
    "captions" | "audioSha256" | "audioDurationMs" | "durationInFrames"
  >,
): IllustratedChoreographyV1 {
  return {
    ...timing,
    version: 1,
    revisionId: "private-psychology-v1",
    sceneId: "procrastination-preview",
    audioAssetId: "psychology-narration",
    fps: 30,
    composition: {
      version: 1,
      packVersion: 1,
      title: "Why starting can feel hard",
      layout: "character-story",
      objects: [
        { id: "person", kind: "person", label: "Person" },
        { id: "task", kind: "browser", label: "Task" },
        { id: "brain", kind: "brain", label: "Thoughts" },
        { id: "clock", kind: "clock", label: "Time" },
      ],
      relationships: [
        { from: "person", to: "task" },
        { from: "person", to: "brain" },
        { from: "person", to: "clock" },
      ],
    },
    cues: [
      {
        id: "begin",
        objectId: "person",
        type: "appearance",
        appearance: {
          kind: "person",
          expression: "determined",
          pose: "pointing",
        },
        startCaptionId: "start",
        endCaptionId: "start",
      },
    ],
  };
}
