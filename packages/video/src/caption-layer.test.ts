import { describe, expect, it } from "vitest";
import { activeCaption } from "./CaptionLayer.tsx";
const cues = [
  { id: "a", startMs: 0, endMs: 2560, text: "First" },
  { id: "b", startMs: 2560, endMs: 6360, text: "Second" },
];
describe("caption overlay timing", () => {
  it("switches at exclusive frame boundaries", () => {
    expect(activeCaption(cues, 76, 30)?.id).toBe("a");
    expect(activeCaption(cues, 77, 30)?.id).toBe("b");
    expect(activeCaption(cues, 190, 30)?.id).toBe("b");
    expect(activeCaption(cues, 191, 30)).toBeUndefined();
  });
  it("does not show cues in gaps", () => {
    expect(
      activeCaption(
        [{ id: "a", startMs: 1000, endMs: 2000, text: "A" }],
        0,
        30,
      ),
    ).toBeUndefined();
    expect(
      activeCaption(
        [{ id: "a", startMs: 1000, endMs: 2000, text: "A" }],
        30,
        30,
      )?.id,
    ).toBe("a");
  });
});
