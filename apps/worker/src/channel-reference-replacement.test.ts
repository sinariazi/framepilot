import { describe, expect, it } from "vitest";
import { CHANNEL_EDITORIAL_DIRECTOR_VERSION } from "@framepilot/ai";
import {
  failedReference,
  readReplacementReferenceAuthorization,
} from "./channel-reference-replacement.ts";

const expected = {
  preparationSha256: "a".repeat(64),
  reconciliationSha256: "b".repeat(64),
  priorEvidenceSha256: "c".repeat(64),
};
const grant = () => ({
  ...expected,
  purpose: "fp060-replacement-reference-v1",
  operatorApproved: true,
  directorVersion: CHANNEL_EDITORIAL_DIRECTOR_VERSION,
  selection: {
    model: "openai/gpt-5.2",
    provider: "vercel-ai-gateway",
    upstream: "gateway-default",
    authorized: true,
    budgetNanoUsd: 700_000_000,
    rates: {
      inputNanoUsd: 1750,
      outputNanoUsd: 14000,
      verifiedDate: new Date().toISOString().slice(0, 10),
    },
  },
  sceneBudgetsNanoUsd: [
    [520_000_000, 520_000_000, 520_000_000],
    [700_000_000, 700_000_000, 700_000_000],
  ],
  aggregateBudgetNanoUsd: 3_660_000_000,
  firstSceneCumulativeBudgetNanoUsd: 1_036_096_000,
});

describe("one-shot settled reference replacement grant", () => {
  it("counts the full failed reservation against the original aggregate and video ceilings", () => {
    const next = readReplacementReferenceAuthorization(grant(), expected);
    expect(next.videoBudgetsNanoUsd).toEqual([1_560_000_000, 2_100_000_000]);
    expect(next.aggregateBudgetNanoUsd + failedReference.reservedNanoUsd).toBe(
      4_176_096_000,
    );
  });

  it("rejects a reset, changed evidence, model switch and missing consent", () => {
    for (const patch of [
      { purpose: "fp060-reusable-reference-v1" },
      { operatorApproved: false },
      { priorEvidenceSha256: "d".repeat(64) },
      { directorVersion: "channel-editorial-director-1.6.0" },
      { aggregateBudgetNanoUsd: 4_200_000_000 },
      { firstSceneCumulativeBudgetNanoUsd: 520_000_000 },
      { selection: { ...grant().selection, model: "openai/gpt-5-mini" } },
    ])
      expect(() =>
        readReplacementReferenceAuthorization(
          { ...grant(), ...patch },
          expected,
        ),
      ).toThrow();
  });

  it("rejects video overspend even when the aggregate fits", () => {
    expect(() =>
      readReplacementReferenceAuthorization(
        {
          ...grant(),
          sceneBudgetsNanoUsd: [
            [700_000_000, 520_000_000, 520_000_000],
            [520_000_000, 520_000_000, 520_000_000],
          ],
          aggregateBudgetNanoUsd: 3_300_000_000,
          firstSceneCumulativeBudgetNanoUsd: 1_216_096_000,
        },
        expected,
      ),
    ).toThrow("Cumulative reference budget exceeded");
  });

  it("rejects allocations unable to fund proposal and review", () => {
    expect(() =>
      readReplacementReferenceAuthorization(
        {
          ...grant(),
          sceneBudgetsNanoUsd: [
            [300_000_000, 520_000_000, 520_000_000],
            [700_000_000, 700_000_000, 700_000_000],
          ],
          aggregateBudgetNanoUsd: 3_440_000_000,
          firstSceneCumulativeBudgetNanoUsd: 816_096_000,
        },
        expected,
      ),
    ).toThrow("both proposal and review");
  });
});
