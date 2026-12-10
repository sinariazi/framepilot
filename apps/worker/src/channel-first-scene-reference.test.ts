import { describe, expect, it } from "vitest";
import { CHANNEL_EDITORIAL_DIRECTOR_VERSION } from "@framepilot/ai";
import {
  readFirstSceneAuthorization,
  retainedFirstSceneReservation,
} from "./channel-first-scene-reference.ts";

const expected = {
  preparationSha256: "a".repeat(64),
  reconciliationSha256: "b".repeat(64),
  priorEvidenceSha256: "c".repeat(64),
  narrationReceiptSha256: "d".repeat(64),
};
const grant = () => ({
  ...expected,
  purpose: "fp060-first-scene-reference-v1",
  directorVersion: CHANNEL_EDITORIAL_DIRECTOR_VERSION,
  operatorApproved: true,
  firstSceneCumulativeBudgetNanoUsd: 1_732_192_000,
  selection: {
    model: "openai/gpt-5.2",
    upstream: "gateway-default",
    provider: "vercel-ai-gateway",
    authorized: true,
    budgetNanoUsd: 700_000_000,
    rates: {
      inputNanoUsd: 1750,
      outputNanoUsd: 14000,
      verifiedDate: new Date().toISOString().slice(0, 10),
    },
  },
});

describe("first-scene-only reference grant", () => {
  it("counts both previous reservations and funds a complete reviewed repair", () => {
    const selection = readFirstSceneAuthorization(grant(), expected);
    expect(retainedFirstSceneReservation).toBe(1_032_192_000);
    expect(retainedFirstSceneReservation + selection.budgetNanoUsd).toBe(
      1_732_192_000,
    );
  });

  it("rejects prior-budget reset, changed source, changed model and missing consent", () => {
    for (const patch of [
      { purpose: "fp060-replacement-reference-v1" },
      { operatorApproved: false },
      { priorEvidenceSha256: "e".repeat(64) },
      { narrationReceiptSha256: "e".repeat(64) },
      { firstSceneCumulativeBudgetNanoUsd: 700_000_000 },
      { selection: { ...grant().selection, model: "openai/gpt-5-mini" } },
    ])
      expect(() =>
        readFirstSceneAuthorization({ ...grant(), ...patch }, expected),
      ).toThrow();
  });

  it("rejects the old three-request ceiling and additional allocation", () => {
    for (const budgetNanoUsd of [520_000_000, 700_000_001])
      expect(() =>
        readFirstSceneAuthorization(
          {
            ...grant(),
            firstSceneCumulativeBudgetNanoUsd:
              retainedFirstSceneReservation + budgetNanoUsd,
            selection: { ...grant().selection, budgetNanoUsd },
          },
          expected,
        ),
      ).toThrow();
  });
});
