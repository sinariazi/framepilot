import {
  CHANNEL_EDITORIAL_DIRECTOR_VERSION,
  PremiumDirectorSelectionSchema,
  validateGatewayRates,
} from "@framepilot/ai";
import {
  minimumReferenceSceneBudgetNanoUsd,
  validateReferenceBudgets,
} from "./channel-premium-reference-batch.ts";

// An explicit local operator grant. A consumed attempt is never replaced by
// the same grant, and amounts are not inherited from historical pilots.
export function readReferenceAuthorization(
  input: unknown,
  expected: {
    preparationSha256: string;
    reconciliationSha256: string;
    sceneCounts: readonly number[];
  },
) {
  if (!input || typeof input !== "object")
    throw new Error("Explicit reusable reference authorization required.");
  const grant = input as Record<string, unknown>;
  if (
    Object.keys(grant).sort().join(",") !==
      "aggregateBudgetNanoUsd,directorVersion,operatorApproved,preparationSha256,purpose,reconciliationSha256,selection,videoBudgetNanoUsd" ||
    grant.purpose !== "fp060-reusable-reference-v1" ||
    grant.operatorApproved !== true ||
    grant.directorVersion !== CHANNEL_EDITORIAL_DIRECTOR_VERSION ||
    grant.preparationSha256 !== expected.preparationSha256 ||
    grant.reconciliationSha256 !== expected.reconciliationSha256
  )
    throw new Error(
      "Reference authorization does not match the reviewed preparation and reconciliation.",
    );
  const selection = PremiumDirectorSelectionSchema.parse(grant.selection);
  validateGatewayRates(selection.rates);
  if (
    typeof grant.videoBudgetNanoUsd !== "number" ||
    typeof grant.aggregateBudgetNanoUsd !== "number"
  )
    throw new Error(
      "Explicit per-video and aggregate reference limits required.",
    );
  const { videoBudgetNanoUsd, aggregateBudgetNanoUsd } = grant;
  validateReferenceBudgets(
    expected.sceneCounts.map((count) => ({
      budgetNanoUsd: videoBudgetNanoUsd,
      scenes: Array.from({ length: count }, (_, i) => ({
        sceneId: String(i),
        narrationReceiptSha256: expected.preparationSha256,
        budgetNanoUsd: selection.budgetNanoUsd,
      })),
    })),
    aggregateBudgetNanoUsd,
    minimumReferenceSceneBudgetNanoUsd(selection),
  );
  return { selection, videoBudgetNanoUsd, aggregateBudgetNanoUsd };
}
