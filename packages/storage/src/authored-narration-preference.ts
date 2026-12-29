import assert from "node:assert/strict";
import {
  AuthoredPacingProfileIdSchema,
  ChannelEditorialStyleV1Schema,
  MICHAEL_AUTHORED_PACING_PROFILE_ID,
  QWEN_AUTHORED_PACING_PROFILE_ID,
  authoredNarrationSettings,
  type AuthoredPacingProfileId,
  type ChannelEditorialStyleV1,
} from "@framepilot/schemas";

function runtimeFlag(profile: AuthoredPacingProfileId) {
  if (profile === QWEN_AUTHORED_PACING_PROFILE_ID)
    return "FRAMEPILOT_ENABLE_QWEN_NARRATION";
  if (profile === MICHAEL_AUTHORED_PACING_PROFILE_ID)
    return "FRAMEPILOT_ENABLE_MICHAEL_NARRATION";
  return null;
}

// Authoring recommendation only. The import receipt remains explicit and
// immutable; this does not change legacy omitted-profile semantics.
export function preferredAuthoredNarration(
  style: ChannelEditorialStyleV1 | undefined,
  status: string,
  env: NodeJS.ProcessEnv = process.env,
) {
  if (!style || status !== "approved" || style.reviewStatus !== "approved")
    return null;
  const settings = style.storytelling.narration;
  const profileId = AuthoredPacingProfileIdSchema.options.find((id) => {
    const candidate = authoredNarrationSettings(id);
    return (
      candidate.voiceId === settings.voiceId &&
      candidate.speed === settings.speed
    );
  });
  const requiredFlag = profileId ? runtimeFlag(profileId) : null;
  return {
    styleVersion: style.version,
    settings,
    authoredPacingProfileId: profileId ?? null,
    status: !profileId
      ? "unsupported"
      : requiredFlag && env[requiredFlag] !== "1"
        ? "disabled"
        : "enabled-in-export-process",
    requiredFlag,
  };
}

export function nextNarrationPreference(
  style: ChannelEditorialStyleV1,
  expectedVersion: number,
  profile: AuthoredPacingProfileId,
  env: NodeJS.ProcessEnv = process.env,
) {
  assert.equal(
    style.reviewStatus,
    "approved",
    "An approved editorial style is required.",
  );
  assert.equal(
    style.version,
    expectedVersion,
    "Editorial style version conflict.",
  );
  const settings = authoredNarrationSettings(profile);
  const flag = runtimeFlag(profile);
  assert.ok(
    !flag || env[flag] === "1",
    "Enable the selected authored narration profile in the local runtime first.",
  );
  return ChannelEditorialStyleV1Schema.parse({
    ...style,
    version: style.version + 1,
    storytelling: {
      ...style.storytelling,
      narration: settings,
    },
    sound: {
      ...style.sound,
      voice: `Local approved authored voice ${settings.voiceId} at ${settings.speed}×. Verify pronunciation and calibrated measured timing; no silent substitution.`,
    },
  });
}
