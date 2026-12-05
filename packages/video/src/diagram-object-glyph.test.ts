import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DIAGRAM_OBJECT_KINDS,
  type DiagramObjectKind,
} from "@framepilot/schemas";
import { DiagramObjectGlyph } from "./DiagramObjectGlyph.tsx";

function render(kind: DiagramObjectKind, color = "#127A80") {
  return renderToStaticMarkup(
    createElement(
      "svg",
      null,
      createElement(DiagramObjectGlyph, {
        kind,
        color,
        x: 10,
        y: 20,
        size: 96,
      }),
    ),
  );
}

describe("trusted diagram object glyphs", () => {
  it.each(DIAGRAM_OBJECT_KINDS)(
    "renders bounded deterministic geometry for %s",
    (kind) => {
      const markup = render(kind);

      expect(markup).toContain(`data-object-kind="${kind}"`);
      expect(markup).toContain('viewBox="0 0 48 48"');
      expect(markup).toContain('width="96"');
      expect(markup).toContain('height="96"');
      expect(markup).toContain('stroke="#127A80"');
      expect(markup).toContain("<path");
      expect(markup).toBe(render(kind));
      expect(markup).not.toMatch(/<script|<image|<foreignObject|href=|<style/i);
    },
  );

  it("has distinct geometry for all thirteen object kinds", () => {
    const geometry = DIAGRAM_OBJECT_KINDS.map((kind) =>
      [...render(kind).matchAll(/<path d="([^"]+)"/g)]
        .map((match) => match[1])
        .join("|"),
    );

    expect(geometry.every(Boolean)).toBe(true);
    expect(new Set(geometry).size).toBe(13);
  });

  it("uses the supplied validated theme color", () => {
    expect(render("database", "#FFAA00")).toContain('stroke="#FFAA00"');
    expect(render("database", "#FFFFFF")).toContain('stroke="#FFFFFF"');
  });

  it("rejects unknown runtime object kinds", () => {
    expect(() => render("unknown" as DiagramObjectKind)).toThrow(
      "Invalid diagram object glyph",
    );
  });

  it("rejects external color references", () => {
    expect(() => render("server", "url(https://example.com)")).toThrow(
      "Invalid diagram object glyph",
    );
  });

  it.each([0, -10, Infinity, NaN])("rejects invalid glyph size %s", (size) => {
    expect(() =>
      renderToStaticMarkup(
        createElement(DiagramObjectGlyph, {
          kind: "server",
          x: 0,
          y: 0,
          size,
          color: "#FFFFFF",
        }),
      ),
    ).toThrow("Invalid diagram object glyph");
  });
});
