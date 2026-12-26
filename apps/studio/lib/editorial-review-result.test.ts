import { describe, expect, it } from "vitest";
import { parseEditorialReview } from "./editorial-review-result";
import fixture from "./editorial-draft-fixture.json";
describe("editorial review response", () => {
  const valid = {
    request: fixture,
    decisions: [],
    qualityWarnings: [],
    editorialApproval: false,
    publication: "HOLD",
  };
  it("accepts a review-only draft", () =>
    expect(parseEditorialReview(valid).request.brief.topic).toBe(
      fixture.brief.topic,
    ));
  it("rejects approval or publication claims", () => {
    expect(() =>
      parseEditorialReview({ ...valid, editorialApproval: true }),
    ).toThrow();
    expect(() =>
      parseEditorialReview({ ...valid, publication: "READY" }),
    ).toThrow();
  });
});

import {
  checkProjectTitle,
  reviewExternalDirection,
} from "./editorial-review-result";
import { CreateNativeVideoRequestSchema } from "@framepilot/schemas";
import { readFileSync } from "node:fs";
const full = () =>
  CreateNativeVideoRequestSchema.parse(
    JSON.parse(
      readFileSync(
        "content/the-human-paradox/overthinking-longform-v1/storyboard.json",
        "utf8",
      ),
    ),
  );
it("preserves all selected directions with no planning request", () => {
  const input = full(),
    before = structuredClone(input);
  const review = reviewExternalDirection(input);
  expect(review?.request).toEqual(before);
  expect(review?.decisions).toHaveLength(29);
  expect(
    reviewExternalDirection(CreateNativeVideoRequestSchema.parse(fixture)),
  ).toBeNull();
});
it("rejects a stale spoken anchor", () => {
  const input = full(),
    scene = input.authoredStoryboard!.scenes[0]!;
  if (scene.type !== "illustrated-composition") throw Error();
  scene.props.authoredCharacterActions!.actions[0]!.phrase = "missing phrase";
  expect(() => reviewExternalDirection(input)).toThrow(/scene-01/);
});
it("detects title collisions on later pages and rejects stalled cursors", async () => {
  const list = async (cursor?: string) => ({
    projects: cursor ? [{ title: "Earlier cut" }] : [],
    nextCursor: cursor ? null : "next",
  });
  await expect(checkProjectTitle("Earlier cut", list)).rejects.toThrow(
    /already exists/,
  );
  await expect(checkProjectTitle("Long-form", list)).resolves.toBeUndefined();
  await expect(
    checkProjectTitle("Other", async () => ({
      projects: [],
      nextCursor: "same",
    })),
  ).rejects.toThrow(/pagination/);
});
