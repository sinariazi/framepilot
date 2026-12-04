import { describe, expect, it } from "vitest";
import { BrandPresetSchema } from "@framepilot/schemas";
import fixture from "../../../examples/brand-preset.json" with { type: "json" };
import { artifactHash } from "./cache.ts";
import { decodeBrandPresetRow } from "./brand-presets.ts";

const row = () => {
  const preset = BrandPresetSchema.parse(fixture);
  return {
    preset_id: preset.theme.id,
    version: preset.revision,
    preset,
    sha256: artifactHash(preset),
    created_at: new Date("2026-12-04T10:00:00Z"),
  };
};

describe("stored brand preset integrity", () => {
  it("verifies and detaches the stored preset", () => {
    const original = row();
    const decoded = decodeBrandPresetRow(original);
    expect(decoded.preset).toEqual(original.preset);
    expect(decoded.sha256).toBe(original.sha256);
    expect(decoded.createdAt).toBe("2026-12-04T10:00:00.000Z");
    decoded.preset.theme.name = "Changed";
    expect(original.preset.theme.name).toBe("Documentary Ink");
  });

  it("rejects a mismatched identity, version or hash", () => {
    for (const patch of [
      { preset_id: "different" },
      { version: 2 },
      { sha256: "a".repeat(64) },
    ])
      expect(() => decodeBrandPresetRow({ ...row(), ...patch })).toThrow(
        /identity or digest/,
      );
  });

  it("rejects invalid stored JSON even with its matching hash", () => {
    const preset = { ...row().preset, css: "display:none" };
    expect(() =>
      decodeBrandPresetRow({ ...row(), preset, sha256: artifactHash(preset) }),
    ).toThrow();
  });

  it("accepts reordered JSON keys with the same canonical hash", () => {
    const original = row();
    const preset = Object.fromEntries(
      Object.entries(original.preset).reverse(),
    );
    expect(decodeBrandPresetRow({ ...original, preset }).sha256).toBe(
      original.sha256,
    );
  });
});
