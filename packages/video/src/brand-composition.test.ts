import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { compileBrandRenderPlan } from "@framepilot/timeline";
import { brandFixtureProps } from "./brand-fixture.ts";
import {
  brandCompositionInputs,
  brandCompositionMetadata,
  isBrandFadeStart,
} from "./brand-composition-contracts.ts";
import {
  BrandCaption,
  BrandTitleCard,
  brandCaptionTokens,
} from "./BrandComposition.tsx";

function fixture(narrated = false) {
  const { content, preset } = structuredClone(brandFixtureProps.plan);
  if (narrated) {
    content.assets = [
      {
        schemaVersion: 1,
        id: "audio-fixture",
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: 2000,
        sha256: "a".repeat(64),
        sizeBytes: 96044,
        createdAt: "2026-12-04T10:00:00Z",
        provenance: { source: "built-in" },
      },
    ];
    const entry = content.scenes[0]!;
    entry.scene.narration = "Narration fixture.";
    entry.audioAssetId = "audio-fixture";
    entry.audioDurationMs = 2000;
    entry.captions = [
      { id: "cue", startMs: 500, endMs: 2000, text: "Narration fixture." },
    ];
  }
  return compileBrandRenderPlan(content, preset);
}

describe("branded composition", () => {
  it("uses the full duration and preserves the original content clock", () => {
    const plan = fixture();
    const before = structuredClone(plan);
    const { visuals, narration } = brandCompositionInputs(plan);
    expect(visuals.scenes[0]?.startFrame).toBe(0);
    expect(visuals.scenes[0]?.transition).toEqual({
      type: "fade",
      durationFrames: 12,
    });
    expect(narration).toBeUndefined();
    expect(brandCompositionMetadata(plan).durationInFrames).toBe(210);
    expect(plan).toEqual(before);
  });

  it("covers only global zero-opacity fade endpoints", () => {
    const plan = fixture();
    for (const frame of [0, 59, 61, 71, 149, 150, 209])
      expect(isBrandFadeStart(plan, frame)).toBe(false);
    expect(isBrandFadeStart(plan, 60)).toBe(true);
    const { content, preset } = fixture();
    const entry = content.scenes[0]!;
    content.scenes.push({
      ...entry,
      scene: { ...entry.scene, id: "second" },
      startFrame: 90,
    });
    content.durationInFrames = 180;
    const multi = compileBrandRenderPlan(content, preset);
    expect(isBrandFadeStart(multi, 150)).toBe(true);
    expect(isBrandFadeStart(multi, 151)).toBe(false);
    expect(isBrandFadeStart(multi, 240)).toBe(false);
    const cut = compileBrandRenderPlan(content, {
      ...preset,
      transition: { type: "cut" },
    });
    expect(isBrandFadeStart(cut, 60)).toBe(false);
    expect(isBrandFadeStart(cut, 150)).toBe(false);
  });

  it("preserves narration assets and cue timing", () => {
    const plan = fixture(true);
    for (const mode of ["burned-in", "sidecar"] as const) {
      const { visuals, narration } = brandCompositionInputs(plan, mode);
      expect(visuals.assets).toEqual([]);
      expect(visuals.scenes[0]?.captions).toEqual([]);
      expect(narration?.assets).toEqual(plan.content.assets);
      expect(narration?.scenes[0]?.captions).toEqual(
        plan.content.scenes[0]?.captions,
      );
      expect(narration?.scenes[0]?.audioDurationMs).toBe(2000);
      expect(brandCompositionMetadata(plan, mode).props).toEqual({
        plan,
        captionMode: mode,
      });
    }
  });

  it("rejects omitted narration mode and invalid content capabilities", () => {
    expect(() => brandCompositionInputs(fixture(true))).toThrow();
    expect(() => brandCompositionInputs(fixture(), "burned-in")).toThrow();
    const plan = fixture();
    plan.content.componentVersion = "unknown";
    expect(() => brandCompositionInputs(plan)).toThrow(/component version/);
  });

  it("retains a valid illustrated scene and its camera motion", () => {
    const { content, preset } = fixture(true);
    content.assets.push({
      schemaVersion: 1,
      id: "image-fixture",
      kind: "image",
      mimeType: "image/png",
      sha256: "b".repeat(64),
      sizeBytes: 1024,
      width: 256,
      height: 256,
      createdAt: "2026-12-04T10:00:00Z",
      provenance: {
        source: "generated",
        provider: "comfyui",
        license: "Fixture",
      },
    });
    const entry = content.scenes[0]!;
    entry.assetIds = ["image-fixture"];
    entry.illustration = {
      assetId: "image-fixture",
      fit: "contain",
      motion: "push-in",
    };
    const plan = compileBrandRenderPlan(content, preset);
    const { visuals, narration } = brandCompositionInputs(plan, "sidecar");
    expect(visuals.scenes[0]?.illustration).toEqual(entry.illustration);
    expect(visuals.assets.map((asset) => asset.id)).toEqual(["image-fixture"]);
    expect(narration?.assets.map((asset) => asset.id)).toEqual([
      "audio-fixture",
    ]);
  });

  it("maps only bounded caption fonts, sizes and literal colors", () => {
    const { preset } = fixture();
    for (const [size, maximum] of [
      ["compact", 36],
      ["standard", 48],
      ["large", 64],
    ] as const) {
      const tokens = brandCaptionTokens(
        { ...preset.captions, font: "mono", size },
        preset.theme,
      );
      expect(tokens.maximum).toBe(maximum);
      expect(tokens.backgroundColor).toBe(preset.captions.background);
      expect(tokens.color).toBe(preset.captions.foreground);
      expect(tokens.fontFamily).toContain("monospace");
    }
  });

  it("renders styled literal captions in both orientations", () => {
    const { preset } = fixture();
    for (const format of [
      { width: 1920, height: 1080, fps: 30 },
      { width: 1080, height: 1920, fps: 30 },
    ] as const) {
      const markup = renderToStaticMarkup(
        BrandCaption({
          text: "Caption <literal>",
          theme: preset.theme,
          format,
          style: { ...preset.captions, font: "serif", size: "large" },
        }),
      );
      expect(markup).toContain("Caption &lt;literal&gt;");
      expect(markup).toContain("Georgia");
      expect(markup).toContain(preset.captions.background);
      expect(markup).toContain(preset.captions.foreground);
    }
  });

  it("renders title card text literally with selected theme", () => {
    const { preset, content } = fixture();
    const markup = renderToStaticMarkup(
      BrandTitleCard({
        card: { headline: "Intro <literal>", subheadline: "Supporting text" },
        theme: preset.theme,
        format: content.format,
      }),
    );
    expect(markup).toContain("Intro &lt;literal&gt;");
    expect(markup).toContain("Supporting text");
    expect(markup).toContain(preset.theme.accent);
  });
});
