import { describe, expect, it } from "vitest";
import { IllustratedCompositionV1Schema } from "@framepilot/schemas";
import {
  compileEditorialDecision,
  editorialQualityWarnings,
  eligibleEditorialScene,
  narrationSegments,
  resolveEditorialEvidence,
} from "./editorial-semantic-planning.ts";
const props = IllustratedCompositionV1Schema.parse({
  version: 1,
  packVersion: 1,
  title: "reading-left",
  layout: "character-story",
  storybook: {
    version: 1,
    setting: "garden",
    composition: "solo",
    artworkStyle: "rough-illustration-v1",
  },
  objects: [
    {
      id: "alex",
      kind: "person",
      label: "Alex",
      appearance: { kind: "person", expression: "neutral", pose: "neutral" },
    },
  ],
  relationships: [],
  authoredCharacterActions: {
    version: 1,
    actions: [
      {
        id: "action-10",
        objectId: "alex",
        phrase: "thinking stops producing useful information",
        expression: "determined",
        pose: "neutral",
      },
    ],
  },
});
const narration =
  "Alex reads a book before thinking stops producing useful information.";
const decision = {
  action: "reading",
  environment: "study",
  facing: "left",
  camera: "wide",
  lighting: "day",
  evidence: "reads a book",
};
describe("semantic editorial compiler", () => {
  it("compiles a supported interaction without changing actors or anchors", () => {
    const result = compileEditorialDecision(props, narration, decision);
    expect(
      result.storybook?.direction?.compositionPlan?.performance?.interaction,
    ).toBe("reading");
    expect(result.objects).toEqual(props.objects);
    expect(result.authoredCharacterActions).toEqual(
      props.authoredCharacterActions,
    );
    expect(eligibleEditorialScene(result)).toBe(false);
  });
  it("rejects unsupported combinations and fabricated evidence", () => {
    expect(() =>
      compileEditorialDecision(props, narration, {
        ...decision,
        environment: "garden",
      }),
    ).toThrow();
    expect(() =>
      compileEditorialDecision(props, narration, {
        ...decision,
        evidence: "invented",
      }),
    ).toThrow();
    expect(() =>
      compileEditorialDecision(props, narration, {
        ...decision,
        action: "sleep",
      }),
    ).toThrow();
  });
});

it("resolves evidence IDs to exact source text and rejects unknown IDs", () => {
  const { evidence, ...rest } = decision;
  expect(narration.includes(evidence)).toBe(true);
  const text = "First sentence. Second sentence!";
  expect(narrationSegments(text).map((s) => s.text)).toEqual([
    "First sentence.",
    "Second sentence!",
  ]);
  expect(
    resolveEditorialEvidence(text, { ...rest, evidenceId: 2 }).evidence,
  ).toBe("Second sentence!");
  expect(() =>
    resolveEditorialEvidence(text, { ...rest, evidenceId: 3 }),
  ).toThrow();
  expect(
    narrationSegments("a".repeat(400)).every((s) => s.text.length <= 160),
  ).toBe(true);
});

it("flags repeated staging and explicit night evidence without granting approval", () => {
  const d = resolveEditorialEvidence("At midnight.", {
    action: "reflect",
    environment: "study",
    facing: "front",
    camera: "medium",
    lighting: "day",
    evidenceId: 1,
  });
  const warnings = editorialQualityWarnings(
    [1, 2, 3].map((i) => ({ sceneId: String(i), decision: d })),
  );
  expect(warnings).toContainEqual({ sceneId: "3", code: "REPEATED_STAGING" });
  expect(warnings).toContainEqual({
    sceneId: "1",
    code: "POSSIBLE_LIGHTING_MISMATCH",
  });
  expect(editorialQualityWarnings([{ sceneId: "preserved" }])).toEqual([]);
});

