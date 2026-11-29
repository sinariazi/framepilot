import { describe, expect, it } from "vitest";
import { CaptionEditRequestSchema } from "./caption-edit.ts";

describe("caption edit requests", () => {
  const edit = {
    expectedManifestId: "manifest-1",
    sceneId: "scene-1",
    captions: [
      { id: "cue-1", startMs: 0, endMs: 1000, text: "Corrected caption." },
    ],
  };
  it("requires a snapshot identity and valid nonempty cues", () => {
    expect(CaptionEditRequestSchema.parse(edit)).toEqual(edit);
    expect(
      CaptionEditRequestSchema.safeParse({
        ...edit,
        expectedManifestId: "../x",
      }).success,
    ).toBe(false);
    expect(
      CaptionEditRequestSchema.safeParse({ ...edit, captions: [] }).success,
    ).toBe(false);
    expect(
      CaptionEditRequestSchema.safeParse({
        ...edit,
        captions: [{ ...edit.captions[0], endMs: 0 }],
      }).success,
    ).toBe(false);
    expect(
      CaptionEditRequestSchema.safeParse({ ...edit, audioAssetId: "injected" })
        .success,
    ).toBe(false);
  });
});
