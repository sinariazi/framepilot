import { describe, expect, it } from "vitest";
import {
  NativeThemeV1Schema,
  CreateNativeVideoRequestSchema,
  BrandPresetSchema,
  ChannelProfileV1Schema,
} from "@framepilot/schemas";
import themeInput from "../../../examples/theme.json" with { type: "json" };
import briefInput from "../../../examples/creative-brief.json" with { type: "json" };
import brand from "../../../examples/brand-preset.json" with { type: "json" };
import profile from "../../../examples/channel-the-human-paradox.json" with { type: "json" };
import { artifactHash } from "./cache.ts";
import { decodeNativeThemeRow } from "./creator-native-themes.ts";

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
