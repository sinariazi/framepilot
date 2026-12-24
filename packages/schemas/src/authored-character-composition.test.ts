import { describe, expect, it } from "vitest";
import { IllustratedCompositionV1Schema } from "./illustrated-composition.ts";

const composition = {
  version: 1,
  packVersion: 1,
  title: "Thinking",
  layout: "character-story",
  storybook: {
    version: 1,
    setting: "paper",
    composition: "solo",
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
};

const action = {
  id: "reaction-1",
  objectId: "alex",
  phrase: "You already know the answer.",
  expression: "confused",
  pose: "thinking",
};

function withAction(value = action) {
  return {
    ...composition,
    authoredCharacterActions: {
      version: 1,
      actions: [value],
    },
  };
}

describe("authored illustrated composition", () => {
  it("preserves historical compositions without authored actions", () => {
    const result = IllustratedCompositionV1Schema.parse(composition);
    expect(result).toEqual(composition);
  });

  it("preserves explicitly authored character actions", () => {
    const result = IllustratedCompositionV1Schema.parse(withAction());
    expect(result.authoredCharacterActions?.actions).toEqual([action]);
  });

  it("rejects unknown character identities", () => {
    expect(
      IllustratedCompositionV1Schema.safeParse(
        withAction({ ...action, objectId: "unknown" }),
      ).success,
    ).toBe(false);
  });

  it("rejects actions targeting non-character objects", () => {
    expect(
      IllustratedCompositionV1Schema.safeParse({
        ...withAction({ ...action, objectId: "brain" }),
        storybook: {
          version: 1,
          setting: "paper",
          composition: "reflection",
        },
        objects: [
          ...composition.objects,
          { id: "brain", kind: "brain", label: "Brain" },
        ],
        relationships: [{ from: "alex", to: "brain" }],
      }).success,
    ).toBe(false);
  });

  it("rejects authored actions outside storybook compositions", () => {
    expect(
      IllustratedCompositionV1Schema.safeParse({
        ...withAction(),
        storybook: undefined,
        objects: [
          ...composition.objects,
          { id: "brain", kind: "brain", label: "Brain" },
        ],
        relationships: [{ from: "alex", to: "brain" }],
      }).success,
    ).toBe(false);
  });
});
