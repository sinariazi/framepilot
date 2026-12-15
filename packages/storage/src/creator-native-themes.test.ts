import { describe, expect, it, vi } from "vitest";
import {
  NativeThemeV1Schema,
  nativeBrandPresentationFromPreset,
  NativeBrandPresentationV1Schema,
  CreateNativeVideoRequestSchema,
  BrandPresetSchema,
  ChannelProfileV1Schema,
} from "@framepilot/schemas";
import themeInput from "../../../examples/theme.json" with { type: "json" };
import briefInput from "../../../examples/creative-brief.json" with { type: "json" };
import brand from "../../../examples/brand-preset.json" with { type: "json" };
import profile from "../../../examples/channel-the-human-paradox.json" with { type: "json" };
import { artifactHash } from "./cache.ts";
import {
  assertNativeBrandPresentation,
  decodeNativeThemeRow,
} from "./creator-native-themes.ts";

const preset = NativeThemeV1Schema.parse({
  schemaVersion: 1,
  nativeWorkflow: 1,
  revision: 1,
  theme: themeInput,
});
const row = {
  preset_id: preset.theme.id,
  version: 1,
  preset,
  sha256: artifactHash(preset),
  created_at: new Date("2026-12-14T20:00:00Z"),
};
const request = {
  title: "Native test",
  brief: { ...briefInput, themeId: preset.theme.id, targetDurationSec: 60 },
  reference: {
    presetId: preset.theme.id,
    presetVersion: 1,
    sha256: row.sha256,
  },
};
describe("native theme production contract", () => {
  it("verifies and detaches the existing immutable record", () => {
    const result = decodeNativeThemeRow(row);
    expect(result.preset).toEqual(preset);
    result.preset.theme.name = "Changed";
    expect(row.preset.theme.name).not.toBe("Changed");
    expect(() =>
      decodeNativeThemeRow({ ...row, sha256: "0".repeat(64) }),
    ).toThrow(/digest mismatch/);
    expect(() => decodeNativeThemeRow({ ...row, version: 2 })).toThrow(
      /digest mismatch/,
    );
  });
  it("does not interpret legacy or channel profiles as native themes", () => {
    expect(NativeThemeV1Schema.safeParse(brand).success).toBe(false);
    expect(NativeThemeV1Schema.safeParse(profile).success).toBe(false);
    expect(BrandPresetSchema.safeParse(preset).success).toBe(false);
    expect(ChannelProfileV1Schema.safeParse(preset).success).toBe(false);
    expect(
      NativeThemeV1Schema.safeParse({ ...preset, character: "person" }).success,
    ).toBe(false);
  });
  it("uses the established duration and theme identity constraints", () => {
    expect(CreateNativeVideoRequestSchema.safeParse(request).success).toBe(
      true,
    );
    expect(
      CreateNativeVideoRequestSchema.safeParse({
        ...request,
        channelId: "systems",
        automaticPrivateExport: true,
      }).success,
    ).toBe(true);
    expect(
      CreateNativeVideoRequestSchema.safeParse({
        ...request,
        brief: { ...request.brief, targetDurationSec: 900 },
        automaticPrivateExport: true,
      }).success,
    ).toBe(false);
    expect(
      CreateNativeVideoRequestSchema.safeParse({
        ...request,
        brief: { ...request.brief, targetDurationSec: 900 },
      }).success,
    ).toBe(true);
    expect(
      CreateNativeVideoRequestSchema.safeParse({
        ...request,
        brief: { ...request.brief, targetDurationSec: 180 },
      }).success,
    ).toBe(false);
    expect(
      CreateNativeVideoRequestSchema.safeParse({
        ...request,
        brief: { ...request.brief, themeId: "other" },
      }).success,
    ).toBe(false);
    expect(
      CreateNativeVideoRequestSchema.safeParse({
        ...request,
        generationSelection: { provider: "vercel-ai-gateway" },
      }).success,
    ).toBe(false);
  });
});

describe("native brand presentation identity", () => {
  const legacy = BrandPresetSchema.parse(brand);
  const digest = artifactHash(legacy);
  const sourceRow = {
    preset_id: legacy.theme.id,
    version: legacy.revision,
    preset: legacy,
    sha256: digest,
    created_at: row.created_at,
  };
  const attached = {
    ...preset.theme,
    brandPresentation: nativeBrandPresentationFromPreset(legacy, digest),
  };
  const database = (rows: unknown[]) => {
    const query = vi.fn().mockResolvedValue({ rows });
    return {
      query,
      db: { query } as unknown as Parameters<
        typeof assertNativeBrandPresentation
      >[0],
    };
  };
  it("verifies the exact source version and both consumed fields, without rewriting legacy records", async () => {
    const { db, query } = database([sourceRow]);
    await assertNativeBrandPresentation(db, attached);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("NOT (preset ? 'nativeWorkflow')"),
      [legacy.theme.id, legacy.revision],
    );
    expect(attached.brandPresentation.captions).toEqual(legacy.captions);
    expect(attached.brandPresentation.transition).toEqual(legacy.transition);
    expect(attached.brandPresentation).not.toHaveProperty("intro");
    expect(attached.brandPresentation).not.toHaveProperty("character");
    expect(artifactHash(BrandPresetSchema.parse(legacy))).toBe(digest);
    expect(NativeThemeV1Schema.parse(preset)).toEqual(preset);
    expect(
      BrandPresetSchema.safeParse({
        ...legacy,
        theme: {
          ...legacy.theme,
          brandPresentation: attached.brandPresentation,
        },
      }).success,
    ).toBe(false);
  });
  it("rejects a missing source, wrong digest, altered captions and altered transition", async () => {
    await expect(
      assertNativeBrandPresentation(database([]).db, attached),
    ).rejects.toThrow(/version conflict/);
    const original = attached.brandPresentation;
    for (const modified of [
      { ...original, source: { ...original.source, sha256: "0".repeat(64) } },
      {
        ...original,
        captions: {
          ...original.captions,
          foreground:
            original.captions.foreground === "#FFFFFF" ? "#000000" : "#FFFFFF",
        },
      },
      {
        ...original,
        transition:
          original.transition.type === "cut"
            ? { type: "fade", durationMs: 400 }
            : { type: "cut" },
      },
    ]) {
      await expect(
        assertNativeBrandPresentation(database([sourceRow]).db, {
          ...attached,
          brandPresentation: NativeBrandPresentationV1Schema.parse(modified),
        }),
      ).rejects.toThrow(/version conflict/);
    }
  });
  it("does not query brand records for ordinary native themes", async () => {
    const { db, query } = database([]);
    await assertNativeBrandPresentation(db, preset.theme);
    expect(query).not.toHaveBeenCalled();
  });
});
