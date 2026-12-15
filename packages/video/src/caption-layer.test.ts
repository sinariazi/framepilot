import { describe, expect, it } from "vitest";
import { activeCaption, CaptionLayer } from "./CaptionLayer.tsx";
import { BrandCaption } from "./BrandCaption.tsx";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ThemeSchema,
  nativeBrandPresentationFromPreset,
} from "@framepilot/schemas";
import themeInput from "../../../examples/theme.json" with { type: "json" };
import brand from "../../../examples/brand-preset.json" with { type: "json" };
const cues = [
  { id: "a", startMs: 0, endMs: 2560, text: "First" },
  { id: "b", startMs: 2560, endMs: 6360, text: "Second" },
];
describe("caption overlay timing", () => {
  it("switches at exclusive frame boundaries", () => {
    expect(activeCaption(cues, 76, 30)?.id).toBe("a");
    expect(activeCaption(cues, 77, 30)?.id).toBe("b");
    expect(activeCaption(cues, 190, 30)?.id).toBe("b");
    expect(activeCaption(cues, 191, 30)).toBeUndefined();
  });
  it("does not show cues in gaps", () => {
    expect(
      activeCaption(
        [{ id: "a", startMs: 1000, endMs: 2000, text: "A" }],
        0,
        30,
      ),
    ).toBeUndefined();
    expect(
      activeCaption(
        [{ id: "a", startMs: 1000, endMs: 2000, text: "A" }],
        30,
        30,
      )?.id,
    ).toBe("a");
  });
});

describe("native brand caption overlay", () => {
  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ] as const) {
    it(
      format.width +
        " uses the exact existing brand renderer only when opted in",
      () => {
        const theme = ThemeSchema.parse(themeInput);
        const input = { text: "A measured caption.", format };
        const defaultMarkup = renderToStaticMarkup(
          createElement(CaptionLayer, input),
        );
        expect(
          renderToStaticMarkup(
            createElement(CaptionLayer, { ...input, theme }),
          ),
        ).toBe(defaultMarkup);
        const brandPresentation = nativeBrandPresentationFromPreset(
          {
            ...brand,
            captions: {
              background: "#F7EFE3",
              foreground: "#302D2A",
              font: "serif",
              size: "large",
            },
          },
          "a".repeat(64),
        );
        const branded = ThemeSchema.parse({ ...theme, brandPresentation });
        const actual = renderToStaticMarkup(
          createElement(CaptionLayer, { ...input, theme: branded }),
        );
        expect(actual).toBe(
          renderToStaticMarkup(
            createElement(BrandCaption, {
              ...input,
              theme: branded,
              style: brandPresentation.captions,
            }),
          ),
        );
        expect(actual).toContain("background-color:#F7EFE3");
        expect(actual).not.toBe(defaultMarkup);
      },
    );
  }
});
