import { inspectEditorialProduction } from "./editorial-production-review.ts";
import { describe, expect, it } from "vitest";
import { inspectEditorialTiming } from "./editorial-temporal-validation.ts";
import {
  authoredIllustratedCues,
  IllustratedCompositionV1Schema,
} from "@framepilot/schemas";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
// Self-contained fixture is generated from a retained, compiler-valid probe.
const composition = IllustratedCompositionV1Schema.parse(
  JSON.parse(
    readFileSync(
      resolve(import.meta.dirname, "editorial-temporal-fixture.json"),
      "utf8",
    ),
  ),
);
function fixture(fps: 24 | 30 | 60, seconds: number, startMs: number) {
  const captions = [
    {
      id: "cue",
      text: composition.authoredCharacterActions!.actions[0]!.phrase,
      startMs,
      endMs: seconds * 1000,
    },
  ];
  return {
    version: 1,
    revisionId: "test",
    sceneId: "test",
    audioAssetId: "test",
    audioSha256: "a".repeat(64),
    audioDurationMs: seconds * 1000,
    captions,
    fps,
    durationInFrames: seconds * fps,
    composition,
    cues: authoredIllustratedCues(composition, captions),
  };
}
describe("editorial temporal diagnostics", () => {
  it.each([24, 30, 60] as const)(
    "uses canonical caption windows at %i fps",
    (fps) => {
      const report = inspectEditorialTiming(fixture(fps, 8, 1001), "synthetic");
      expect(report.windows[0]?.startFrame).toBe(
        Math.ceil((1001 * fps) / 1000),
      );
      expect(report.editorialApproval).toBe(false);
      expect(
        report.warnings.some((w) => w.code === "INCOMPLETE_WALK_CYCLE"),
      ).toBe(false);
    },
  );
  it("reports compressed walking and avoids obsolete late-anchor warnings", () => {
    expect(
      inspectEditorialTiming(fixture(30, 4, 1000), "synthetic").warnings.some(
        (w) => w.code === "COMPRESSED_PERFORMANCE",
      ),
    ).toBe(true);
    expect(
      inspectEditorialTiming(
        fixture(30, 8, 6500),
        "unverified-binding",
      ).warnings.some((w) => w.code === "WALK_ENDS_BEFORE_ANCHOR"),
    ).toBe(false);
  });
  it("distinguishes unchanged appearance from a real discrete change", () => {
    const input = fixture(30, 8, 1000);
    expect(
      inspectEditorialTiming(input, "synthetic").warnings.some(
        (w) => w.code === "DISCRETE_APPEARANCE_TRANSITION",
      ),
    ).toBe(true);
    const unchanged = structuredClone(input);
    const action = unchanged.composition.authoredCharacterActions!.actions[0]!;
    unchanged.composition.objects[0]!.appearance = {
      kind: "person",
      expression: action.expression,
      pose: action.pose,
    };
    unchanged.cues = authoredIllustratedCues(
      unchanged.composition,
      unchanged.captions,
    );
    expect(
      inspectEditorialTiming(unchanged, "synthetic").warnings.some(
        (w) => w.code === "DISCRETE_APPEARANCE_TRANSITION",
      ),
    ).toBe(false);
  });
  it("rejects invalid measured clocks", () => {
    expect(() =>
      inspectEditorialTiming(
        { ...fixture(30, 8, 1000), durationInFrames: 10 },
        "synthetic",
      ),
    ).toThrow();
  });
});

it("reviews measured production geometry without granting approval", () => {
  const report = inspectEditorialProduction(fixture(30, 8, 6500));
  expect(report.physical.status).toBe("SAMPLED_REVIEW_REQUIRED");
  expect(report.editorialApproval).toBe(false);
  expect(report.publication).toBe("HOLD");
});
