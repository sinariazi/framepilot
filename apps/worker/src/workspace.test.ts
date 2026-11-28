import { describe, expect, it } from "vitest";

describe("worker workspace", () => {
  it("runs the TypeScript test harness", () => {
    expect(["studio", "worker"]).toContain("worker");
  });
});
