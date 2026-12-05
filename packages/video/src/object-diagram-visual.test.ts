import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DIAGRAM_OBJECT_KINDS,
  ObjectDiagramPropsSchema,
  ThemeSchema,
  SceneSchema,
  type ObjectDiagramProps,
  type Theme,
  type VideoFormat,
} from "@framepilot/schemas";
import {
  ObjectDiagramVisual,
  objectDiagramProgress,
  objectRouteArrow,
  visibleObjectRoute,
} from "./ObjectDiagramVisual.tsx";

const landscape: VideoFormat = {
  width: 1920,
  height: 1080,
  fps: 30,
};

const portrait: VideoFormat = {
  width: 1080,
  height: 1920,
  fps: 30,
};

const light = ThemeSchema.parse(
  JSON.parse(
    readFileSync(
      new URL("../../../examples/theme.json", import.meta.url),
      "utf8",
    ),
  ),
);

const dark = ThemeSchema.parse({
  ...light,
  id: "semantic-dark",
  name: "Semantic Dark",
  background: "#101923",
  foreground: "#ECF3FA",
  accent: "#56C6D9",
});

function fixture(name: string): ObjectDiagramProps {
  return ObjectDiagramPropsSchema.parse(
    JSON.parse(
      readFileSync(
        new URL(
          `../../../examples/object-diagram-${name}.json`,
          import.meta.url,
        ),
        "utf8",
      ),
    ),
  );
}

function render(
  diagram: ObjectDiagramProps,
  format: VideoFormat,
  theme: Theme,
  frame = 89,
  durationInFrames = 90,
) {
  return renderToStaticMarkup(
    createElement(ObjectDiagramVisual, {
      diagram,
      format,
      theme,
      frame,
      durationInFrames,
    }),
  );
}

const route = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 20 },
];

describe("semantic diagram path animation", () => {
  it("uses physical distance rather than equal vertex intervals", () => {
    expect(visibleObjectRoute(route, 0.5)).toEqual([
      { x: 0, y: 0 },
      { x: 60, y: 0 },
    ]);
  });

  it("follows the orthogonal turn without cutting corners", () => {
    expect(visibleObjectRoute(route, 0.9)).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 8 },
    ]);
  });

  it("keeps exact endpoints at zero and complete progress", () => {
    expect(visibleObjectRoute(route, 0)).toEqual([route[0]]);
    expect(visibleObjectRoute(route, 1)).toEqual(route);
    expect(visibleObjectRoute(route, -1)).toEqual([route[0]]);
    expect(visibleObjectRoute(route, 2)).toEqual(route);
  });

  it("preserves input geometry", () => {
    const before = structuredClone(route);

    visibleObjectRoute(route, 0.9);

    expect(route).toEqual(before);
  });

  it("orients the arrowhead along the last visible segment", () => {
    expect(objectRouteArrow(route, 10)).toBe("100,20 94.8,10 105.2,10");

    expect(objectRouteArrow([route[0]!], 10)).toBeNull();
  });
});

describe("semantic diagram timing", () => {
  it.each(["flow", "reveal"] as const)(
    "completes %s animation even in short scenes",
    (mode) => {
      for (const duration of [1, 2, 10, 90, 300]) {
        const result = objectDiagramProgress(
          duration - 1,
          duration,
          30,
          mode,
          12,
          24,
        );

        expect(result.groups).toBe(1);
        expect(result.nodes.every((p) => p === 1)).toBe(true);
        expect(result.edges.every((p) => p === 1)).toBe(true);
      }
    },
  );

  it.each(["flow", "reveal"] as const)(
    "keeps %s progress monotonic and frame deterministic",
    (mode) => {
      let before = objectDiagramProgress(0, 90, 30, mode, 6, 8);

      expect(before.nodes.every((p) => p === 0)).toBe(true);
      expect(before.edges.every((p) => p === 0)).toBe(true);

      for (let frame = 1; frame < 90; frame++) {
        const next = objectDiagramProgress(frame, 90, 30, mode, 6, 8);

        expect(next.groups).toBeGreaterThanOrEqual(before.groups);

        next.nodes.forEach((value, i) => {
          expect(value).toBeGreaterThanOrEqual(before.nodes[i]!);
          expect(value).toBeLessThanOrEqual(1);
        });

        next.edges.forEach((value, i) => {
          expect(value).toBeGreaterThanOrEqual(before.edges[i]!);
          expect(value).toBeLessThanOrEqual(1);
        });

        if (next.edges.some((value) => value > 0)) {
          expect(next.nodes.every((value) => value === 1)).toBe(true);
        }

        expect(next).toEqual(objectDiagramProgress(frame, 90, 30, mode, 6, 8));

        before = next;
      }
    },
  );

  it("distinguishes simultaneous reveal from sequential flow", () => {
    const reveal = objectDiagramProgress(30, 90, 30, "reveal", 6, 8);

    const flow = objectDiagramProgress(30, 90, 30, "flow", 6, 8);

    expect(new Set(reveal.edges).size).toBe(1);
    expect(new Set(flow.edges).size).toBeGreaterThan(1);
  });

  it.each([-1, 90, NaN, 0.5])("rejects invalid local frame %s", (frame) => {
    expect(() => objectDiagramProgress(frame, 90, 30, "flow", 6, 8)).toThrow(
      "Invalid semantic diagram frame",
    );
  });
});

