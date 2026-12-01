import { describe, expect, it } from "vitest";
import { VideoManifestSchema } from "@framepilot/schemas";
import portrait from "../../../examples/video-portrait-props.json";
import { fixtureProps } from "./fixture.ts";
import { compositionMetadata, validateRenderManifest } from "./contracts.ts";
import {
  entranceProgress,
  easeOutCubic,
  fadeOpacity,
  frameProgress,
  revealText,
} from "./animation.ts";
import { headlineFontSize, safeBounds, themeTokens } from "./layout.ts";

const fixture = () => structuredClone(fixtureProps.manifest);

describe("render foundation", () => {
  it("validates the landscape fixture and derives exact composition metadata", () => {
    expect(VideoManifestSchema.safeParse(fixture()).success).toBe(true);
    expect(compositionMetadata(fixture())).toMatchObject({
      width: 1920,
      height: 1080,
      fps: 30,
      durationInFrames: 90,
    });
  });
  it("derives portrait metadata from input props instead of fixed defaults", () => {
    expect(compositionMetadata(portrait.manifest)).toMatchObject({
      width: 1080,
      height: 1920,
      fps: 24,
      durationInFrames: 48,
    });
  });
  it("rejects injected scene execution fields and unregistered components at the render boundary", () => {
    const value = fixture();
    const entry = value.scenes[0]!;
    for (const scene of [
      { ...entry.scene, props: { ...entry.scene.props, code: "arbitrary()" } },
      { ...entry.scene, type: "custom-component" },
    ]) {
      expect(() =>
        validateRenderManifest({
          ...value,
          scenes: [{ ...entry, scene }, ...value.scenes.slice(1)],
        }),
      ).toThrow("Invalid render manifest");
    }
  });
  it("rejects arbitrary CSS and remote font tokens at the render boundary", () => {
    const value = fixture();
    for (const theme of [
      { ...value.theme, background: "url(https://example.invalid/image)" },
      { ...value.theme, font: "https://example.invalid/font" },
    ]) {
      expect(() => validateRenderManifest({ ...value, theme })).toThrow(
        "Invalid render manifest",
      );
    }
  });
  it("rejects invalid frame totals", () => {
    expect(() =>
      validateRenderManifest({ ...fixture(), durationInFrames: 89 }),
    ).toThrow("Invalid render manifest");
  });
  it("rejects unsupported component versions", () => {
    expect(() =>
      validateRenderManifest({ ...fixture(), componentVersion: "unknown" }),
    ).toThrow("Unsupported component version");
  });
  it("accepts valid stick-figure scene types after registry implementation", () => {
    const value = fixture();
    value.scenes[0]!.scene = {
      id: "intro",
      type: "stick-figure",
      estimatedDurationSec: 3,
      narration: "",
      props: {
        character: "person",
        pose: "standing",
        emotion: "neutral",
        animation: "idle",
      },
    };
    expect(validateRenderManifest(value).scenes[0]?.scene.type).toBe(
      "stick-figure",
    );
  });
  it("rejects captions rather than silently omitting them", () => {
    const value = fixture();
    value.scenes[0]!.captions.push({
      id: "c1",
      startMs: 0,
      endMs: 1000,
      text: "Caption",
    });
    expect(() => validateRenderManifest(value)).toThrow("silent, asset-free");
  });
  it("clamps frame progress and handles a one-frame animation", () => {
    expect(frameProgress(-1, 0, 10)).toBe(0);
    expect(frameProgress(5, 0, 10)).toBe(0.5);
    expect(frameProgress(11, 0, 10)).toBe(1);
    expect(entranceProgress(0, 30, 1)).toBe(1);
  });
  it("produces deterministic and bounded easing", () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(entranceProgress(4, 30, 90)).toBe(entranceProgress(4, 30, 90));
    expect(entranceProgress(89, 30, 90)).toBe(1);
  });
  it("reveals text without splitting surrogate pairs", () => {
    expect(revealText("A😀B", 0)).toBe("");
    expect(revealText("A😀B", 2 / 3)).toBe("A😀");
    expect(revealText("A😀B", 1)).toBe("A😀B");
  });
  it("keeps fades within scene-local frame bounds", () => {
    expect(fadeOpacity(0, 10)).toBe(0);
    expect(fadeOpacity(9, 10)).toBe(1);
    expect(fadeOpacity(0, 1)).toBe(1);
  });
  it("provides bounded safe areas in both formats", () => {
    expect(safeBounds(fixture().format)).toMatchObject({
      padding: 86,
      width: 1748,
      height: 908,
      portrait: false,
    });
    expect(
      safeBounds(compositionMetadata(portrait.manifest).props.manifest.format),
    ).toMatchObject({ padding: 86, width: 908, height: 1748, portrait: true });
  });
  it("reduces long headline sizes and maps font tokens to trusted local families", () => {
    const format = fixture().format;
    expect(headlineFontSize("A short title", format)).toBeGreaterThan(
      headlineFontSize("x".repeat(140), format),
    );
    expect(themeTokens(fixture().theme).fontFamily).toContain("Arial");
  });
});
