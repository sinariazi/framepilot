import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DOCUMENTARY_PACING_MARKER,
  DOCUMENTARY_PACING_PROFILE,
  DOCUMENTARY_PROMPT_VERSION,
  DOCUMENTARY_VISUAL_PLANNING_VERSION,
  HOSTED_VISUAL_POLICY_VERSION,
  MICRO_DOCUMENTARY_POLICY,
  MODULAR_DOCUMENTARY_POLICY,
} from "@framepilot/ai";
import { validateProvenance } from "@framepilot/storage";
import {
  TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
  AUTHORED_TECHNICAL_STORYBOARD_VERSION,
  DOCUMENTARY_PACING_PROFILE_ID,
} from "@framepilot/schemas";
import { resolve } from "node:path";
import {
  requiresCalibratedSpeech,
  preflightGenerationPacing,
  verifyCalibratedSpeech,
} from "./documentary-pacing.ts";

const profile = DOCUMENTARY_PACING_PROFILE;
const promptVersion =
  DOCUMENTARY_PROMPT_VERSION + "/" + DOCUMENTARY_PACING_MARKER;
const hostedVersion = HOSTED_VISUAL_POLICY_VERSION + "/" + promptVersion;
const result = {
  promptVersion,
  documentary: { pacingProfile: profile },
};
const source = { promptVersion, generationResult: result };
const settings = {
  provider: profile.provider,
  language: "en-US",
  voiceId: profile.voiceId,
  speed: profile.speed,
};
const root = resolve("fixture");
const files = [
  [resolve(root, "models/kokoro/kokoro-v1.0.onnx"), profile.modelSha256],
  [resolve(root, "models/kokoro/voices-v1.0.bin"), profile.voicesSha256],
  [
    resolve(root, "packages/media/python/kokoro_synthesize.py"),
    profile.adapterSha256,
  ],
] as const;

describe("calibrated documentary publication identity", () => {
  const freshVersion =
    DOCUMENTARY_PROMPT_VERSION +
    "/" +
    DOCUMENTARY_VISUAL_PLANNING_VERSION +
    "/" +
    DOCUMENTARY_PACING_MARKER;
  it.each([
    promptVersion,
    hostedVersion,
    freshVersion,
    HOSTED_VISUAL_POLICY_VERSION + "/" + freshVersion,
    DOCUMENTARY_PROMPT_VERSION +
      "/" +
      TECHNICAL_DOCUMENTARY_VISUAL_POLICY +
      "/" +
      DOCUMENTARY_PACING_MARKER,
    MICRO_DOCUMENTARY_POLICY + "/" + DOCUMENTARY_PACING_MARKER,
    MODULAR_DOCUMENTARY_POLICY + "/" + DOCUMENTARY_PACING_MARKER,
  ])("fits the real storage provenance contract (%s)", (version) => {
    expect(validateProvenance({ promptVersion: version }).promptVersion).toBe(
      version,
    );
    expect(
      requiresCalibratedSpeech({
        promptVersion: version,
        generationResult: { ...result, promptVersion: version },
      }),
    ).toBe(true);
  });

  it("requires an explicit imported-storyboard receipt and preserves the same speech profile", () => {
    const authored = {
      promptVersion: AUTHORED_TECHNICAL_STORYBOARD_VERSION,
      generationResult: {
        kind: "externally-authored-storyboard",
        version: 1,
        storyboardSha256: "a".repeat(64),
        pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
      },
    };
    expect(requiresCalibratedSpeech(authored)).toBe(true);
    expect(
      requiresCalibratedSpeech({
        ...authored,
        sourceRevisionId: "parent",
        generationResult: null,
      }),
    ).toBe(true);
    expect(() =>
      requiresCalibratedSpeech({ ...authored, generationResult: null }),
    ).toThrow();
    expect(() =>
      requiresCalibratedSpeech({ ...authored, promptVersion }),
    ).toThrow();
    expect(() =>
      requiresCalibratedSpeech({
        ...authored,
        generationResult: {
          ...authored.generationResult,
          pacingProfileId: "wrong",
        },
      }),
    ).toThrow();
  });

  it("preserves the uncalibrated and inherited calibrated paths", () => {
    expect(
      requiresCalibratedSpeech({
        promptVersion: DOCUMENTARY_PROMPT_VERSION,
        generationResult: null,
      }),
    ).toBe(false);
    expect(
      requiresCalibratedSpeech({
        promptVersion,
        generationResult: null,
        sourceRevisionId: "source-revision",
      }),
    ).toBe(true);
  });

  it.each([
    { ...source, generationResult: null },
    { ...source, generationResult: {} },
    { ...source, generationResult: {}, sourceRevisionId: "source" },
    { ...source, promptVersion: DOCUMENTARY_PROMPT_VERSION },
    { ...source, promptVersion: "other/" + DOCUMENTARY_PACING_MARKER },
    {
      ...source,
      promptVersion: "documentary/fp059-pacing-v99",
      generationResult: null,
    },
    {
      ...source,
      generationResult: { ...result, promptVersion: hostedVersion },
    },
    {
      ...source,
      generationResult: {
        ...result,
        documentary: { pacingProfile: { ...profile, speed: 1.1 } },
      },
    },
  ])("rejects inconsistent or missing pacing provenance (%#)", (value) => {
    expect(() => requiresCalibratedSpeech(value)).toThrow();
  });
});

