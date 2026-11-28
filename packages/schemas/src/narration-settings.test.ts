import { describe, it, expect } from "vitest";
import {
  NarrationSettingsSchema,
  DEFAULT_NARRATION_SETTINGS,
  JobInputSchema,
  SubmitJobRequestSchema,
} from "./index.ts";
const job = {
  schemaVersion: 1,
  kind: "prepare-media",
  projectId: "p",
  revisionId: "r",
};
describe("narration settings", () => {
  it("preserves compatibility with historical jobs", () => {
    expect(JobInputSchema.parse(job)).toEqual(job);
    expect(DEFAULT_NARRATION_SETTINGS).toEqual({
      voiceId: "af_sarah",
      speed: 1,
    });
    expect(SubmitJobRequestSchema.parse({ kind: "prepare-media" })).toEqual({
      kind: "prepare-media",
    });
  });
  it("accepts both supported voices and bounded speeds", () => {
    for (const voiceId of ["af_sarah", "af_heart"])
      for (const speed of [0.75, 1, 1.25])
        expect(
          NarrationSettingsSchema.safeParse({ voiceId, speed }).success,
        ).toBe(true);
  });
  it("rejects invalid voices, nonnumeric or out-of-range speed, and unknown fields", () => {
    for (const value of [
      { voiceId: "unknown", speed: 1 },
      { voiceId: "af_sarah", speed: 0.74 },
      { voiceId: "af_heart", speed: 1.26 },
      { voiceId: "af_sarah", speed: "1" },
      { voiceId: "af_sarah", speed: NaN },
      { voiceId: "af_sarah", speed: 1, extra: true },
    ])
      expect(NarrationSettingsSchema.safeParse(value).success).toBe(false);
  });
  it("accepts immutable job input and rejects settings on render or generation submissions", () => {
    const narrationSettings = { voiceId: "af_heart", speed: 1.15 };
    expect(JobInputSchema.parse({ ...job, narrationSettings })).toEqual({
      ...job,
      narrationSettings,
    });
    for (const kind of ["render", "generate-storyboard"])
      expect(
        SubmitJobRequestSchema.safeParse({ kind, narrationSettings }).success,
      ).toBe(false);
  });
});
