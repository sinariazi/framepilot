import {
  IllustratedCompositionV1Schema,
  IllustratedChoreographyV1Schema,
  ThemeSchema,
  type IllustratedAssetAppearanceV1,
  type IllustratedCompositionV1,
} from "@framepilot/schemas";

export const essayTheme = ThemeSchema.parse({
  schemaVersion: 1,
  id: "human-paradox-cartoon",
  name: "The Human Paradox — Illustrated essay",
  background: "#F7EFE3",
  foreground: "#302D2A",
  accent: "#477D70",
  font: "sans",
  visualStyle: "psychology-cartoon-v1",
});
type Person = Extract<IllustratedAssetAppearanceV1, { kind: "person" }>;
const actor = (
  id: string,
  expression: Person["expression"],
  pose: Person["pose"] = "neutral",
) => ({
  id,
  kind: "person" as const,
  label: id,
  appearance: { kind: "person" as const, expression, pose },
});
type Plan = NonNullable<IllustratedCompositionV1["storybook"]>;
type Object = IllustratedCompositionV1["objects"][number];
function beat(
  title: string,
  narration: string,
  setting: Plan["setting"],
  composition: Plan["composition"],
  objects: Object[],
) {
  return {
    narration,
    composition: IllustratedCompositionV1Schema.parse({
      version: 1,
      packVersion: 1,
      title,
      layout: "character-story",
      storybook: { version: 1, setting, composition },
      objects,
      relationships: objects
        .slice(1)
        .map((o) => ({ from: objects[0]!.id, to: o.id })),
    }),
  };
}
// Original synthetic example arc, not a reconstruction of the reference or
// actual AI output. Retained IDs demonstrate the same person in a new shot.
export const essayBeats = [
  beat(
    "Everyone agrees",
    "Imagine a group that agrees on a plan while Alex is uncertain.",
    "paper",
    "group",
    [
      actor("Alex", "confused", "thinking"),
      actor("Sam", "happy", "explaining"),
      actor("Lee", "happy"),
      actor("Jo", "neutral"),
    ],
  ),
  beat(
    "A different opinion",
    "Sam explains a choice, but Alex has a different view.",
    "room",
    "conversation",
    [
      actor("Alex", "confused", "concerned"),
      actor("Sam", "happy", "explaining"),
    ],
  ),
  beat(
    "A quiet moment",
    "Later, Alex is alone and considers what happened.",
    "night",
    "solo",
    [actor("Alex", "sad", "thinking")],
  ),
  beat(
    "What do I think?",
    "Alex notices the difference between the group's view and personal thoughts.",
    "paper",
    "reflection",
    [
      actor("Alex", "confused", "thinking"),
      {
        id: "thoughts",
        kind: "brain",
        label: "Thoughts",
        appearance: { kind: "brain", state: "active" },
      },
    ],
  ),
  beat(
    "An invisible barrier",
    "In this metaphor, the fear of disagreeing feels like a barrier.",
    "garden",
    "obstacle",
    [actor("Alex", "sad", "concerned")],
  ),
  beat(
    "A choice of my own",
    "Alex starts down a path of making a personal choice.",
    "garden",
    "journey",
    [actor("Alex", "determined")],
  ),
];
export function essayFixture(index: number) {
  const beat = essayBeats[index]!;
  return IllustratedChoreographyV1Schema.parse({
    version: 1,
    revisionId: "fixture-revision",
    sceneId: "fixture-" + index,
    audioAssetId: "fixture-audio-" + index,
    audioSha256: "a".repeat(64),
    audioDurationMs: 3000,
    fps: 30,
    durationInFrames: 90,
    composition: beat.composition,
    captions: [
      { id: "a", startMs: 0, endMs: 1500, text: beat.narration },
      {
        id: "b",
        startMs: 1500,
        endMs: 3000,
        text: "Synthetic expression test.",
      },
    ],
    cues: [
      {
        id: "change",
        objectId: "Alex",
        startCaptionId: "b",
        endCaptionId: "b",
        type: "appearance",
        appearance: {
          kind: "person",
          expression: "determined",
          pose: "neutral",
        },
      },
    ],
  });
}
