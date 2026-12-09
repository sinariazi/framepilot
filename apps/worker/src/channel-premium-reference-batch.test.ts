import { describe, expect, it } from "vitest";
import { validateReferenceBudgets } from "./channel-premium-reference-batch.ts";

const reference = (budgetNanoUsd: number, allocations: number[]) => ({
  budgetNanoUsd,
  scenes: allocations.map((budgetNanoUsd, i) => ({
    sceneId: "scene-" + i,
    narrationReceiptSha256: "a".repeat(64),
    budgetNanoUsd,
  })),
});
describe("premium reference aggregate budget", () => {
  it("accepts fixed scene allocations inside both video and aggregate limits", () => {
    expect(() =>
      validateReferenceBudgets(
        [reference(300, [100, 200]), reference(400, [100, 200])],
        700,
      ),
    ).not.toThrow();
  });
  it("rejects overspending and incomplete or invalid allocations", () => {
    expect(() =>
      validateReferenceBudgets(
        [reference(300, [200, 200]), reference(400, [100])],
        700,
      ),
    ).toThrow("Scene allocations");
    expect(() =>
      validateReferenceBudgets(
        [reference(300, [100]), reference(400, [100])],
        699,
      ),
    ).toThrow("aggregate budget");
    expect(() =>
      validateReferenceBudgets(
        [reference(300, [0]), reference(400, [100])],
        700,
      ),
    ).toThrow("Invalid scene budget");
    expect(() =>
      validateReferenceBudgets([reference(300, [100])], 700),
    ).toThrow("two-reference");
  });
});
