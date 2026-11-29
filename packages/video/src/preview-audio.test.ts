import { describe, expect, it } from "vitest";
import { previewNarrationPath, narrationFileName } from "./contracts.ts";
describe("preview audio addressing", () => {
  it("uses the verified local API and keeps renderer staging paths unchanged", () => {
    expect(previewNarrationPath("audio-1")).toBe(
      "/api/v1/assets/audio-1/content",
    );
    expect(narrationFileName("audio-1")).toBe("narration/audio-1.wav");
  });
  it("rejects arbitrary URLs and traversal", () => {
    for (const id of ["../secret", "https://example.com", "a/b", "a?b", ""])
      expect(() => previewNarrationPath(id)).toThrow();
  });
});
