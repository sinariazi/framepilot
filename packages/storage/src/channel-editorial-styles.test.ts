import { describe, expect, it } from "vitest";
import {
  ChannelEditorialStyleV1Schema,
  StoredCreatorChannelV1Schema,
  editorialStyleMatchesChannel,
} from "@framepilot/schemas";
import { artifactHash } from "./cache.ts";
import { decodeEditorialStyleRow } from "./channel-editorial-styles.ts";
import { editorialStyleFixture } from "./channel-editorial-style.fixture.ts";

const channel = StoredCreatorChannelV1Schema.parse({
  channel: { schemaVersion: 1, id: "fixture", name: "Fixture",
    defaultPresetId: "theme", themes: [{ presetId: "theme", presetVersion: 1, sha256: "a".repeat(64) }] },
  editVersion: 1,
});
const style = editorialStyleFixture(channel);
describe("immutable channel editorial style", () => {
  it("binds every exact theme and channel edit version", () => {
    expect(editorialStyleMatchesChannel(style, channel)).toBe(true);
    expect(editorialStyleMatchesChannel(style, { ...channel, editVersion: 2 })).toBe(false);
    expect(editorialStyleMatchesChannel(style, {
      ...channel, channel: { ...channel.channel, themes: [{
        ...channel.channel.themes[0]!, sha256: "b".repeat(64),
      }] },
    })).toBe(false);
  });
  it("rejects duplicated themes and unrecognized executable fields", () => {
    expect(ChannelEditorialStyleV1Schema.safeParse({
      ...style, themeStyles: [style.themeStyles[0], style.themeStyles[0]],
    }).success).toBe(false);
    expect(ChannelEditorialStyleV1Schema.safeParse({ ...style, script: "code" }).success).toBe(false);
  });
  it("verifies the persisted exact digest and identity", () => {
    const row = { channel_id: style.channelId, version: style.version, style,
      sha256: artifactHash(style), created_at: new Date("2026-12-17T00:00:00Z") };
    expect(decodeEditorialStyleRow(row).style).toEqual(style);
    expect(() => decodeEditorialStyleRow({ ...row, version: 2 })).toThrow(/digest mismatch/);
    expect(() => decodeEditorialStyleRow({ ...row, sha256: "0".repeat(64) })).toThrow(/digest mismatch/);
  });
});
