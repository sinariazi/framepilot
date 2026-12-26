import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  IllustratedCompositionV1Schema,
  IllustratedChoreographyV1Schema,
  IllustratedMotionBindingSchema,
  authoredIllustratedCues,
  compileIllustratedChoreographyV1,
} from "@framepilot/schemas";
import { IllustratedCompositionVisualV1 } from "./IllustratedCompositionVisualV1.tsx";
import { editorialRig } from "./editorial-rig-v1.ts";
import { essayTheme, essayFixture } from "./psychology-storybook-fixtures.ts";
const scenes = [
  {
    id: "scene-01",
    type: "illustrated-composition",
    estimatedDurationSec: 12,
    narration:
      "Alex sends a message. Five minutes pass. No reply. Naturally, his brain opens an investigation into everything he has ever said.",
    props: {
      version: 1,
      packVersion: 1,
      title: "The unanswered message",
      layout: "character-story",
      storybook: {
        version: 1,
        setting: "room",
        composition: "solo",
        direction: {
          version: 1,
          heading: "none",
          framing: "medium",
          editorial: true,
          shot: "phone",
          cutActionId: "reaction-01",
          motionStyle: "directed-editorial-v1",
        },
        artworkStyle: "rough-illustration-v1",
      },
      objects: [
        {
          id: "alex",
          kind: "person",
          label: "Alex",
          appearance: {
            kind: "person",
            expression: "neutral",
            pose: "neutral",
          },
        },
      ],
      relationships: [],
      authoredCharacterActions: {
        version: 1,
        actions: [
          {
            id: "reaction-01",
            objectId: "alex",
            phrase: "opens an investigation",
            expression: "confused",
            pose: "thinking",
          },
        ],
      },
    },
  },
  {
    id: "scene-02",
    type: "illustrated-composition",
    estimatedDurationSec: 12,
    narration:
      "Perhaps the message sounded rude. Perhaps the friendship is over. Or perhaps someone is simply making dinner. Apparently, that explanation is not dramatic enough.",
    props: {
      version: 1,
      packVersion: 1,
      title: "The imaginary disaster",
      layout: "character-story",
      storybook: {
        version: 1,
        setting: "room",
        composition: "conversation",
        direction: {
          version: 1,
          heading: "none",
          framing: "medium",
          editorial: true,
          shot: "kitchen",
          cutActionId: "dinner",
          motionStyle: "directed-editorial-v1",
        },
        artworkStyle: "rough-illustration-v1",
      },
      objects: [
        {
          id: "alex",
          kind: "person",
          label: "Alex",
          appearance: {
            kind: "person",
            expression: "neutral",
            pose: "neutral",
          },
        },
        {
          id: "sam",
          kind: "person",
          label: "Sam",
          appearance: {
            kind: "person",
            expression: "happy",
            pose: "explaining",
          },
        },
      ],
      relationships: [{ from: "alex", to: "sam" }],
      authoredCharacterActions: {
        version: 1,
        actions: [
          {
            id: "dinner",
            objectId: "alex",
            phrase: "making dinner",
            expression: "neutral",
            pose: "neutral",
          },
          {
            id: "reaction-02",
            objectId: "alex",
            phrase: "not dramatic enough",
            expression: "sad",
            pose: "concerned",
          },
        ],
      },
    },
  },
  {
    id: "scene-03",
    type: "illustrated-composition",
    estimatedDurationSec: 12,
    narration:
      "Being good at generating explanations does not make those explanations true. When uncertainty feels uncomfortable, thinking can become an attempt to regain control.",
    props: {
      version: 1,
      packVersion: 1,
      title: "Intelligence versus uncertainty",
      layout: "character-story",
      storybook: {
        version: 1,
        setting: "paper",
        composition: "solo",
        direction: {
          version: 1,
          heading: "none",
          framing: "medium",
          editorial: true,
          shot: "thoughts",
          motionStyle: "directed-editorial-v1",
        },
        artworkStyle: "rough-illustration-v1",
      },
      objects: [
        {
          id: "alex",
          kind: "person",
          label: "Alex",
          appearance: {
            kind: "person",
            expression: "neutral",
            pose: "neutral",
          },
        },
      ],
      relationships: [],
      authoredCharacterActions: {
        version: 1,
        actions: [
          {
            id: "reaction-03",
            objectId: "alex",
            phrase: "regain control",
            expression: "confused",
            pose: "thinking",
          },
        ],
      },
    },
  },
  {
    id: "scene-04",
    type: "illustrated-composition",
    estimatedDurationSec: 12,
    narration:
      "But there is a difference between solving a problem and repeatedly rehearsing it. Alex has produced seventeen theories and precisely zero new evidence.",
    props: {
      version: 1,
      packVersion: 1,
      title: "Analysis becomes avoidance",
      layout: "character-story",
      storybook: {
        version: 1,
        setting: "room",
        composition: "solo",
        direction: {
          version: 1,
          heading: "none",
          framing: "medium",
          editorial: true,
          shot: "writing",
          cutActionId: "reaction-04",
          motionStyle: "directed-editorial-v1",
        },
        artworkStyle: "rough-illustration-v1",
      },
      objects: [
        {
          id: "alex",
          kind: "person",
          label: "Alex",
          appearance: {
            kind: "person",
            expression: "neutral",
            pose: "neutral",
          },
        },
      ],
      relationships: [],
      authoredCharacterActions: {
        version: 1,
        actions: [
          {
            id: "reaction-04",
            objectId: "alex",
            phrase: "zero new evidence",
            expression: "confused",
            pose: "concerned",
          },
        ],
      },
    },
  },
  {
    id: "scene-05",
    type: "illustrated-composition",
    estimatedDurationSec: 12,
    narration:
      "So he asks a different question. What can I actually do now? Sometimes the smartest response is accepting that the answer has not arrived yet.",
    props: {
      version: 1,
      packVersion: 1,
      title: "The reversal",
      layout: "character-story",
      storybook: {
        version: 1,
        setting: "garden",
        composition: "journey",
        direction: {
          version: 1,
          heading: "none",
          framing: "medium",
          editorial: true,
          shot: "walk",
          motionStyle: "directed-editorial-v1",
        },
        artworkStyle: "rough-illustration-v1",
      },
      objects: [
        {
          id: "alex",
          kind: "person",
          label: "Alex",
          appearance: {
            kind: "person",
            expression: "neutral",
            pose: "neutral",
          },
        },
      ],
      relationships: [],
      authoredCharacterActions: {
        version: 1,
        actions: [
          {
            id: "reaction-05",
            objectId: "alex",
            phrase: "accepting that the answer",
            expression: "determined",
            pose: "neutral",
          },
        ],
      },
    },
  },
];
const captions = [
  {
    id: "cue-1",
    startMs: 0,
    endMs: 3720,
    text: "Perhaps the message sounded rude. Perhaps the friendship is",
  },
  {
    id: "cue-2",
    startMs: 3720,
    endMs: 6240,
    text: "over. Or perhaps someone is simply",
  },
  {
    id: "cue-3",
    startMs: 6240,
    endMs: 10450,
    text: "making dinner. Apparently, that explanation is not dramatic",
  },
  { id: "cue-4", startMs: 10450, endMs: 11160, text: "enough." },
];
describe("directed editorial production", () => {
  it("reproduces actual V3 caption collision and preserves exact binding", () => {
    const composition = IllustratedCompositionV1Schema.parse(scenes[1]!.props);
    const source = IllustratedChoreographyV1Schema.parse({
      ...essayFixture(2),
      composition,
      captions,
      audioDurationMs: 11160,
      durationInFrames: 335,
      cues: authoredIllustratedCues(composition, captions),
    });
    const binding = {
      origin: "creator",
      promptVersion: "authored-character-actions-v1",
      timingPrecision: "caption-segment",
      narration: scenes[1]!.narration,
      source,
    };
    expect(IllustratedMotionBindingSchema.safeParse(binding).success).toBe(
      true,
    );
    expect(
      compileIllustratedChoreographyV1(source).events.map((e) => [
        e.id,
        e.startFrame,
      ]),
    ).toEqual([
      ["dinner", 188],
      ["reaction-02", 314],
    ]);
    expect(
      IllustratedMotionBindingSchema.safeParse({
        ...binding,
        source: { ...source, cues: [...source.cues].reverse() },
      }).success,
    ).toBe(false);
    for (const format of [
      { width: 1920, height: 1080, fps: 30 },
      { width: 1080, height: 1920, fps: 30 },
    ] as const) {
      const render = (frame: number) =>
        renderToStaticMarkup(
          createElement(IllustratedCompositionVisualV1, {
            input: composition,
            theme: essayTheme,
            format,
            choreography: source,
            frame,
          }),
        );
      expect(render(187)).toContain('data-activity="thinking"');
      expect(render(188)).toContain('data-activity="cooking"');
      expect(render(314)).toContain('data-returned="true"');
      expect(render(314)).toContain('data-expression="sad"');
      expect(render(314)).not.toContain("NaN");
    }
  });
  for (const activity of [
    "phone",
    "writing",
    "cooking",
    "walking",
    "thinking",
  ] as const)
    it(`animates ${activity} deterministically`, () => {
      expect(editorialRig(activity, 0, 30)).not.toEqual(
        editorialRig(activity, 7, 30),
      );
      expect(editorialRig(activity, 7, 30)).toEqual(
        editorialRig(activity, 7, 30),
      );
    });
  for (const scene of scenes)
    it(`renders ${scene.id} in both orientations`, () => {
      const input = IllustratedCompositionV1Schema.parse(scene.props);
      for (const format of [
        { width: 1920, height: 1080, fps: 30 },
        { width: 1080, height: 1920, fps: 30 },
      ] as const) {
        const render = (frame: number) =>
          renderToStaticMarkup(
            createElement(IllustratedCompositionVisualV1, {
              input,
              theme: essayTheme,
              format,
              frame,
            }),
          );
        expect(render(0)).toContain(
          'data-editorial-motion="directed-editorial-v1"',
        );
        expect(render(7)).not.toContain("NaN");
        expect(render(7)).not.toEqual(render(0));
        expect(render(7)).toEqual(render(7));
      }
    });
});

import { editorialShot } from "./editorial-shot-v1.ts";
it("directs establishing, insert and reaction shots", () => {
  expect(editorialShot("phone", 0, 30, false, false).kind).toBe("establishing");
  expect(editorialShot("phone", 90, 30, false, false).kind).toBe("insert");
  expect(editorialShot("phone", 200, 30, true, false).kind).toBe("reaction");
});
