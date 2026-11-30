import { describe, expect, it } from "vitest";
import {
  narrationBudget,
  narrationRate,
  estimateNarrationSeconds,
} from "./pacing.ts";
describe("narration pacing", () => {
  it("uses a tighter English planning range", () => {
    expect(narrationBudget(30, "en-US")).toEqual({
      targetWords: 60,
      minWords: 48,
      maxWords: 69,
    });
    expect(estimateNarrationSeconds(60, "en")).toBe(30);
  });
  it("uses locale-independent language rates and an explicit fallback", () => {
    expect(narrationBudget(30, "de-AT").targetWords).toBe(55);
    expect(narrationBudget(30, "es").targetWords).toBe(65);
    expect(narrationRate("ja")).toBe(narrationRate("en"));
  });
});
