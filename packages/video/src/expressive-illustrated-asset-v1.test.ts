import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  IllustratedAssetAppearanceV1Schema,
  IllustratedCompositionV1Schema,
  type IllustratedAssetAppearanceV1,
} from "@framepilot/schemas";
import { IllustratedAssetV1 } from "./IllustratedAssetV1.tsx";
import { ExpressiveIllustratedAssetV1 } from "./ExpressiveIllustratedAssetV1.tsx";

const palette = {
  background: "#FFFFFF",
  foreground: "#202020",
  accent: "#147A80",
};

function render(appearance: IllustratedAssetAppearanceV1) {
  return renderToStaticMarkup(
    createElement(ExpressiveIllustratedAssetV1, {
      ...palette,
      kind: appearance.kind,
      appearance,
    }),
  );
}

describe("expressive illustrated artwork", () => {
  const states: IllustratedAssetAppearanceV1[] = [
    { kind: "browser", state: "idle" },
    { kind: "browser", state: "loading" },
    { kind: "browser", state: "loaded" },
    { kind: "browser", state: "error" },
    { kind: "server", state: "idle" },
    { kind: "server", state: "processing" },
    { kind: "server", state: "completed" },
    { kind: "server", state: "error" },
    { kind: "brain", state: "neutral" },
    { kind: "brain", state: "active" },
    { kind: "brain", state: "overloaded" },
    { kind: "clock", state: "idle" },
    { kind: "clock", state: "running" },
  ];

  it.each(states)("accepts $kind / $state", (appearance) => {
    expect(IllustratedAssetAppearanceV1Schema.parse(appearance)).toEqual(
      appearance,
    );
    expect(render(appearance)).toBe(render(appearance));
  });

  it("renders distinct states within each object kind", () => {
    for (const kind of ["browser", "server", "brain", "clock"]) {
      const variants = states.filter((state) => state.kind === kind);
      expect(new Set(variants.map(render)).size).toBe(variants.length);
    }
  });

  const expressions = [
    "neutral",
    "happy",
    "sad",
    "confused",
    "determined",
  ] as const;
  const poses = [
    "neutral",
    "thinking",
    "pointing",
    "explaining",
    "concerned",
  ] as const;

  it.each(expressions)("renders expression %s", (expression) => {
    const markup = render({ kind: "person", expression, pose: "neutral" });
    expect(markup).toContain(`data-expression="${expression}"`);
  });

  it.each(poses)("renders pose %s", (pose) => {
    const markup = render({ kind: "person", expression: "neutral", pose });
    expect(markup).toContain(`data-pose="${pose}"`);
  });

  it("keeps all 25 expression and pose combinations distinct", () => {
    const variants = expressions.flatMap((expression) =>
      poses.map((pose) => render({ kind: "person", expression, pose })),
    );
    expect(new Set(variants).size).toBe(25);
  });

  it("preserves original markup without appearance", () => {
    const props = { ...palette, kind: "person" as const };
    expect(
      renderToStaticMarkup(createElement(ExpressiveIllustratedAssetV1, props)),
    ).toBe(renderToStaticMarkup(createElement(IllustratedAssetV1, props)));
  });

  it("rejects cross-kind appearance in the composition contract", () => {
    expect(
      IllustratedCompositionV1Schema.safeParse({
        version: 1,
        packVersion: 1,
        title: "Test",
        layout: "comparison",
        objects: [
          {
            id: "client",
            kind: "browser",
            label: "Client",
            appearance: { kind: "brain", state: "active" },
          },
          { id: "server", kind: "server", label: "Server" },
        ],
        relationships: [],
      }).success,
    ).toBe(false);
  });

  it.each([
    { kind: "clock", state: "error" },
    { kind: "person", expression: "happy", pose: "custom" },
    { kind: "browser", state: "loaded", svg: "<svg/>" },
  ])("rejects unsupported appearance %j", (appearance) => {
    expect(
      IllustratedAssetAppearanceV1Schema.safeParse(appearance).success,
    ).toBe(false);
  });

  it("rejects mismatched appearance at the rendering boundary", () => {
    expect(() =>
      renderToStaticMarkup(
        createElement(ExpressiveIllustratedAssetV1, {
          ...palette,
          kind: "browser",
          appearance: { kind: "brain", state: "active" },
        }),
      ),
    ).toThrow("Appearance must match asset kind.");
  });
});
