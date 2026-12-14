import { describe, expect, it } from "vitest";
import {
  CreatorChannelV1Schema,
  CreatorThemeReferenceV1Schema,
  resolveCreatorChannelThemeV1,
} from "./creator-channel.ts";

const architecture = {
  presetId: "systems-of-tomorrow",
  presetVersion: 1,
  sha256: "a".repeat(64),
};
const illustrated = {
  presetId: "systems-illustrated",
  presetVersion: 2,
  sha256: "b".repeat(64),
};
const channel = {
  schemaVersion: 1,
  id: "systems",
  name: "Systems of Tomorrow",
  themes: [architecture, illustrated],
  defaultPresetId: architecture.presetId,
};

describe("creator channel grouping", () => {
  it("uses the reviewed default or explicitly selected exact version", () => {
    expect(resolveCreatorChannelThemeV1(channel)).toEqual(architecture);
    expect(resolveCreatorChannelThemeV1(channel, illustrated)).toEqual(
      illustrated,
    );
    expect(CreatorChannelV1Schema.parse(channel)).toEqual(channel);
  });

  it("supports one theme and rejects an empty roster", () => {
    expect(
      resolveCreatorChannelThemeV1({ ...channel, themes: [architecture] }),
    ).toEqual(architecture);
    expect(
      CreatorChannelV1Schema.safeParse({ ...channel, themes: [] }).success,
    ).toBe(false);
  });

  it("does not mistake versions of one theme for distinct themes", () => {
    expect(
      CreatorChannelV1Schema.safeParse({
        ...channel,
        themes: [architecture, { ...architecture, presetVersion: 2 }],
      }).success,
    ).toBe(false);
  });

  it("rejects a default outside the channel", () => {
    expect(
      CreatorChannelV1Schema.safeParse({
        ...channel,
        defaultPresetId: "the-human-paradox",
      }).success,
    ).toBe(false);
  });

  it.each([
    { ...architecture, presetVersion: 2 },
    { ...architecture, sha256: "c".repeat(64) },
    { ...architecture, presetId: "the-human-paradox" },
  ])("rejects stale or nonmember references without fallback", (requested) => {
    expect(() => resolveCreatorChannelThemeV1(channel, requested)).toThrow();
  });

  it("stores references only, not duplicate settings or paid permissions", () => {
    expect(
      CreatorThemeReferenceV1Schema.safeParse({
        ...architecture,
        authorized: true,
      }).success,
    ).toBe(false);
    expect(
      CreatorChannelV1Schema.safeParse({ ...channel, palette: ["#000000"] })
        .success,
    ).toBe(false);
  });
});
