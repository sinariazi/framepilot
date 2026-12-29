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

describe("Qwen authored-only settings", () => {
  it("accepts normal-speed clone but not arbitrary speed or historical brand media", async () => {
    const { LegacyNarrationSettingsSchema, QWEN_AUTHORED_VOICE_ID } =
      await import("./index.ts");
    const settings = { voiceId: QWEN_AUTHORED_VOICE_ID, speed: 1 };
    expect(NarrationSettingsSchema.parse(settings)).toEqual(settings);
    expect(
      NarrationSettingsSchema.safeParse({ ...settings, speed: 1.1 }).success,
    ).toBe(false);
    expect(LegacyNarrationSettingsSchema.safeParse(settings).success).toBe(
      false,
    );
  });
  it("requires matching immutable receipt and preserves the profile on a fork", async () => {
    const {
      QWEN_AUTHORED_PACING_PROFILE_ID,
      QWEN_AUTHORED_STORYBOARD_VERSION,
      DOCUMENTARY_PACING_PROFILE_ID,
      authoredNarrationSettings,
      authoredPacingVersion,
      resolveAuthoredPacingProfile,
    } = await import("./index.ts");
    const profile = QWEN_AUTHORED_PACING_PROFILE_ID;
    const promptVersion = QWEN_AUTHORED_STORYBOARD_VERSION;
    const receipt = {
      kind: "externally-authored-storyboard",
      version: 1,
      storyboardSha256: "a".repeat(64),
      pacingProfileId: profile,
    };
    expect(authoredPacingVersion(profile)).toBe(promptVersion);
    expect(authoredNarrationSettings(profile)).toEqual({
      voiceId: "sina_clone_v1",
      speed: 1,
    });
    expect(
      resolveAuthoredPacingProfile({
        promptVersion,
        generationResult: receipt,
      }),
    ).toBe(profile);
    expect(
      resolveAuthoredPacingProfile({
        promptVersion,
        generationResult: null,
        sourceRevisionId: "parent",
      }),
    ).toBe(profile);
    expect(() =>
      resolveAuthoredPacingProfile({
        promptVersion,
        generationResult: {
          ...receipt,
          pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
        },
      }),
    ).toThrow();
    expect(() =>
      resolveAuthoredPacingProfile({ promptVersion, generationResult: null }),
    ).toThrow();
  });
});
