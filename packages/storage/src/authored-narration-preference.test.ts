import { describe, expect, it } from "vitest";
import {
  ChannelEditorialStyleV1Schema,
  StoredCreatorChannelV1Schema,
  DOCUMENTARY_PACING_PROFILE_ID,
  MICHAEL_AUTHORED_PACING_PROFILE_ID,
  QWEN_AUTHORED_PACING_PROFILE_ID,
} from "@framepilot/schemas";
import { editorialStyleFixture } from "./channel-editorial-style.fixture.ts";
import {
  nextNarrationPreference,
  preferredAuthoredNarration,
} from "./authored-narration-preference.ts";

const channel = StoredCreatorChannelV1Schema.parse({
  channel: {
    schemaVersion: 1,
    id: "fixture",
    name: "Fixture",
    defaultPresetId: "theme",
    themes: [{ presetId: "theme", presetVersion: 1, sha256: "a".repeat(64) }],
  },
  editVersion: 2,
});
const original = editorialStyleFixture(channel, 3);
const qwen = { FRAMEPILOT_ENABLE_QWEN_NARRATION: "1" };

describe("approved authored narration preference", () => {
  it("appends only narration preference and voice description for the same channel", () => {
    const next = nextNarrationPreference(
      original,
      3,
      QWEN_AUTHORED_PACING_PROFILE_ID,
      qwen,
    );
    expect(next).toEqual({
      ...original,
      version: 4,
      storytelling: {
        ...original.storytelling,
        narration: { voiceId: "sina_clone_v1", speed: 1 },
      },
      sound: {
        ...original.sound,
        voice: expect.stringContaining("sina_clone_v1"),
      },
    });
    expect(original.storytelling.narration).toEqual({
      voiceId: "af_sarah",
      speed: 1,
    });
    expect(preferredAuthoredNarration(next, "approved", qwen)).toMatchObject({
      authoredPacingProfileId: QWEN_AUTHORED_PACING_PROFILE_ID,
      styleVersion: 4,
      status: "enabled-in-export-process",
    });
    expect(preferredAuthoredNarration(next, "approved", {})).toMatchObject({
      authoredPacingProfileId: QWEN_AUTHORED_PACING_PROFILE_ID,
      status: "disabled",
    });
  });
  it("does not select missing, draft, or stale style", () => {
    expect(preferredAuthoredNarration(undefined, "missing", qwen)).toBeNull();
    expect(preferredAuthoredNarration(original, "stale", qwen)).toBeNull();
    expect(
      preferredAuthoredNarration(
        { ...original, reviewStatus: "draft" },
        "approved",
        qwen,
      ),
    ).toBeNull();
  });
  it("does not silently fall back to another profile", () => {
    const unsupported = ChannelEditorialStyleV1Schema.parse({
      ...original,
      storytelling: {
        ...original.storytelling,
        narration: { voiceId: "af_heart", speed: 1 },
      },
    });
    expect(
      preferredAuthoredNarration(unsupported, "approved", qwen),
    ).toMatchObject({
      authoredPacingProfileId: null,
      status: "unsupported",
    });
    expect(preferredAuthoredNarration(original, "approved", {})).toMatchObject({
      authoredPacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
      status: "enabled-in-export-process",
    });
  });
  it("rejects stale versions, draft approval, and missing opt-in", () => {
    expect(() =>
      nextNarrationPreference(
        original,
        2,
        QWEN_AUTHORED_PACING_PROFILE_ID,
        qwen,
      ),
    ).toThrow(/version conflict/);
    expect(() =>
      nextNarrationPreference(
        { ...original, reviewStatus: "draft" },
        3,
        QWEN_AUTHORED_PACING_PROFILE_ID,
        qwen,
      ),
    ).toThrow(/approved/);
    expect(() =>
      nextNarrationPreference(original, 3, QWEN_AUTHORED_PACING_PROFILE_ID, {}),
    ).toThrow(/Enable/);
  });
  it("supports a deliberate alternative without changing other channels", () => {
    const michael = { FRAMEPILOT_ENABLE_MICHAEL_NARRATION: "1" };
    const next = nextNarrationPreference(
      original,
      3,
      MICHAEL_AUTHORED_PACING_PROFILE_ID,
      michael,
    );
    expect(preferredAuthoredNarration(next, "approved", michael)).toMatchObject(
      {
        authoredPacingProfileId: MICHAEL_AUTHORED_PACING_PROFILE_ID,
        settings: { voiceId: "am_michael", speed: 1 },
      },
    );
    expect(
      preferredAuthoredNarration(original, "approved", michael)
        ?.authoredPacingProfileId,
    ).toBe(DOCUMENTARY_PACING_PROFILE_ID);
  });
});
