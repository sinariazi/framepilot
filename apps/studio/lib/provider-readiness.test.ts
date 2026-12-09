import { describe, expect, it } from "vitest";
import { providerReadinessLabels } from "./provider-readiness.ts";

describe("creative generation capability", () => {
  it("advertises only the local Studio queue and distinguishes separate hosted authorization", () => {
    const labels = providerReadinessLabels("qwen3:4b");
    expect(labels.local).toContain("no API charge");
    expect(labels.localDocumentary).toContain("unreliable");
    expect(labels.hostedStatus).toContain("requires a separate private grant");
    expect(JSON.stringify(labels)).not.toMatch(
      /Alibaba|DeepSeek|Sol|Qwen4|MiniMax/,
    );
  });

  it("does not claim availability for an unreadable local configuration", () => {
    expect(providerReadinessLabels(null).local).toContain("unavailable");
  });
});
