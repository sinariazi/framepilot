import { describe, expect, it } from "vitest";
import { AuthoredCharacterActionsV1Schema } from "./authored-character-actions.ts";
import { resolveAuthoredCharacterAnchors } from "./authored-character-anchors.ts";

const captions = [
  {
    id: "caption-1",
    text: "You already know",
    startMs: 0,
    endMs: 1500,
  },
  {
    id: "caption-2",
    text: "the answer.",
    startMs: 1500,
    endMs: 2500,
  },
  {
    id: "caption-3",
    text: "But your brain refuses to stop.",
    startMs: 2500,
    endMs: 5000,
  },
];

function authored(phrase: string) {
  return AuthoredCharacterActionsV1Schema.parse({
    version: 1,
    actions: [
      {
        id: "reaction-1",
        objectId: "alex",
        phrase,
        expression: "confused",
        pose: "thinking",
      },
    ],
  });
}

describe("authored character caption anchors", () => {
  it("resolves phrases spanning measured captions", () => {
    expect(
      resolveAuthoredCharacterAnchors(
        authored("You already know the answer."),
        captions,
      )[0],
    ).toMatchObject({
      objectId: "alex",
      startCaptionId: "caption-1",
      endCaptionId: "caption-2",
    });
  });

  it("normalizes punctuation and capitalization", () => {
    expect(
      resolveAuthoredCharacterAnchors(authored("THE ANSWER!"), captions)[0],
    ).toMatchObject({
      startCaptionId: "caption-2",
      endCaptionId: "caption-2",
    });
  });

  it("rejects missing phrases", () => {
    expect(() =>
      resolveAuthoredCharacterAnchors(
        authored("An unrelated sentence."),
        captions,
      ),
    ).toThrow(/found 0/);
  });

  it("rejects ambiguous repeated phrases", () => {
    expect(() =>
      resolveAuthoredCharacterAnchors(authored("the answer"), [
        ...captions,
        {
          id: "caption-4",
          text: "The answer.",
          startMs: 5000,
          endMs: 6000,
        },
      ]),
    ).toThrow(/found 2/);
  });

  it("rejects partial word matches", () => {
    expect(() =>
      resolveAuthoredCharacterAnchors(authored("brain refuse"), captions),
    ).toThrow(/found 0/);
  });

  it("rejects overlapping measured captions", () => {
    expect(() =>
      resolveAuthoredCharacterAnchors(authored("the answer"), [
        captions[0]!,
        { ...captions[1]!, startMs: 1000 },
      ]),
    ).toThrow(/Invalid measured caption roster/);
  });

  it("rejects duplicate caption identities", () => {
    expect(() =>
      resolveAuthoredCharacterAnchors(authored("the answer"), [
        captions[0]!,
        { ...captions[1]!, id: "caption-1" },
      ]),
    ).toThrow(/Invalid measured caption roster/);
  });

  it("produces deterministic results without modifying inputs", () => {
    const input = authored("the answer");
    const before = JSON.stringify({ input, captions });

    expect(resolveAuthoredCharacterAnchors(input, captions)).toEqual(
      resolveAuthoredCharacterAnchors(input, captions),
    );

    expect(JSON.stringify({ input, captions })).toBe(before);
  });
});
