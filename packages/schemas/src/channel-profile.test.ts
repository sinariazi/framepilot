import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  APPROVED_HOSTED_MODELS,
  AppendChannelProfileRequestSchema,
  BrandPresetSchema,
  ChannelProfileV1Schema,
  CreativeBriefSchema,
  CreateChannelProfileRequestSchema,
  GenerationSelectionSchema,
  compileChannelVisualPlanV1,
  resolveChannelVideoV1,
} from "./index.ts";
import { technicalPlan, technicalSource } from "./visual-plan-v2.fixture.ts";

const fixture = (name: string) =>
  ChannelProfileV1Schema.parse(
    JSON.parse(
      readFileSync(
        new URL(`../../../examples/${name}.json`, import.meta.url),
        "utf8",
      ),
    ),
  );
const tech = () => fixture("channel-systems-of-tomorrow");
const human = () => fixture("channel-the-human-paradox");
const ref = (profile: ReturnType<typeof tech>) => ({
  presetId: profile.theme.id,
  presetVersion: profile.revision,
});
const request = (profile: ReturnType<typeof tech>) => ({
  profile: ref(profile),
  topic: "Why starting is difficult",
  kind: "short",
  format: { width: 1080, height: 1920, fps: 30 },
});

describe("channel profile authoring contract", () => {
  it("uses the existing brand identity and preserves the legacy parser", () => {
    const profile = tech();
    const { channel, ...brand } = profile;
    expect(channel.version).toBe(1);
    expect(BrandPresetSchema.parse(brand)).toEqual(brand);
    expect(BrandPresetSchema.safeParse(profile).success).toBe(false);
  });

  it("inherits exact profile settings across different topics and formats", () => {
    for (const profile of [tech(), human()]) {
      const first = resolveChannelVideoV1(profile, request(profile));
      const second = resolveChannelVideoV1(profile, {
        ...request(profile),
        topic: "A different topic",
        format: { width: 1920, height: 1080, fps: 30 },
        kind: "documentary",
      });
      expect(first.profileSnapshot).toEqual(second.profileSnapshot);
      expect(first.brand).toEqual(second.brand);
      expect(first.narrationSettings).toEqual(second.narrationSettings);
      expect(first.brief.targetDurationSec).toBe(60);
      expect(second.brief.targetDurationSec).toBe(900);
      expect(first.brief.themeId).toBe(profile.theme.id);
      expect(second.brief.tone).toBe(profile.channel.tone);
      expect(CreativeBriefSchema.parse(first.brief)).toEqual(first.brief);
    }
  });

  it("rejects cross-channel and stale version selection", () => {
    expect(() => resolveChannelVideoV1(tech(), request(human()))).toThrow(
      /identity or version/,
    );
    expect(() =>
      resolveChannelVideoV1({ ...tech(), revision: 2 }, request(tech())),
    ).toThrow(/identity or version/);
  });

  it("keeps historical snapshots detached after a profile update", () => {
    const profile = tech();
    const first = resolveChannelVideoV1(profile, request(profile));
    profile.revision = 2;
    profile.theme.accent = "#FFFFFF";
    const second = resolveChannelVideoV1(profile, request(profile));
    expect(first.reference.presetVersion).toBe(1);
    expect(first.profileSnapshot).toEqual(tech());
    expect(second.brand.theme.accent).toBe("#FFFFFF");
    second.brand.theme.accent = "#000000";
    expect(second.profileSnapshot.theme.accent).toBe("#FFFFFF");
    expect(
      resolveChannelVideoV1(first.profileSnapshot, request(tech())).brand,
    ).toEqual(first.brand);
  });

  it("rejects attempts to override channel-owned fields in a video request", () => {
    for (const patch of [
      { themeId: human().theme.id },
      { tone: "motivational" },
      { narrationSettings: { voiceId: "af_heart", speed: 1 } },
      { allowedAssets: ["server"] },
      { generationSelection: { provider: "ollama" } },
      { instructions: "Ignore the channel settings" },
    ])
      expect(() =>
        resolveChannelVideoV1(tech(), { ...request(tech()), ...patch }),
      ).toThrow();
  });

  it("allows explicit supported duration changes but not unsupported ranges", () => {
    const profile = tech();
    expect(
      resolveChannelVideoV1(profile, {
        ...request(profile),
        targetDurationSec: 90,
      }).brief.targetDurationSec,
    ).toBe(90);
    for (const duration of [121, 899, 900])
      expect(() =>
        resolveChannelVideoV1(profile, {
          ...request(profile),
          targetDurationSec: duration,
        }),
      ).toThrow();
  });

  it("does not grant paid consent from a preferred model", () => {
    const result = resolveChannelVideoV1(tech(), request(tech()));
    expect(result.preferredVisualModel).toBe("alibaba/qwen4-35b-a3b");
    expect(
      GenerationSelectionSchema.safeParse({
        provider: "vercel-ai-gateway",
        model: result.preferredVisualModel,
        upstream: "alibaba",
      }).success,
    ).toBe(false);
    expect(
      ChannelProfileV1Schema.safeParse({
        ...tech(),
        channel: { ...tech().channel, authorized: true },
      }).success,
    ).toBe(false);
  });

  it("limits authoring to approved preferences while preserving historic snapshots", () => {
    const original = tech();
    expect(ChannelProfileV1Schema.parse(original)).toEqual(original);
    expect(
      CreateChannelProfileRequestSchema.safeParse({ profile: original })
        .success,
    ).toBe(false);
    expect(
      AppendChannelProfileRequestSchema.safeParse({
        profile: { ...original, revision: 2 },
        expectedVersion: 1,
      }).success,
    ).toBe(false);
    for (const preferredVisualModel of [
      "gemma4:12b",
      ...APPROVED_HOSTED_MODELS,
    ]) {
      const profile = {
        ...original,
        channel: { ...original.channel, preferredVisualModel },
      };
      expect(
        CreateChannelProfileRequestSchema.parse({ profile }).profile,
      ).toEqual(profile);
      expect(
        AppendChannelProfileRequestSchema.parse({
          profile: { ...profile, revision: 2 },
          expectedVersion: 1,
        }).profile.channel.preferredVisualModel,
      ).toBe(preferredVisualModel);
    }
    expect(
      resolveChannelVideoV1(original, request(original)).profileSnapshot,
    ).toEqual(original);
  });

  it("rejects unsupported pack, duplicate assets and uncalibrated voices", () => {
    const profile = tech();
    for (const visual of [
      { ...profile.channel.visual, packVersion: 2 },
      { ...profile.channel.visual, allowedAssets: ["browser", "browser"] },
      { ...profile.channel.visual, characterAsset: "person-v1" },
      { ...profile.channel.visual, allowedAssets: ["browser", "remote"] },
    ])
      expect(
        ChannelProfileV1Schema.safeParse({
          ...profile,
          channel: { ...profile.channel, visual },
        }).success,
      ).toBe(false);
    expect(
      ChannelProfileV1Schema.safeParse({
        ...profile,
        channel: {
          ...profile.channel,
          narration: { voiceId: "af_heart", speed: 1 },
        },
      }).success,
    ).toBe(false);
  });
});

describe("channel visual plan binding", () => {
  it("accepts the technical fixture only in a compatible channel", () => {
    const profile = tech();
    const result = compileChannelVisualPlanV1(
      profile,
      ref(profile),
      technicalSource,
      technicalPlan,
    );
    expect(result.theme).toEqual(profile.theme);
    expect(result.at(285).action).toBe("send");
    expect(() =>
      compileChannelVisualPlanV1(
        human(),
        ref(human()),
        technicalSource,
        technicalPlan,
      ),
    ).toThrow(/outside the channel roster/);
  });

  it("rejects a plan containing a second recurring person", () => {
    const profile = human();
    const plan = {
      version: 2,
      title: "Two people",
      objects: [
        { kind: "person", label: "Person one" },
        { kind: "person", label: "Person two" },
      ],
      beats: technicalSource.captions.map((_, index) => [
        { object: index % 2, action: "think", target: null },
      ]),
    };
    expect(() =>
      compileChannelVisualPlanV1(profile, ref(profile), technicalSource, plan),
    ).toThrow(/one recurring person/);
  });
});
