import { describe, expect, it } from "vitest";
import { CHANNEL_EDITORIAL_DIRECTOR_VERSION } from "@framepilot/ai";
import { validateReferenceBudgets } from "./channel-premium-reference-batch.ts";
import { readReferenceAuthorization } from "./channel-reference-authorization.ts";

const reference = (budgetNanoUsd: number, allocations: number[]) => ({
  budgetNanoUsd,
  scenes: allocations.map((budgetNanoUsd, i) => ({
    sceneId: "scene-" + i,
    narrationReceiptSha256: "a".repeat(64),
    budgetNanoUsd,
  })),
});
describe("premium reference aggregate budget", () => {
  it("only accepts explicit authorization for the exact reusable preparation, model and prior evidence", () => {
    const expected = {
      preparationSha256: "a".repeat(64),
      reconciliationSha256: "b".repeat(64),
      sceneCounts: [3, 3],
    };
    const grant = {
      purpose: "fp060-reusable-reference-v1",
      operatorApproved: true,
      directorVersion: CHANNEL_EDITORIAL_DIRECTOR_VERSION,
      preparationSha256: expected.preparationSha256,
      reconciliationSha256: expected.reconciliationSha256,
      selection: {
        model: "openai/gpt-6.2-sol",
        provider: "vercel-ai-gateway",
        upstream: "openai",
        authorized: true,
        budgetNanoUsd: 200_000_000,
        rates: {
          inputNanoUsd: 2000,
          outputNanoUsd: 10000,
          verifiedDate: "2026-12-09",
        },
      },
      videoBudgetNanoUsd: 600_000_000,
      aggregateBudgetNanoUsd: 1_200_000_000,
    };
    expect(readReferenceAuthorization(grant, expected).selection.model).toBe(
      "openai/gpt-6.2-sol",
    );
    for (const patch of [
      { operatorApproved: false },
      { preparationSha256: "c".repeat(64) },
      { reconciliationSha256: "c".repeat(64) },
      { directorVersion: "old" },
    ])
      expect(() =>
        readReferenceAuthorization({ ...grant, ...patch }, expected),
      ).toThrow("does not match");
    expect(() =>
      readReferenceAuthorization(
        { ...grant, aggregateBudgetNanoUsd: 900_000_000 },
        expected,
      ),
    ).toThrow("aggregate budget");
  });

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
