import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi } from "vitest";
import {
  ObjectDiagramPropsSchema,
  architectureArtworkForDiagram,
  ThemeSchema,
  conceptualDetailStart,
  conceptualDetailCandidates,
  conceptualDetailIssue,
  type ConceptualDetail,
  type ObjectAnimationPlan,
  type VideoFormat,
} from "@framepilot/schemas";
import themeInput from "../../../examples/theme.json";
const theme = ThemeSchema.parse(themeInput);
import {
  ConceptualArchitectureDiagram,
  conceptualArchitectureLayout,
  conceptualFocus,
  isCacheConceptualProjection,
} from "./ConceptualArchitectureDiagram.tsx";

vi.mock("remotion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("remotion")>();
  return {
    ...actual,
    Img: ({ src, alt, style }: ComponentProps<typeof actual.Img>) =>
      createElement("img", { src, alt, style }),
  };
});
const nodes = [
  { id: "conceptual-client", kind: "browser", label: "Browser" },
  { id: "conceptual-service", kind: "server", label: "Profile Service" },
  { id: "conceptual-cache", kind: "server", label: "Cache" },
  { id: "conceptual-database", kind: "database", label: "Database" },
];
function diagram(selected: string[] = nodes.map((node) => node.id)) {
  const value = ObjectDiagramPropsSchema.parse({
    objectVersion: 1,
    title: "Cache-aside",
    layout: "horizontal",
    animation: "reveal",
    groups: [],
    nodes: nodes.filter((node) => selected.includes(node.id)),
    edges: selected
      .filter((id) => id !== "conceptual-service")
      .flatMap((id) => [
        { from: "conceptual-service", to: id },
        { from: id, to: "conceptual-service" },
      ]),
  });
  return ObjectDiagramPropsSchema.parse({
    ...value,
    artworkPresentation: architectureArtworkForDiagram(value, 2),
  });
}
const formats: VideoFormat[] = [
  { width: 1920, height: 1080, fps: 30 },
  { width: 1080, height: 1920, fps: 30 },
];
const plan: ObjectAnimationPlan = {
  animationVersion: 1,
  durationInFrames: 90,
  events: [
    {
      id: "focus",
      type: "highlight",
      nodeId: "conceptual-database",
      startFrame: 10,
      endFrame: 40,
    },
  ],
};
describe("canonical conceptual architecture presentation", () => {
  it.each(formats)(
    "retains stable actor positions and combines only reciprocal routes at $width",
    (format) => {
      const full = conceptualArchitectureLayout(diagram(), format);
      const subset = conceptualArchitectureLayout(
        diagram(["conceptual-service", "conceptual-database"]),
        format,
      );
      expect(full.relationships).toHaveLength(3);
      expect(full.relationships.every((route) => route.reverse)).toBe(true);
      expect(subset.relationships).toHaveLength(1);
      expect(subset.points.get("conceptual-service")).toEqual(
        full.points.get("conceptual-service"),
      );
      expect(subset.points.get("conceptual-database")).toEqual(
        full.points.get("conceptual-database"),
      );
      expect(subset.points.has("conceptual-client")).toBe(false);
      for (const point of full.points.values()) {
        expect(point.x - full.halfWidth).toBeGreaterThanOrEqual(0);
        expect(point.x + full.halfWidth).toBeLessThanOrEqual(full.width);
        expect(point.y - full.halfHeight).toBeGreaterThan(92);
        expect(point.y + full.halfHeight).toBeLessThan(full.height);
      }
      const actors = [...full.points.values()];
      for (const [index, point] of actors.entries())
        for (const other of actors.slice(index + 1))
          expect(
            Math.abs(point.x - other.x) >= full.halfWidth * 2 ||
              Math.abs(point.y - other.y) >= full.halfHeight * 2,
          ).toBe(true);
      for (const route of full.relationships)
        expect(
          Math.hypot(route.end.x - route.start.x, route.end.y - route.start.y),
        ).toBeGreaterThan(0);
    },
  );
  it("does not imply a reverse connection when absent", () => {
    const source = diagram(["conceptual-service", "conceptual-database"]);
    const layout = conceptualArchitectureLayout(
      { ...source, edges: source.edges.slice(0, 1) },
      formats[0]!,
    );
    expect(layout.relationships[0]!.reverse).toBe(false);
  });
  it("uses only the existing measured half-open highlight windows", () => {
    expect([...conceptualFocus(plan, 9)]).toEqual([]);
    expect([...conceptualFocus(plan, 10)]).toEqual(["conceptual-database"]);
    expect([...conceptualFocus(plan, 39)]).toEqual(["conceptual-database"]);
    expect([...conceptualFocus(plan, 40)]).toEqual([]);
    expect(() =>
      conceptualFocus(
        {
          ...plan,
          events: [
            {
              id: "bad",
              type: "state",
              status: "failed",
              nodeId: "conceptual-database",
              startFrame: 10,
              endFrame: 40,
            },
          ],
        },
        20,
      ),
    ).toThrow(/operational/);
  });
  it.each(formats)(
    "renders catalog artwork and neutral relationships without runtime claims at $width",
    (format) => {
      const markup = renderToStaticMarkup(
        createElement(ConceptualArchitectureDiagram, {
          diagram: diagram(),
          theme,
          format,
          plan,
          frame: 20,
        }),
      );
      expect(markup).toContain(
        'data-conceptual-composition="cache-architecture-v1"',
      );
      expect(markup).toContain(
        'data-conceptual-actor="conceptual-database" data-conceptual-focus="true"',
      );
      expect(markup.match(/data-conceptual-relationship=/g)).toHaveLength(3);
      expect(markup).toContain("Available connections");
      expect(markup).not.toContain("Failed");
      expect(markup).not.toContain("Blocked");
      expect(markup).not.toContain("Ready");
      expect(markup).toContain("<img");
    },
  );
  it("does not select the cache-specific renderer for another architecture", () => {
    const value = diagram();
    expect(
      isCacheConceptualProjection({
        ...value,
        nodes: value.nodes.map((node) => ({ ...node, id: "other-" + node.id })),
      }),
    ).toBe(false);
  });
});

