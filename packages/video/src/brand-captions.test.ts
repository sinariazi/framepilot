import { describe, expect, it } from "vitest";
import { compileBrandRenderPlan } from "@framepilot/timeline";
import { brandFixtureProps } from "./brand-fixture.ts";
import { brandVideoCaptions } from "./brand-captions.ts";

function fixture(fps: 24 | 30 | 60 = 30) {
  const { content, preset } = structuredClone(brandFixtureProps.plan);
  content.format.fps = fps;
  content.assets = [
    {
      schemaVersion: 1,
      id: "audio-fixture",
      kind: "audio",
      mimeType: "audio/wav",
      durationMs: 1000,
      sha256: "a".repeat(64),
      sizeBytes: 48044,
      createdAt: "2026-12-04T10:00:00Z",
      provenance: { source: "built-in" },
    },
  ];
  const duration = fps + 1;
  const entry = {
    ...content.scenes[0]!,
    scene: { ...content.scenes[0]!.scene, narration: "Fixture narration." },
    durationInFrames: duration,
    audioAssetId: "audio-fixture",
    audioDurationMs: 1000,
    captions: [
      { id: "cue", startMs: 100, endMs: 1000, text: "First & second." },
    ],
    transition: { type: "cut" as const },
  };
  content.scenes = [
    entry,
    {
      ...entry,
      scene: { ...entry.scene, id: "second" },
      startFrame: duration,
    },
    {
      ...entry,
      scene: { ...entry.scene, id: "third" },
      startFrame: duration * 2,
    },
  ];
  content.durationInFrames = duration * 3;
  return compileBrandRenderPlan(content, preset);
}

describe("branded subtitle sidecars", () => {
  it.each([24, 30, 60] as const)(
    "rounds absolute scene starts once at %i fps",
    (fps) => {
      const plan = fixture(fps);
      const before = structuredClone(plan);
      const output = brandVideoCaptions(plan);
      expect(output.cues).toEqual(
        plan.scenes.map((range) => {
          const start = Math.round((range.startFrame * 1000) / fps);
          return {
            startMs: start + 100,
            endMs: start + 1000,
            text: "First & second.",
          };
        }),
      );
      expect(plan).toEqual(before);
    },
  );

  it("writes exact SRT and VTT text without title card cues", () => {
    const output = brandVideoCaptions(fixture());
    expect(output.srt).toBe(
      "1\n00:00:02,100 --> 00:00:03,000\nFirst & second.\n\n" +
        "2\n00:00:03,133 --> 00:00:04,033\nFirst & second.\n\n" +
        "3\n00:00:04,167 --> 00:00:05,067\nFirst & second.\n",
    );
    expect(output.vtt).toBe(
      "WEBVTT\n\n" +
        "00:00:02.100 --> 00:00:03.000\nFirst &amp; second.\n\n" +
        "00:00:03.133 --> 00:00:04.033\nFirst &amp; second.\n\n" +
        "00:00:04.167 --> 00:00:05.067\nFirst &amp; second.\n",
    );
  });

  it("does not shift cues for an outro-only plan", () => {
    const { content, preset } = fixture();
    const { intro, ...outroOnly } = preset;
    expect(intro).toBeDefined();
    const plan = compileBrandRenderPlan(content, outroOnly);
    expect(brandVideoCaptions(plan).cues[0]?.startMs).toBe(100);
    expect(plan.outroFrames).toBe(60);
  });

  it("rejects unsafe caption text and invalid global ranges", () => {
    const plan = fixture();
    for (const text of ["<script>", "bad --> cue", "bad\ncue"]) {
      const changed = structuredClone(plan);
      changed.content.scenes[0]!.captions[0]!.text = text;
      expect(() => brandVideoCaptions(changed)).toThrow();
    }
    const changed = structuredClone(plan);
    changed.scenes[1]!.startFrame++;
    expect(() => brandVideoCaptions(changed)).toThrow();
  });

  it("rejects silent plans rather than generating misleading sidecars", () => {
    expect(() => brandVideoCaptions(brandFixtureProps.plan)).toThrow();
  });
});
