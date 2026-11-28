import { describe, expect, it } from "vitest";
import { canRetry } from "./workflow.ts";
describe("workflow stage policy", () => {
  it("allows new or terminal unsuccessful stages", () => {
    for (const value of [null, "failed", "cancelled"])
      expect(canRetry(value)).toBe(true);
  });
  it("rejects active or completed stage submissions", () => {
    for (const value of ["queued", "running", "completed"])
      expect(canRetry(value)).toBe(false);
  });
});
