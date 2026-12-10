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
        model: "openai/gpt-5.2",
        provider: "vercel-ai-gateway",
        upstream: "gateway-default",
        authorized: true,
        budgetNanoUsd: 344_064_000,
        rates: {
          inputNanoUsd: 1750,
          outputNanoUsd: 14000,
          verifiedDate: new Date().toISOString().slice(0, 10),
        },
      },
      videoBudgetNanoUsd: 1_032_192_000,
      aggregateBudgetNanoUsd: 2_064_384_000,
    };
    expect(readReferenceAuthorization(grant, expected).selection.model).toBe(
      "openai/gpt-5.2",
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
        { ...grant, aggregateBudgetNanoUsd: 1_500_000_000 },
        expected,
      ),
    ).toThrow("aggregate budget");
    expect(() =>
      readReferenceAuthorization(
        {
          ...grant,
          selection: { ...grant.selection, budgetNanoUsd: 344_063_999 },
        },
        expected,
      ),
    ).toThrow("both proposal and review");
    for (const [model, upstream] of [
      ["openai/gpt-6.2-sol", "openai"],
      ["deepseek/deepseek-v3.2-thinking", "deepinfra"],
    ]) {
      expect(() =>
        readReferenceAuthorization(
          { ...grant, selection: { ...grant.selection, model, upstream } },
          expected,
        ),
      ).toThrow();
    }
    for (const verifiedDate of ["2026-02-31", "2000-01-01", "2099-01-01"]) {
      expect(() =>
        readReferenceAuthorization(
          {
            ...grant,
            selection: {
              ...grant.selection,
              rates: { ...grant.selection.rates, verifiedDate },
            },
          },
          expected,
        ),
      ).toThrow(/prices must be explicitly verified/i);
    }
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
