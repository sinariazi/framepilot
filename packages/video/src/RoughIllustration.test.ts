import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RoughIllustration } from "./RoughIllustration";

describe("RoughIllustration SVG rendering", () => {
  const shape = {
    kind: "rectangle",
    x: 10,
    y: 20,
    width: 100,
    height: 80,
  } as const;

  const options = {
    fill: "#BB6750",
    fillStyle: "hachure",
    hachureGap: 5,
  };

  function render(
    identity = "scene-01:object-01",
    transform?: string,
    opacity = 1,
  ) {
    return renderToStaticMarkup(
      createElement(
        "svg",
        { viewBox: "0 0 160 120" },
        createElement(RoughIllustration, {
          identity,
          shape,
          options,
          transform,
          opacity,
        }),
      ),
    );
  }

  it("renders SVG paths", () => {
    const markup = render();

    expect(markup).toContain("<path");
    expect(markup).toContain("rough-illustration-v1");
    expect(markup).toContain("scene-01:object-01");
    expect(markup).not.toMatch(/NaN|Infinity/);
  });

  it("produces identical repeated markup", () => {
    expect(render()).toBe(render());
  });

  it("supports distinct object identities", () => {
    expect(render("object-a")).not.toBe(render("object-b"));
  });

  it("supports scene transformations", () => {
    expect(render("object-a", "translate(20 30) scale(1.5)")).toContain(
      'transform="translate(20 30) scale(1.5)"',
    );
  });

  it("supports opacity animation", () => {
    expect(render("object-a", undefined, 0.5)).toContain('opacity="0.5"');
  });

  it("preserves geometry during opacity animation", () => {
    const first = render("object-a", undefined, 0.2);
    const second = render("object-a", undefined, 0.8);

    expect(first.replace('opacity="0.2"', "")).toBe(
      second.replace('opacity="0.8"', ""),
    );
  });
});
