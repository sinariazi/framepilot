import { describe, expect, it } from "vitest";
import { ILLUSTRATION_MOTIONS, VideoManifestSchema } from "@framepilot/schemas";
import { illustrationCamera } from "./illustration-camera.ts";
import {
  illustrationLayout,
  validateIllustratedManifest,
} from "./illustration-contracts.ts";
import { illustrationEditFixture } from "../../schemas/src/illustration-edit-fixture.ts";
import { replaceSceneIllustration } from "@framepilot/schemas";

describe("bounded illustration camera", () => {
  it("preserves static legacy geometry and does not add default binding fields", () => {
    for (const frame of [0, 30, 59]) {
      expect(illustrationCamera(undefined, frame, 60)).toEqual({
        scale: 1,
        xFraction: 0,
      });
      expect(illustrationCamera("static", frame, 60)).toEqual({
        scale: 1,
        xFraction: 0,
      });
    }
    const { manifest, request, image } = illustrationEditFixture();
    const next = replaceSceneIllustration(manifest, request, "next", image);
    expect(VideoManifestSchema.parse(next).scenes[0]?.illustration).toEqual({
      assetId: image.id,
      fit: "contain",
    });
  });
  it.each(ILLUSTRATION_MOTIONS)(
    "keeps %s deterministic and covers the image viewport",
    (motion) => {
      for (const [width, height] of [
        [1920, 1080],
        [1080, 1920],
      ] as const)
        for (const [iw, ih] of [
          [512, 512],
          [768, 256],
          [256, 768],
        ] as const) {
          const l = illustrationLayout(width, height, iw, ih);
          for (const duration of [1, 2, 60, 1800])
            for (const frame of [0, Math.floor(duration / 2), duration - 1]) {
              const p = illustrationCamera(motion, frame, duration);
              expect(p).toEqual(illustrationCamera(motion, frame, duration));
              expect(p.scale).toBeGreaterThanOrEqual(1);
              expect(p.scale).toBeLessThanOrEqual(1.18);
              expect(Math.abs(p.xFraction)).toBeLessThanOrEqual(
                (p.scale - 1) / 2 + 1e-10,
              );
              expect(
                l.left + ((1 - p.scale) * l.width) / 2 + p.xFraction * l.width,
              ).toBeLessThanOrEqual(l.left + 1e-7);
              expect(
                l.left + ((1 + p.scale) * l.width) / 2 + p.xFraction * l.width,
              ).toBeGreaterThanOrEqual(l.left + l.width - 1e-7);
            }
        }
    },
  );
  it("has opposite zoom and pan endpoints", () => {
    expect(illustrationCamera("push-in", 0, 60)).toEqual({
      scale: 1,
      xFraction: 0,
    });
    expect(illustrationCamera("push-in", 59, 60).scale).toBeCloseTo(1.18);
    expect(illustrationCamera("pull-out", 0, 60).scale).toBeCloseTo(1.18);
    expect(illustrationCamera("pull-out", 59, 60).scale).toBeCloseTo(1);
    expect(illustrationCamera("pan-left", 0, 60).xFraction).toBeLessThan(0);
    expect(illustrationCamera("pan-left", 59, 60).xFraction).toBeGreaterThan(0);
    expect(illustrationCamera("pan-right", 0, 60).xFraction).toBeGreaterThan(0);
    expect(illustrationCamera("pan-right", 59, 60).xFraction).toBeLessThan(0);
  });
  it("accepts only typed motion in illustrated manifests", () => {
    const { manifest, request, image } = illustrationEditFixture();
    const next = replaceSceneIllustration(
      manifest,
      { ...request, motion: "push-in" },
      "next",
      image,
    );
    const silent = {
      ...next,
      assets: [image],
      scenes: next.scenes.map((e) => ({
        ...e,
        audioAssetId: undefined,
        audioDurationMs: undefined,
        captions: [],
      })),
    };
    expect(
      validateIllustratedManifest(silent).scenes[0]?.illustration?.motion,
    ).toBe("push-in");
    for (const motion of ["custom", null, { scale: 10 }]) {
      expect(
        VideoManifestSchema.safeParse({
          ...silent,
          scenes: [
            {
              ...silent.scenes[0],
              illustration: { ...silent.scenes[0]!.illustration, motion },
            },
          ],
        }).success,
      ).toBe(false);
    }
  });
});
