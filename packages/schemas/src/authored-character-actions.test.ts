import { describe, expect, it } from "vitest";
import { AuthoredCharacterActionsV1Schema } from "./authored-character-actions.ts";

const action = {
  id: "reaction-1",
  objectId: "alex",
  phrase: "You already know the answer.",
  expression: "confused",
  pose: "thinking",
};

describe("authored character actions v1", () => {
  it("accepts bounded authored character reactions", () => {
    expect(
      AuthoredCharacterActionsV1Schema.safeParse({
        version: 1,
        actions: [action],
      }).success,
    ).toBe(true);
  });

  it("rejects duplicate action identities", () => {
    expect(
      AuthoredCharacterActionsV1Schema.safeParse({
        version: 1,
        actions: [action, action],
      }).success,
    ).toBe(false);
  });

  it("rejects unsupported expressions and poses", () => {
    for (const invalid of [
      { ...action, expression: "unknown" },
      { ...action, pose: "arbitrary" },
      { ...action, phrase: " " },
      { ...action, startFrame: 100 },
      { ...action, transform: "arbitrary" },
    ]) {
      expect(
        AuthoredCharacterActionsV1Schema.safeParse({
          version: 1,
          actions: [invalid],
        }).success,
      ).toBe(false);
    }
  });
});
