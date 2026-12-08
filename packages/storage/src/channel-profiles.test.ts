import { describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";
import { ChannelProfileV1Schema } from "@framepilot/schemas";
import fixture from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };
import legacy from "../../../examples/brand-preset.json" with { type: "json" };
import { artifactHash } from "./cache.ts";
import { decodeBrandPresetRow } from "./brand-presets.ts";
import {
  ChannelProfileRepository,
  decodeChannelProfileRow,
  readChannelBinding,
} from "./channel-profiles.ts";

const row = () => {
  const preset = ChannelProfileV1Schema.parse(fixture);
  return {
    preset_id: preset.theme.id,
    version: preset.revision,
    preset,
    sha256: artifactHash(preset),
    created_at: new Date("2026-12-08T10:00:00Z"),
  };
};

describe("persistent channel profile boundary", () => {
  it("verifies and detaches the complete profile snapshot", () => {
    const original = row();
    const decoded = decodeChannelProfileRow(original);
    expect(decoded.profile).toEqual(original.preset);
    decoded.profile.channel.visual.allowedAssets.pop();
    expect(original.preset.channel.visual.allowedAssets).toHaveLength(3);
  });

  it("rejects identity, version and digest mismatches", () => {
    for (const patch of [
      { preset_id: "different" },
      { version: 2 },
      { sha256: "0".repeat(64) },
    ])
      expect(() => decodeChannelProfileRow({ ...row(), ...patch })).toThrow(
        /identity or digest/,
      );
  });

  it("retains canonical JSONB key-order independence", () => {
    const original = row();
    const preset = Object.fromEntries(
      Object.entries(original.preset).reverse(),
    );
    expect(decodeChannelProfileRow({ ...original, preset }).sha256).toBe(
      original.sha256,
    );
  });

  it("does not decode legacy presets as profiles or profiles as legacy presets", () => {
    expect(() => decodeBrandPresetRow(row())).toThrow();
    expect(() =>
      decodeChannelProfileRow({
        ...row(),
        preset: legacy,
        preset_id: legacy.theme.id,
        sha256: artifactHash(legacy),
      }),
    ).toThrow();
  });

  it("prepares only the exact reviewed version and fingerprint", async () => {
    const stored = row();
    const query = vi.fn(async () => ({ rows: [stored] }));
    const repo = new ChannelProfileRepository({ query } as unknown as Pool);
    const request = {
      profile: { presetId: stored.preset_id, presetVersion: stored.version },
      topic: "Why networks retry",
      kind: "short",
      format: { width: 1080, height: 1920, fps: 30 },
    };
    const prepared = await repo.prepareVideo(request, stored.sha256);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("WHERE preset_id=$1 AND version=$2"),
      [stored.preset_id, stored.version],
    );
    expect(prepared.profileSha256).toBe(stored.sha256);
    expect(prepared.brief.themeId).toBe(stored.preset_id);
    expect(prepared.narrationSettings).toEqual(stored.preset.channel.narration);
    expect(prepared).not.toHaveProperty("generationSelection");
    await expect(repo.prepareVideo(request, "0".repeat(64))).rejects.toThrow(
      /digest mismatch/,
    );
  });
});

describe("channel revision binding reads", () => {
  it("uses the immutable revision join and validates the stored digest", async () => {
    const stored = row();
    const query = vi.fn(async () => ({ rows: [stored] }));
    const db = { query } as unknown as Pool;
    expect(await readChannelBinding(db, "revision-1")).toEqual(
      decodeChannelProfileRow(stored),
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("p.version=b.version"),
      ["revision-1"],
    );
    stored.sha256 = "0".repeat(64);
    await expect(readChannelBinding(db, "revision-1")).rejects.toThrow(
      /identity or digest/,
    );
  });

  it("does not resolve a missing channel binding through latest", async () => {
    const query = vi.fn(async () => ({ rows: [] }));
    const db = { query } as unknown as Pool;
    expect(await readChannelBinding(db, "revision-1")).toBeUndefined();
    expect(query).toHaveBeenCalledTimes(1);
    await expect(readChannelBinding(db, "../unsafe")).rejects.toThrow();
    expect(query).toHaveBeenCalledTimes(1);
  });
});