describe("calibrated speech identity", () => {
  it("verifies the exact model, voices and synthesis adapter in order", async () => {
    const signal = new AbortController().signal;
    const digest = vi.fn(async (path: string) => {
      const file = files.find(([name]) => name === path);
      if (!file) throw new Error("Unexpected path");
      return file[1];
    });
    await verifyCalibratedSpeech(root, settings, signal, digest);
    expect(digest.mock.calls.map(([path]) => path)).toEqual(
      files.map(([path]) => path),
    );
  });

  it.each([
    { provider: "unknown" },
    { language: "de" },
    { voiceId: "af_heart" },
    { speed: 1.1 },
  ])(
    "rejects incompatible settings before file access (%#)",
    async (change) => {
      const digest = vi.fn(async () => profile.modelSha256);
      await expect(
        verifyCalibratedSpeech(
          root,
          { ...settings, ...change },
          new AbortController().signal,
          digest,
        ),
      ).rejects.toThrow("requires Kokoro");
      expect(digest).not.toHaveBeenCalled();
    },
  );

  it.each([0, 1, 2])("rejects changed fingerprint %i", async (index) => {
    const digest = vi.fn(async (path: string) => {
      if (path === files[index]![0]) return "0".repeat(64);
      return files.find(([name]) => name === path)![1];
    });
    await expect(
      verifyCalibratedSpeech(
        root,
        settings,
        new AbortController().signal,
        digest,
      ),
    ).rejects.toThrow("fingerprint changed");
    expect(digest).toHaveBeenCalledTimes(index + 1);
  });

  it("fails closed when evidence files cannot be read", async () => {
    const digest = vi.fn(async () => {
      throw new Error("Missing file");
    });
    await expect(
      verifyCalibratedSpeech(
        root,
        settings,
        new AbortController().signal,
        digest,
      ),
    ).rejects.toThrow("fingerprint unavailable");
  });

  it("honors cancellation without reading any files", async () => {
    const controller = new AbortController();
    controller.abort();
    const digest = vi.fn(async () => profile.modelSha256);
    await expect(
      verifyCalibratedSpeech(root, settings, controller.signal, digest),
    ).rejects.toThrow();
    expect(digest).not.toHaveBeenCalled();
  });
});

describe("generation pacing preflight", () => {
  afterEach(() => vi.unstubAllEnvs());
  const brief = { targetDurationSec: 900, language: "en" };
  const signal = () => new AbortController().signal;
  it("does not read model files for legacy jobs", async () => {
    vi.stubEnv("FRAMEPILOT_ENABLE_CALIBRATED_PACING", "0");
    const digest = vi.fn(async () => profile.modelSha256);
    await preflightGenerationPacing(root, brief, undefined, signal(), digest);
    expect(digest).not.toHaveBeenCalled();
  });

  it("refuses calibrated generation until explicitly enabled", async () => {
    vi.stubEnv("FRAMEPILOT_ENABLE_CALIBRATED_PACING", "0");
    const digest = vi.fn(async () => profile.modelSha256);
    await expect(
      preflightGenerationPacing(root, brief, profile.id, signal(), digest),
    ).rejects.toThrow("disabled");
    expect(digest).not.toHaveBeenCalled();
  });

  it("rejects out-of-scope jobs before reading files", async () => {
    vi.stubEnv("FRAMEPILOT_ENABLE_CALIBRATED_PACING", "1");
    const digest = vi.fn(async () => profile.modelSha256);
    await expect(
      preflightGenerationPacing(
        root,
        { ...brief, targetDurationSec: 30 },
        profile.id,
        signal(),
        digest,
      ),
    ).rejects.toThrow("Unsupported");
    expect(digest).not.toHaveBeenCalled();
  });

  it("verifies the speech assets before permitted generation", async () => {
    vi.stubEnv("FRAMEPILOT_ENABLE_CALIBRATED_PACING", "1");
    const digest = vi.fn(
      async (path: string) => files.find(([name]) => name === path)![1],
    );
    await preflightGenerationPacing(root, brief, profile.id, signal(), digest);
    expect(digest).toHaveBeenCalledTimes(3);
  });
});

