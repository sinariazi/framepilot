import { describe, expect, it } from "vitest";
import { ACTOR_ARTWORK_ROLES, BUNDLED_ARTWORK_V1 } from "@framepilot/schemas";
import {
  buildAuthoringSelection,
  retainedPresentationQualification,
} from "./channel-authoring-metadata.ts";
import historical from "./composed-artwork-review.json" with { type: "json" };

describe("channel authoring metadata", () => {
  const assets = BUNDLED_ARTWORK_V1.assets;
  it("uses only exact role-eligible pinned assets and discloses missing roles", () => {
    const selection = buildAuthoringSelection({
      bundled: { status: "verified-source", assets },
    });
    expect(selection.summary.contractEligibleCount).toBe(28);
    expect(selection.summary.verifiedEligibleCount).toBe(28);
    expect(selection.eligible.map((asset) => asset.assetId).sort()).toEqual(
      Object.keys(ACTOR_ARTWORK_ROLES).sort(),
    );
    expect(selection.summary.missingRoleCandidates).toContain("user");
    expect(
      selection.byRole.database!.every((asset) =>
        ACTOR_ARTWORK_ROLES[asset.assetId]?.includes("database"),
      ),
    ).toBe(true);
    expect(
      selection.eligible.every(
        (asset) => asset.editorialApproval === "not established",
      ),
    ).toBe(true);
  });
  it("does not promote absent or digest-mismatched inventory", () => {
    const selection = buildAuthoringSelection({
      bundled: {
        status: "verified-source",
        assets: [{ id: "tabler:api", sha256: "wrong" }],
      },
    });
    expect(selection.summary.verifiedEligibleCount).toBe(0);
    expect(selection.byRole.api).toEqual([]);
    expect(
      buildAuthoringSelection({ bundled: { status: "unavailable", assets } })
        .summary.verifiedEligibleCount,
    ).toBe(0);
  });
  it("keeps historical editorial HOLD separate from retained engineering evidence", () => {
    expect(historical.status).toContain("HOLD");
    expect(historical.reviewedSource).not.toBe(
      retainedPresentationQualification.sourceRevision,
    );
    expect(retainedPresentationQualification.editorialApproval).toBe(false);
    expect(retainedPresentationQualification.runtimeActivationVerified).toBe(
      false,
    );
    expect(retainedPresentationQualification.testsPassed).toBe(175);
  });
});
