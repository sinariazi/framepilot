import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ILLUSTRATED_ASSET_KINDS_V1,
  IllustratedAssetV1,
  type IllustratedAssetKindV1,
} from "./IllustratedAssetV1.tsx";

const palette = {
  background: "#FFFFFF",
  foreground: "#202020",
  accent: "#147A80",
};

function render(kind: IllustratedAssetKindV1) {
  return renderToStaticMarkup(
    createElement(
      "svg",
      null,
      createElement(IllustratedAssetV1, { kind, ...palette }),
    ),
  );
}

describe("versioned original illustrated assets", () => {
  it.each(ILLUSTRATED_ASSET_KINDS_V1)(
    "renders deterministic safe local geometry for %s",
    (kind) => {
      const markup = render(kind);
      expect(markup).toContain("<path");
      expect(markup).toContain(palette.foreground);
      expect(markup).toContain(palette.accent);
      expect(markup).toBe(render(kind));
      expect(markup).not.toMatch(
        /<script|<image|<foreignObject|href=|<style|url\(/i,
      );
    },
  );

  it("uses distinct artwork for each asset", () => {
    expect(new Set(ILLUSTRATED_ASSET_KINDS_V1.map(render)).size).toBe(
      ILLUSTRATED_ASSET_KINDS_V1.length,
    );
  });

  it("rejects unknown asset kinds", () => {
    expect(() => render("unknown" as IllustratedAssetKindV1)).toThrow(
      "Unknown illustrated asset",
    );
  });

  it("rejects an external palette reference", () => {
    expect(() =>
      renderToStaticMarkup(
        createElement(IllustratedAssetV1, {
          kind: "brain",
          ...palette,
          accent: "url(https://example.com)",
        }),
      ),
    ).toThrow("Invalid illustrated asset palette");
  });
});