describe("versioned Michael authored narration", () => {
  it("binds the profile to the import and forks, not to an arbitrary voice selection", async () => {
    const {
      MICHAEL_AUTHORED_PACING_PROFILE_ID: id,
      MICHAEL_AUTHORED_STORYBOARD_VERSION: marker,
      PacingProfileIdSchema,
      NarrationSettingsSchema,
      LegacyNarrationSettingsSchema,
      resolveAuthoredPacingProfile,
    } = await import("@framepilot/schemas");
    const receipt = {
      kind: "externally-authored-storyboard",
      version: 1,
      storyboardSha256: "a".repeat(64),
      pacingProfileId: id,
    };
    expect(
      resolveAuthoredPacingProfile({
        promptVersion: marker,
        generationResult: receipt,
      }),
    ).toBe(id);
    expect(
      resolveAuthoredPacingProfile({
        promptVersion: marker,
        generationResult: null,
        sourceRevisionId: "parent",
      }),
    ).toBe(id);
    expect(() =>
      resolveAuthoredPacingProfile({
        promptVersion: marker,
        generationResult: {
          ...receipt,
          pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
        },
      }),
    ).toThrow();
    expect(() =>
      resolveAuthoredPacingProfile({
        promptVersion: marker,
        generationResult: null,
      }),
    ).toThrow();
    expect(PacingProfileIdSchema.safeParse(id).success).toBe(false);
    expect(
      LegacyNarrationSettingsSchema.safeParse({
        voiceId: "am_michael",
        speed: 1,
      }).success,
    ).toBe(false);
    expect(
      NarrationSettingsSchema.safeParse({ voiceId: "am_michael", speed: 1.1 })
        .success,
    ).toBe(false);
  });

  it("requires opt-in and checks only the selected adapter with exact model fingerprints", async () => {
    const { MICHAEL_AUTHORED_PACING_PROFILE: michael } =
      await import("@framepilot/ai");
    const { kokoroAdapterForVoice } = await import("@framepilot/media");
    const legacy = resolve(root, "packages/media/python/kokoro_synthesize.py");
    const selected = resolve(
      root,
      "packages/media/python/kokoro_synthesize_michael_v1.py",
    );
    expect(kokoroAdapterForVoice(legacy, "af_sarah")).toBe(legacy);
    expect(kokoroAdapterForVoice(legacy, "af_heart")).toBe(legacy);
    expect(kokoroAdapterForVoice(legacy, "am_michael")).toBe(selected);
    const digest = vi.fn(async (path: string) => {
      if (path === selected) return michael.adapterSha256;
      if (path.endsWith("kokoro-v1.0.onnx")) return michael.modelSha256;
      if (path.endsWith("voices-v1.0.bin")) return michael.voicesSha256;
      throw new Error("unexpected asset");
    });
    const signal = new AbortController().signal;
    const input = { ...settings, voiceId: "am_michael" };
    vi.stubEnv("FRAMEPILOT_ENABLE_MICHAEL_NARRATION", "0");
    await expect(
      verifyCalibratedSpeech(root, input, signal, digest, michael.id),
    ).rejects.toThrow("not enabled");
    expect(digest).not.toHaveBeenCalled();
    vi.stubEnv("FRAMEPILOT_ENABLE_MICHAEL_NARRATION", "1");
    await verifyCalibratedSpeech(root, input, signal, digest, michael.id);
    expect(digest).toHaveBeenCalledWith(selected, signal);
    expect(digest).not.toHaveBeenCalledWith(legacy, signal);
    await expect(
      verifyCalibratedSpeech(root, input, signal, digest),
    ).rejects.toThrow();
    await expect(
      verifyCalibratedSpeech(
        root,
        { ...input, speed: 1.1 },
        signal,
        digest,
        michael.id,
      ),
    ).rejects.toThrow();
    await expect(
      verifyCalibratedSpeech(
        root,
        input,
        signal,
        async () => "0".repeat(64),
        michael.id,
      ),
    ).rejects.toThrow("fingerprint changed");
  });
});
