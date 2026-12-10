import { describe, expect, it } from "vitest";
import {
  providerReadinessLabels,
  verifiedRateDate,
} from "./provider-readiness";

describe("provider readiness disclosure", () => {
  it("does not describe disabled or unqualified providers as available", () => {
    const labels = providerReadinessLabels({
      localModel: "gemma4:12b",
      hostedEnabled: false,
      modularEnabled: false,
    });
    expect(labels.localEnabled).toBe(true);
    expect(labels.local).toContain("no API charge");
    expect(labels.hosted).toContain("paid / metered");
    expect(labels.hostedStatus).toContain("disabled");
    expect(labels.localDocumentary).toContain("unreliable");
    expect(labels.hostedDocumentary).toContain("unavailable");
  });
  it("does not infer capability from an arbitrary model or enabled flag", () => {
    const labels = providerReadinessLabels({
      localModel: "other:latest",
      hostedEnabled: true,
      modularEnabled: true,
    });
    expect(labels.localEnabled).toBe(false);
    expect(labels.local).not.toContain("other:latest");
    expect(labels.localDocumentary).toContain("not qualified");
    expect(labels.hostedStatus).toContain("checked by the Worker");
    expect(labels.hostedDocumentary).toContain("editorial");
    expect(
      providerReadinessLabels({
        localModel: null,
        hostedEnabled: false,
        modularEnabled: true,
      }).hostedDocumentary,
    ).toContain("unavailable");
  });
  it("requires a real calendar date no more than seven days old", () => {
    const now = new Date("2026-12-08T12:00:00Z");
    for (const date of ["", "2026-02-30", "2026-12-09", "2026-11-30"])
      expect(verifiedRateDate(date, now)).toBe(false);
    for (const date of ["2026-12-01", "2026-12-08"])
      expect(verifiedRateDate(date, now)).toBe(true);
  });
});
