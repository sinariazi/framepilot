import { describe, expect, it } from "vitest";
import { addCaption, removeCaption, splitCaption } from "./caption-operations";
const cues = [
  { id: "cue-1", startMs: 0, endMs: 4000, text: "One two three four" },
];
describe("caption editing operations", () => {
  it("inserts into available audio space without overlap", () => {
    expect(addCaption(cues, 6000, 30)).toEqual([
      ...cues,
      { id: "manual-cue-1", startMs: 4000, endMs: 6000, text: "" },
    ]);
    expect(addCaption(cues, 4000, 30)).toBeUndefined();
  });
  it("uses an earlier gap and avoids duplicate IDs", () => {
    expect(
      addCaption(
        [{ ...cues[0]!, id: "manual-cue-1", startMs: 1000 }],
        4000,
        30,
      )?.[0],
    ).toEqual({ id: "manual-cue-2", startMs: 0, endMs: 1000, text: "" });
  });
  it("splits text and duration without mutating input", () => {
    const result = splitCaption(cues, 0, 30);
    expect(result).toEqual([
      { ...cues[0], text: "One two", endMs: 2000 },
      { ...cues[0], id: "manual-cue-1", text: "three four", startMs: 2000 },
    ]);
    expect(cues[0]?.text).toBe("One two three four");
  });
  it("rejects unsplittable cues", () => {
    expect(splitCaption([{ ...cues[0]!, text: "One" }], 0, 30)).toBeUndefined();
    expect(splitCaption([{ ...cues[0]!, endMs: 10 }], 0, 30)).toBeUndefined();
  });
  it("deletes a cue but retains at least one", () => {
    expect(removeCaption(cues, 0)).toBeUndefined();
    const split = splitCaption(cues, 0, 30)!;
    expect(removeCaption(split, 1)).toEqual([split[0]]);
  });
});