import type { EditorialDecision } from "./editorial-semantic-planning.ts";
it("detects the retained documentary defects without inference", () => {
  const scenes = [
    {
      id: "scene-01",
      estimatedDurationSec: 12,
      narration:
        "At eleven forty, Alex is ready for bed. Then a message arrives from a friend: can we talk tomorrow? Suddenly, sleep has become an optional feature.",
      type: "illustrated-composition",
      props: {
        version: 1,
        packVersion: 1,
        title: "The late-night question",
        layout: "character-story",
        storybook: {
          version: 1,
          artworkStyle: "rough-illustration-v1",
          direction: {
            version: 1,
            heading: "none",
            framing: "wide",
            editorial: true,
            motionStyle: "directed-editorial-v1",
            finish: "layered-editorial",
            distinctCast: true,
            compositionPlan: {
              environment: "bedroom",
              lighting: "night",
              coordinated: true,
              activeActorId: "alex",
              performance: {
                facing: "three-quarter-right",
                posture: "reaching",
                camera: "wide",
                interaction: "phone",
              },
              activity: "resting",
              cast: [{ id: "alex", anatomy: "slender", glasses: false }],
              objects: [],
            },
            shot: "thoughts",
            cutActionId: "action-01",
          },
          setting: "night",
          composition: "solo",
        },
        authoredCharacterActions: {
          version: 1,
          actions: [
            {
              id: "action-01",
              objectId: "alex",
              phrase: "sleep has become",
              expression: "confused",
              pose: "thinking",
            },
          ],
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
      },
    },
    {
      id: "scene-02",
      estimatedDurationSec: 12,
      narration:
        "There is only one fact here: a conversation is planned for tomorrow. Everything else is a prediction. Yet Alex treats each prediction like evidence in a courtroom.",
      type: "illustrated-composition",
      props: {
        version: 1,
        packVersion: 1,
        title: "A theory is not a fact",
        layout: "character-story",
        storybook: {
          version: 1,
          artworkStyle: "rough-illustration-v1",
          direction: {
            version: 1,
            heading: "none",
            framing: "medium",
            editorial: true,
            motionStyle: "directed-editorial-v1",
            finish: "layered-editorial",
            distinctCast: true,
            compositionPlan: {
              environment: "courtroom",
              lighting: "day",
              coordinated: true,
              activeActorId: "alex",
              performance: {
                facing: "front",
                posture: "standing",
                camera: "medium",
              },
              activity: "thinking",
              cast: [{ id: "alex", anatomy: "slender", glasses: false }],
              objects: [],
            },
            shot: "thoughts",
            cutActionId: "action-02",
          },
          setting: "room",
          composition: "solo",
        },
        authoredCharacterActions: {
          version: 1,
          actions: [
            {
              id: "action-02",
              objectId: "alex",
              phrase: "Everything else is a prediction",
              expression: "confused",
              pose: "thinking",
            },
          ],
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
      },
    },
    {
      id: "scene-03",
      estimatedDurationSec: 13,
      narration:
        "Meanwhile, Sam is making dinner. The message was about choosing a restaurant for the weekend. Alex has invented a crisis while Sam is trying not to burn the onions.",
      type: "illustrated-composition",
      props: {
        version: 1,
        packVersion: 1,
        title: "The ordinary explanation",
        layout: "character-story",
        storybook: {
          version: 1,
          artworkStyle: "rough-illustration-v1",
          setting: "room",
          composition: "conversation",
        },
        authoredCharacterActions: {
          version: 1,
          actions: [
            {
              id: "action-03",
              objectId: "alex",
              phrase: "making dinner",
              expression: "neutral",
              pose: "neutral",
            },
          ],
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
              expression: "neutral",
              pose: "neutral",
            },
          },
        ],
        relationships: [{ from: "alex", to: "sam" }],
      },
    },
    {
      id: "scene-04",
      estimatedDurationSec: 13,
      narration:
        "A quick mind can produce several plausible explanations before breakfast. That is useful when solving a difficult problem. It becomes less useful when none of those explanations can be checked.",
      type: "illustrated-composition",
      props: {
        version: 1,
        packVersion: 1,
        title: "The cleverness trap",
        layout: "character-story",
        storybook: {
          version: 1,
          artworkStyle: "rough-illustration-v1",
          direction: {
            version: 1,
            heading: "none",
            framing: "medium",
            editorial: true,
            motionStyle: "directed-editorial-v1",
            finish: "layered-editorial",
            distinctCast: true,
            compositionPlan: {
              environment: "courtroom",
              lighting: "day",
              coordinated: true,
              activeActorId: "alex",
              performance: {
                facing: "front",
                posture: "standing",
                camera: "medium",
              },
              activity: "thinking",
              cast: [{ id: "alex", anatomy: "slender", glasses: false }],
              objects: [],
            },
            shot: "thoughts",
            cutActionId: "action-04",
          },
          setting: "room",
          composition: "solo",
        },
        authoredCharacterActions: {
          version: 1,
          actions: [
            {
              id: "action-04",
              objectId: "alex",
              phrase: "none of those explanations",
              expression: "confused",
              pose: "thinking",
            },
          ],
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
      },
    },
    {
      id: "scene-05",
      estimatedDurationSec: 12,
      narration:
        "Thinking can briefly make uncertainty feel manageable. But when the answer remains unavailable, another doubt appears. The relief loop starts again, and the mind mistakes repetition for progress.",
      type: "illustrated-composition",
      props: {
        version: 1,
        packVersion: 1,
        title: "The relief loop",
        layout: "character-story",
        storybook: {
          version: 1,
          artworkStyle: "rough-illustration-v1",
          direction: {
            version: 1,
            heading: "none",
            framing: "medium",
            editorial: true,
            motionStyle: "directed-editorial-v1",
            finish: "layered-editorial",
            distinctCast: true,
            compositionPlan: {
              environment: "courtroom",
              lighting: "day",
              coordinated: true,
              activeActorId: "alex",
              performance: {
                facing: "front",
                posture: "standing",
                camera: "medium",
              },
              activity: "thinking",
              cast: [{ id: "alex", anatomy: "slender", glasses: false }],
              objects: [],
            },
            shot: "thoughts",
            cutActionId: "action-05",
          },
          setting: "room",
          composition: "solo",
        },
        authoredCharacterActions: {
          version: 1,
          actions: [
            {
              id: "action-05",
              objectId: "alex",
              phrase: "The relief loop",
              expression: "confused",
              pose: "thinking",
            },
          ],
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
      },
    },
    {
      id: "scene-06",
      estimatedDurationSec: 12,
      narration:
        "By midnight, Alex has drafted three replies and sent none. The real task has not changed. The only measurable achievement is losing another hour of sleep.",
      type: "illustrated-composition",
      props: {
        version: 1,
        packVersion: 1,
        title: "The cost",
        layout: "character-story",
        storybook: {
          version: 1,
          artworkStyle: "rough-illustration-v1",
          direction: {
            version: 1,
            heading: "none",
            framing: "wide",
            editorial: true,
            motionStyle: "directed-editorial-v1",
            finish: "layered-editorial",
            distinctCast: true,
            compositionPlan: {
              environment: "study",
              lighting: "day",
              coordinated: true,
              activeActorId: "alex",
              performance: {
                facing: "three-quarter-right",
                posture: "reaching",
                camera: "wide",
                interaction: "typing",
              },
              activity: "resting",
              cast: [{ id: "alex", anatomy: "slender", glasses: false }],
              objects: [],
            },
            shot: "thoughts",
            cutActionId: "action-06",
          },
          setting: "room",
          composition: "solo",
        },
        authoredCharacterActions: {
          version: 1,
          actions: [
            {
              id: "action-06",
              objectId: "alex",
              phrase: "losing another hour",
              expression: "sad",
              pose: "neutral",
            },
          ],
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
      },
    },
    {
      id: "scene-07",
      estimatedDurationSec: 14,
      narration:
        "Instead of asking what might happen, ask whether there is anything useful you can do right now. If the answer is yes, take one small step. If not, set it aside.",
      type: "illustrated-composition",
      props: {
        version: 1,
        packVersion: 1,
        title: "A different question",
        layout: "character-story",
        storybook: {
          version: 1,
          artworkStyle: "rough-illustration-v1",
          direction: {
            version: 1,
            heading: "none",
            framing: "wide",
            editorial: true,
            motionStyle: "directed-editorial-v1",
            finish: "layered-editorial",
            distinctCast: true,
            compositionPlan: {
              environment: "study",
              lighting: "day",
              coordinated: true,
              activeActorId: "alex",
              performance: {
                facing: "three-quarter-right",
                posture: "reaching",
                camera: "wide",
                interaction: "typing",
              },
              activity: "resting",
              cast: [{ id: "alex", anatomy: "slender", glasses: false }],
              objects: [],
            },
            shot: "thoughts",
            cutActionId: "action-07",
          },
          setting: "room",
          composition: "solo",
        },
        authoredCharacterActions: {
          version: 1,
          actions: [
            {
              id: "action-07",
              objectId: "alex",
              phrase: "anything useful you can do",
              expression: "determined",
              pose: "neutral",
            },
          ],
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
      },
    },
    {
      id: "scene-08",
      estimatedDurationSec: 14,
      narration:
        "A prediction is not a verdict. Write down what you expect, then compare it with what actually happens. An observation can correct a theory in a way that another theory cannot.",
      type: "illustrated-composition",
      props: {
        version: 1,
        packVersion: 1,
        title: "Test the prediction",
        layout: "character-story",
        storybook: {
          version: 1,
          artworkStyle: "rough-illustration-v1",
          direction: {
            version: 1,
            heading: "none",
            framing: "wide",
            editorial: true,
            motionStyle: "directed-editorial-v1",
            finish: "layered-editorial",
            distinctCast: true,
            compositionPlan: {
              environment: "study",
              lighting: "day",
              coordinated: true,
              activeActorId: "alex",
              performance: {
                facing: "three-quarter-right",
                posture: "reaching",
                camera: "wide",
                interaction: "writing",
              },
              activity: "resting",
              cast: [{ id: "alex", anatomy: "slender", glasses: false }],
              objects: [],
            },
            shot: "thoughts",
            cutActionId: "action-08",
          },
          setting: "room",
          composition: "solo",
        },
        authoredCharacterActions: {
          version: 1,
          actions: [
            {
              id: "action-08",
              objectId: "alex",
              phrase: "compare it with what actually happens",
              expression: "determined",
              pose: "neutral",
            },
          ],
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
      },
    },
    {
      id: "scene-09",
      estimatedDurationSec: 12,
      narration:
        "The next morning, Sam finally explains the message. There is no crisis. Alex has spent hours preparing for a conversation that exists only in his imagination.",
      type: "illustrated-composition",
      props: {
        version: 1,
        packVersion: 1,
        title: "The next morning",
        layout: "character-story",
        storybook: {
          version: 1,
          artworkStyle: "rough-illustration-v1",
          direction: {
            version: 1,
            heading: "none",
            framing: "medium",
            editorial: true,
            motionStyle: "directed-editorial-v1",
            finish: "layered-editorial",
            distinctCast: true,
            compositionPlan: {
              environment: "study",
              lighting: "day",
              coordinated: true,
              activeActorId: "alex",
              performance: {
                facing: "front",
                posture: "standing",
                camera: "medium",
              },
              activity: "thinking",
              cast: [{ id: "alex", anatomy: "slender", glasses: false }],
              objects: [],
            },
            shot: "thoughts",
            cutActionId: "action-09",
          },
          setting: "room",
          composition: "solo",
        },
        authoredCharacterActions: {
          version: 1,
          actions: [
            {
              id: "action-09",
              objectId: "alex",
              phrase: "There is no crisis",
              expression: "happy",
              pose: "neutral",
            },
          ],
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
      },
    },
    {
      id: "scene-10",
      estimatedDurationSec: 14,
      narration:
        "The goal is not to stop thinking. It is to notice when thinking stops producing useful information. Take a walk, return to the task, or decide when you will revisit the question.",
      type: "illustrated-composition",
      props: {
        version: 1,
        packVersion: 1,
        title: "The practical habit",
        layout: "character-story",
        storybook: {
          version: 1,
          artworkStyle: "rough-illustration-v1",
          direction: {
            version: 1,
            heading: "none",
            framing: "medium",
            editorial: true,
            motionStyle: "directed-editorial-v1",
            finish: "layered-editorial",
            distinctCast: true,
            compositionPlan: {
              environment: "garden",
              lighting: "day",
              coordinated: true,
              activeActorId: "alex",
              performance: {
                facing: "three-quarter-right",
                posture: "standing",
                camera: "tracking",
              },
              activity: "walking",
              cast: [{ id: "alex", anatomy: "slender", glasses: false }],
              objects: [],
            },
            shot: "walk",
            cutActionId: "action-10",
          },
          setting: "garden",
          composition: "solo",
        },
        authoredCharacterActions: {
          version: 1,
          actions: [
            {
              id: "action-10",
              objectId: "alex",
              phrase: "thinking stops producing useful information",
              expression: "determined",
              pose: "neutral",
            },
          ],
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
      },
    },
    {
      id: "scene-11",
      estimatedDurationSec: 13,
      narration:
        "Intelligence helps us imagine possibilities. Wisdom also means knowing which possibilities deserve our attention. Sometimes the most productive thing you can do with an unanswered question is leave it unanswered.",
      type: "illustrated-composition",
      props: {
        version: 1,
        packVersion: 1,
        title: "The ending",
        layout: "character-story",
        storybook: {
          version: 1,
          artworkStyle: "rough-illustration-v1",
          direction: {
            version: 1,
            heading: "none",
            framing: "medium",
            editorial: true,
            motionStyle: "directed-editorial-v1",
            finish: "layered-editorial",
            distinctCast: true,
            compositionPlan: {
              environment: "study",
              lighting: "day",
              coordinated: true,
              activeActorId: "alex",
              performance: {
                facing: "front",
                posture: "standing",
                camera: "medium",
              },
              activity: "thinking",
              cast: [{ id: "alex", anatomy: "slender", glasses: false }],
              objects: [],
            },
            shot: "thoughts",
            cutActionId: "action-11",
          },
          setting: "room",
          composition: "solo",
        },
        authoredCharacterActions: {
          version: 1,
          actions: [
            {
              id: "action-11",
              objectId: "alex",
              phrase: "leave it unanswered",
              expression: "happy",
              pose: "neutral",
            },
          ],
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
      },
    },
  ];
  const decisions = [
    {
      sceneId: "scene-01",
      decision: {
        action: "phone",
        environment: "bedroom",
        facing: "three-quarter-right",
        camera: "wide",
        lighting: "night",
        evidence: "Suddenly, sleep has become an optional feature.",
      },
    },
    {
      sceneId: "scene-02",
      decision: {
        action: "reflect",
        environment: "courtroom",
        facing: "front",
        camera: "medium",
        lighting: "day",
        evidence:
          "Yet Alex treats each prediction like evidence in a courtroom.",
      },
    },
    { sceneId: "scene-03" },
    {
      sceneId: "scene-04",
      decision: {
        action: "reflect",
        environment: "courtroom",
        facing: "front",
        camera: "medium",
        lighting: "day",
        evidence: "That is useful when solving a difficult problem.",
      },
    },
    {
      sceneId: "scene-05",
      decision: {
        action: "reflect",
        environment: "courtroom",
        facing: "front",
        camera: "medium",
        lighting: "day",
        evidence:
          "But when the answer remains unavailable, another doubt appears.",
      },
    },
    {
      sceneId: "scene-06",
      decision: {
        action: "typing",
        environment: "study",
        facing: "three-quarter-right",
        camera: "wide",
        lighting: "day",
        evidence: "By midnight, Alex has drafted three replies and sent none.",
      },
    },
    {
      sceneId: "scene-07",
      decision: {
        action: "typing",
        environment: "study",
        facing: "three-quarter-right",
        camera: "wide",
        lighting: "day",
        evidence: "If not, set it aside.",
      },
    },
    {
      sceneId: "scene-08",
      decision: {
        action: "writing",
        environment: "study",
        facing: "three-quarter-right",
        camera: "wide",
        lighting: "day",
        evidence:
          "Write down what you expect, then compare it with what actually happens.",
      },
    },
    {
      sceneId: "scene-09",
      decision: {
        action: "reflect",
        environment: "study",
        facing: "front",
        camera: "medium",
        lighting: "day",
        evidence:
          "Alex has spent hours preparing for a conversation that exists only in his imagination.",
      },
    },
    {
      sceneId: "scene-10",
      decision: {
        action: "walk",
        environment: "garden",
        facing: "three-quarter-right",
        camera: "tracking",
        lighting: "day",
        evidence:
          "Take a walk, return to the task, or decide when you will revisit the question.",
      },
    },
    {
      sceneId: "scene-11",
      decision: {
        action: "reflect",
        environment: "study",
        facing: "front",
        camera: "medium",
        lighting: "day",
        evidence:
          "Wisdom also means knowing which possibilities deserve our attention.",
      },
    },
  ] as { sceneId: string; decision?: EditorialDecision }[];
  const warnings = editorialQualityWarnings(decisions, scenes);
  for (const [sceneId, code] of [
    ["scene-03", "POSSIBLE_ACTOR_MISMATCH"],
    ["scene-05", "REPEATED_STAGING"],
    ["scene-05", "RECURRING_STAGING"],
    ["scene-06", "POSSIBLE_LIGHTING_MISMATCH"],
    ["scene-07", "REPEATED_STAGING"],
    ["scene-07", "POSSIBLE_UNSUPPORTED_ACTION"],
    ["scene-09", "POSSIBLE_MISSING_PARTICIPANT"],
  ]) {
    expect(warnings).toContainEqual({ sceneId, code });
  }
});
