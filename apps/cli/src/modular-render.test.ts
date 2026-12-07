import { describe, expect, it } from "vitest";
import fixture from "../../../examples/video-fixture-props.json" with { type: "json" };
import { VideoManifestSchema } from "@framepilot/schemas";
import { partitionModularManifest, scenePcm } from "./modular-render.ts";

function master(count = 8) {
  const base = VideoManifestSchema.parse(fixture.manifest);
  const assets = Array.from({ length: count }, (_, index) => ({
    schemaVersion: 1,
    id: "audio-" + index,
    kind: "audio",
    mimeType: "audio/wav",
    durationMs: 300,
    sha256: "a".repeat(64),
    sizeBytes: 14444,
    createdAt: "2026-12-07T00:00:00Z",
    provenance: { source: "generated" },
  }));
  let frame = 0;
  const scenes = Array.from({ length: count * 8 }, (_, i) => {
    const episode = Math.floor(i / 8);
    const durationInFrames = 15 + (i % 3);
    const entry = {
      ...base.scenes[0]!,
      scene: {
        ...base.scenes[0]!.scene,
        narration: "Test narration.",
        id:
          "episode-" +
          String(episode + 1).padStart(2, "0") +
          "-scene-" +
          String((i % 8) + 1).padStart(2, "0"),
      },
      startFrame: frame,
      durationInFrames,
      audioAssetId: assets[episode]!.id,
      audioDurationMs: 300,
      captions: [{ id: "cue", startMs: 0, endMs: 300, text: "Test." }],
    };
    frame += durationInFrames;
    return entry;
  });
  return VideoManifestSchema.parse({
    ...base,
    assets,
    scenes,
    durationInFrames: frame,
  });
}

function wav() {
  const bytes = Buffer.alloc(44 + 7200 * 2);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(24000, 24);
  bytes.writeUInt32LE(48000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(14400, 40);
  bytes.fill(1, 44);
  return bytes;
}

describe("modular measured render partition", () => {
  it.each([8, 9, 10])(
    "preserves all approved scene data and timing for %i episodes",
    (count) => {
      const source = master(count);
      const original = structuredClone(source);
      const { episodes } = partitionModularManifest(source);
      expect(episodes).toHaveLength(count);
      expect(new Set(episodes.map((episode) => episode.hash)).size).toBe(count);
      expect(
        episodes.flatMap((episode) =>
          episode.manifest.scenes.map((entry) => ({
            ...entry,
            startFrame: entry.startFrame + episode.startFrame,
          })),
        ),
      ).toEqual(source.scenes);
      expect(
        episodes.reduce(
          (sum, episode) => sum + episode.manifest.durationInFrames,
          0,
        ),
      ).toBe(source.durationInFrames);
      for (const episode of episodes) {
        expect(episode.manifest.scenes[0]?.startFrame).toBe(0);
        expect(episode.manifest.assets).toHaveLength(1);
        expect(episode.manifest.seed).toBe(source.seed);
        expect(episode.manifest.format).toEqual(source.format);
        expect(episode.manifest.theme).toEqual(source.theme);
      }
      expect(partitionModularManifest(source).episodes).toEqual(episodes);
      expect(source).toEqual(original);
    },
  );
  it("rejects incomplete or reordered episodes", () => {
    expect(() => partitionModularManifest(master(7))).toThrow();
    const source = master();
    source.scenes[0]!.scene.id = "wrong";
    expect(() => partitionModularManifest(source)).toThrow("identity changed");
  });
  it("preserves PCM samples exactly and pads only to measured frame boundary", () => {
    const bytes = wav();
    const output = scenePcm(bytes, 15, 30);
    expect(output.length).toBe(24000);
    expect(output.subarray(0, 14400)).toEqual(bytes.subarray(44));
    expect(output.subarray(14400)).toEqual(Buffer.alloc(9600));
    expect(() => scenePcm(bytes, 8, 30)).toThrow();
    expect(() => scenePcm(Buffer.alloc(44), 15, 30)).toThrow();
    const silent = wav();
    silent.fill(0, 44);
    expect(() => scenePcm(silent, 15, 30)).toThrow();
  });
});
