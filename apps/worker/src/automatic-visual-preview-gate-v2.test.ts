import { describe, expect, it } from "vitest";
import type { VisualPlanV2 } from "@framepilot/schemas";
import { assessTechnicalMultiActionPreview } from "./automatic-visual-preview-gate.ts";

const plan: VisualPlanV2 = {
  version: 2,
  title: "Packet loss",
  objects: [
    { kind: "browser", label: "Browser" },
    { kind: "server", label: "Server" },
    { kind: "clock", label: "Time" },
  ],
  beats: [
    [{ object: 0, action: "lose", target: 1 }],
    [{ object: 0, action: "lose", target: 1 }],
    [
      { object: 2, action: "wait", target: null },
      { object: 0, action: "send", target: 1 },
    ],
    [{ object: 2, action: "wait", target: null }],
    [{ object: 2, action: "wait", target: null }],
  ],
};

describe("technical multi-action fixture gate", () => {
  it("accepts explicitly selected loss, wait, then send", () => {
    expect(assessTechnicalMultiActionPreview(plan).passed).toBe(true);
  });

  it("rejects the original paid model's missing retransmission", () => {
    const rejected = structuredClone(plan);
    rejected.beats[2]!.pop();
    expect(assessTechnicalMultiActionPreview(rejected).failures).toContain(
      "Missing send",
    );
  });

  it("rejects reverse order even when all required actions exist", () => {
    const rejected = structuredClone(plan);
    rejected.beats[2]!.reverse();
    expect(assessTechnicalMultiActionPreview(rejected).passed).toBe(false);
  });
});