describe("explicit illustrative conceptual details", () => {
  const latency: ConceptualDetail = {
    kind: "database-latency",
    anchor: "significant latency",
  };
  const freshness: ConceptualDetail = {
    kind: "cache-freshness",
    anchor: "stale data",
  };
  it("validates the spoken anchor and required canonical stores", () => {
    expect(
      conceptualDetailIssue(
        latency,
        "Database reads create significant latency.",
        diagram(),
      ),
    ).toBeUndefined();
    expect(
      conceptualDetailIssue(
        freshness,
        "The cache may hold stale data.",
        diagram(),
      ),
    ).toBeUndefined();
    expect(
      conceptualDetailIssue(
        freshness,
        "The cache may hold stale data.",
        diagram(["conceptual-service", "conceptual-cache"]),
      ),
    ).toMatch(/database/);
    expect(
      conceptualDetailIssue(
        latency,
        "Database reads are efficient.",
        diagram(),
      ),
    ).toBeDefined();
    expect(
      conceptualDetailIssue(
        latency,
        "Database reads create significant latency. Significant latency persists.",
        diagram(),
      ),
    ).toMatch(/unique/);
  });
  it("offers a grounded freshness lens for the observed data staleness phrasing", () => {
    const narration =
      "However, cache-aside risks data staleness. The system must invalidate or update the cache whenever the database changes.";
    const detail = {
      kind: "cache-freshness",
      anchor: "data staleness",
    } as const;
    expect(conceptualDetailCandidates(narration)).toContainEqual(detail);
    expect(conceptualDetailIssue(detail, narration, diagram())).toBeUndefined();
    expect(
      conceptualDetailCandidates(
        "The cache stores frequently requested records.",
      ),
    ).toEqual([]);
    expect(
      conceptualDetailStart(
        detail,
        [
          {
            id: "one",
            text: "However, cache-aside risks data staleness.",
            startMs: 0,
            endMs: 3080,
          },
        ],
        30,
      ),
    ).toBe(0);
  });
  it("aligns a phrase split between measured caption cues, never guessed word times", () => {
    const captions = [
      {
        id: "one",
        text: "Database reads create significant",
        startMs: 1500,
        endMs: 2200,
      },
      { id: "two", text: "latency.", startMs: 2200, endMs: 3000 },
    ];
    expect(conceptualDetailStart(latency, captions, 30)).toBe(45);
    expect(() => conceptualDetailStart(freshness, captions, 30)).toThrow(
      /unique/,
    );
  });
  it.each(formats)(
    "renders only the chosen qualitative lens after the measured anchor at $width",
    (format) => {
      const render = (detail: ConceptualDetail, frame: number) =>
        renderToStaticMarkup(
          createElement(ConceptualArchitectureDiagram, {
            diagram: diagram(),
            theme,
            format,
            plan,
            frame,
            detail,
            detailStart: 20,
          }),
        );
      expect(render(latency, 19)).not.toContain("QUALITATIVE READ LATENCY");
      expect(render(latency, 20)).toContain("Wait for result");
      expect(render(latency, 20)).not.toContain("Newer copy");
      expect(render(freshness, 20)).toContain("POSSIBLE RECORD MISMATCH");
      expect(render(freshness, 20)).toContain("Database · newer copy");
      expect(render(freshness, 20)).toContain("not measured telemetry");
      expect(render(freshness, 20)).not.toContain("Wait for result");
    },
  );
});
