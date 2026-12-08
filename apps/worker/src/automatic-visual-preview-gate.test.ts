import { describe, expect, it } from "vitest";
import type { VisualPlanV1 } from "@framepilot/schemas";
import { assessAutomaticPreview } from "./automatic-visual-preview-gate.ts";

describe("private automatic preview minimum relevance", () => {
  it("rejects the actual repeated network plan from psychology", () => {
    const plan: VisualPlanV1 = {
      version: 1,
      title: "Visual explanation",
      objects: [
        { kind: "browser", label: "Browser" },
        { kind: "server", label: "Server" },
      ],
      beats: Array.from({ length: 6 }, (_, index) =>
        index % 2 === 0
          ? { object: 0, action: "send", target: 1 }
          : { object: 1, action: "process", target: null },
      ),
    };
    expect(assessAutomaticPreview("psychology", plan).passed).toBe(false);
    expect(assessAutomaticPreview("technical", plan).passed).toBe(false);
  });

  it("accepts minimum psychology coverage without guaranteeing quality", () => {
    const plan: VisualPlanV1 = {
      version: 1,
      title: "Visual explanation",
      objects: [
        { kind: "person", label: "Person" },
        { kind: "browser", label: "Browser" },
        { kind: "clock", label: "Time" },
      ],
      beats: [
        { object: 0, action: "think", target: null },
        { object: 0, action: "worry", target: null },
        { object: 0, action: "avoid", target: 1 },
        { object: 0, action: "relief", target: null },
        { object: 2, action: "wait", target: null },
        { object: 0, action: "begin", target: 1 },
      ],
    };
    expect(assessAutomaticPreview("psychology", plan).passed).toBe(true);
  });
});