describe("semantic object diagram renderer", () => {
  for (const name of ["agent", "distributed"]) {
    it.each([landscape, portrait])(
      `renders the complete ${name} fixture with stable identities`,
      (format) => {
        const diagram = fixture(name);
        const before = structuredClone(diagram);
        const markup = render(diagram, format, light);

        expect(markup).toContain('data-object-diagram="1"');

        for (const node of diagram.nodes) {
          expect(markup).toContain(`data-diagram-node="${node.id}"`);
          expect(markup).toContain(`data-object-kind="${node.kind}"`);
          expect(markup).toContain(node.label);
        }

        for (const group of diagram.groups) {
          expect(markup).toContain(`data-diagram-group="${group.id}"`);
          expect(markup).toContain(group.label);
        }

        for (const edge of diagram.edges) {
          expect(markup).toContain(
            `data-diagram-edge="${edge.from}:${edge.to}"`,
          );
        }

        expect([...markup.matchAll(/data-route-arrow="true"/g)]).toHaveLength(
          diagram.edges.length,
        );

        expect(markup).toBe(render(diagram, format, light));
        expect(diagram).toEqual(before);
      },
    );
  }

  it("applies theme colors and font without changing object identity", () => {
    const diagram = fixture("agent");
    const markup = render(diagram, landscape, { ...dark, font: "serif" });

    expect(markup).toContain(dark.background);
    expect(markup).toContain(dark.foreground);
    expect(markup).toContain(dark.accent);
    expect(markup).toContain("Georgia");
    expect(markup).toContain('data-diagram-node="agent"');
  });

  it("draws different intermediate frames without altering the layout", () => {
    const diagram = fixture("agent");
    const start = render(diagram, landscape, light, 0);
    const middle = render(diagram, landscape, light, 35);
    const end = render(diagram, landscape, light, 89);

    expect(new Set([start, middle, end]).size).toBe(3);

    const cards = (markup: string) =>
      [...markup.matchAll(/data-diagram-node="([^"]+)"/g)].map(
        (match) => match[1],
      );

    expect(cards(start)).toEqual(cards(middle));
    expect(cards(middle)).toEqual(cards(end));
    expect(start).not.toContain('data-route-arrow="true"');
  });

  it("renders markup-like labels only as literal text", () => {
    const diagram: ObjectDiagramProps = {
      ...fixture("agent"),
      nodes: [
        {
          id: "literal",
          label: "<script>alert(1)</script>",
          kind: "document",
        },
      ],
      edges: [],
      groups: [],
    };

    const markup = render(diagram, landscape, light);

    expect(markup).toContain("&lt;script&gt;");
    expect(markup).not.toContain("<script>");
  });

  it("accepts semantic objects through the explicit versioned scene contract", () => {
    expect(
      SceneSchema.safeParse({
        id: "semantic",
        type: "diagram",
        estimatedDurationSec: 3,
        narration: "",
        props: fixture("agent"),
      }).success,
    ).toBe(true);
  });

  it("prepares actual renderer fixtures for Chromium inspection", () => {
    const stress: ObjectDiagramProps = {
      ...fixture("agent"),
      title: "Dense semantic diagram",
      groups: [],
      nodes: DIAGRAM_OBJECT_KINDS.slice(0, 12).map((kind, index) => ({
        id: `stress-${index}`,
        kind,
        label: "W".repeat(40),
      })),
      edges: Array.from({ length: 11 }, (_, i) => ({
        from: `stress-${i}`,
        to: `stress-${i + 1}`,
      })),
    };

    const cases = [
      {
        name: "agent-landscape",
        diagram: fixture("agent"),
        format: landscape,
        theme: light,
        frame: 89,
      },
      {
        name: "agent-portrait",
        diagram: fixture("agent"),
        format: portrait,
        theme: dark,
        frame: 89,
      },
      {
        name: "distributed-landscape",
        diagram: fixture("distributed"),
        format: landscape,
        theme: dark,
        frame: 89,
      },
      {
        name: "distributed-portrait",
        diagram: fixture("distributed"),
        format: portrait,
        theme: light,
        frame: 89,
      },
      {
        name: "agent-landscape-flow",
        diagram: fixture("agent"),
        format: landscape,
        theme: light,
        frame: 35,
      },
      {
        name: "dense-portrait",
        diagram: stress,
        format: portrait,
        theme: dark,
        frame: 89,
      },
    ];

    const output = process.env.FP056_CAPTURE_DIR;

    const records = cases.map((item) => {
      const markup = render(item.diagram, item.format, item.theme, item.frame);

      expect(markup).toContain('data-object-diagram="1"');

      if (output) {
        writeFileSync(
          join(output, `${item.name}.html`),
          `<!doctype html><html><head><meta charset="utf-8">` +
            `<style>html,body{margin:0;padding:0;overflow:hidden}` +
            `#stage{position:relative;width:${item.format.width}px;` +
            `height:${item.format.height}px;overflow:hidden}</style>` +
            `</head><body><main id="stage">${markup}</main></body></html>`,
        );
      }

      return {
        name: item.name,
        width: item.format.width,
        height: item.format.height,
        frame: item.frame,
        nodes: item.diagram.nodes.length,
        groups: item.diagram.groups.length,
        edges: item.diagram.edges.length,
        labels: item.diagram.nodes.length + item.diagram.groups.length,
      };
    });

    expect(records).toHaveLength(6);

    if (output) {
      writeFileSync(
        join(output, "capture-input.json"),
        JSON.stringify(records, null, 2) + "\n",
      );
    }
  });
});
