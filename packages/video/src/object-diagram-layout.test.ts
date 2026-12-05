import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DIAGRAM_OBJECT_KINDS,
  ObjectDiagramPropsSchema,
  type ObjectDiagramProps,
  type VideoFormat,
} from "@framepilot/schemas";
import {
  diagramRectContains,
  diagramRectsOverlap,
  layoutObjectDiagram,
  segmentCrossesDiagramRect,
  sharedDiagramRouteLength,
  type DiagramPoint,
  type DiagramRect,
  type ObjectDiagramLayout,
} from "./object-diagram-layout.ts";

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

function boundary(point: DiagramPoint, rect: DiagramRect) {
  const epsilon = 1e-6;

  return (
    point.x >= rect.x - epsilon &&
    point.x <= rect.x + rect.width + epsilon &&
    point.y >= rect.y - epsilon &&
    point.y <= rect.y + rect.height + epsilon &&
    (Math.abs(point.x - rect.x) < epsilon ||
      Math.abs(point.x - rect.x - rect.width) < epsilon ||
      Math.abs(point.y - rect.y) < epsilon ||
      Math.abs(point.y - rect.y - rect.height) < epsilon)
  );
}

function verify(input: ObjectDiagramProps, layout: ObjectDiagramLayout) {
  const bounds = {
    x: 0,
    y: 0,
    width: layout.width,
    height: layout.height,
  };

  expect(layout.scale).toBeGreaterThan(0);
  expect(Number.isFinite(layout.scale)).toBe(true);
  expect(layout.nodes.map((n) => n.id)).toEqual(input.nodes.map((n) => n.id));
  expect(layout.groups).toHaveLength(input.groups.length);
  expect(layout.edges).toHaveLength(input.edges.length);

  const nodes = new Map(layout.nodes.map((n) => [n.id, n]));
  const groups = new Map(layout.groups.map((g) => [g.id, g]));

  for (const node of layout.nodes) {
    expect(diagramRectContains(bounds, node.rect)).toBe(true);
    expect(node.rect.width).toBeGreaterThan(0);
    expect(node.rect.height).toBeGreaterThan(0);

    const ancestors = new Set<string>();
    let parent = node.groupId;

    while (parent !== undefined) {
      ancestors.add(parent);

      const group = groups.get(parent)!;

      expect(diagramRectContains(group.rect, node.rect)).toBe(true);
      expect(diagramRectsOverlap(group.header, node.rect)).toBe(false);

      parent = group.parentId;
    }

    for (const group of layout.groups) {
      if (!ancestors.has(group.id)) {
        expect(diagramRectsOverlap(group.rect, node.rect)).toBe(false);
      }
    }
  }

  for (const group of layout.groups) {
    expect(diagramRectContains(bounds, group.rect)).toBe(true);
    expect(diagramRectContains(group.rect, group.header)).toBe(true);

    if (group.parentId !== undefined) {
      const parent = groups.get(group.parentId)!;

      expect(group.depth).toBe(parent.depth + 1);
      expect(diagramRectContains(parent.rect, group.rect)).toBe(true);
      expect(diagramRectsOverlap(parent.header, group.rect)).toBe(false);
    } else {
      expect(group.depth).toBe(1);
    }
  }

  for (let i = 0; i < layout.groups.length; i++) {
    for (let j = i + 1; j < layout.groups.length; j++) {
      const a = layout.groups[i]!;
      const b = layout.groups[j]!;

      if (a.parentId === b.id || b.parentId === a.id) continue;

      expect(diagramRectsOverlap(a.rect, b.rect)).toBe(false);
    }
  }

  for (let i = 0; i < layout.nodes.length; i++) {
    for (let j = i + 1; j < layout.nodes.length; j++) {
      expect(
        diagramRectsOverlap(layout.nodes[i]!.rect, layout.nodes[j]!.rect),
      ).toBe(false);
    }
  }

  for (const [index, edge] of layout.edges.entries()) {
    const source = input.edges[index]!;

    expect(edge.from).toBe(source.from);
    expect(edge.to).toBe(source.to);
    expect(edge.id).toBe(`${source.from}:${source.to}`);
    expect(edge.points.length).toBeGreaterThanOrEqual(2);

    expect(boundary(edge.points[0]!, nodes.get(edge.from)!.rect)).toBe(true);

    expect(boundary(edge.points.at(-1)!, nodes.get(edge.to)!.rect)).toBe(true);

    for (const point of edge.points) {
      expect(Number.isFinite(point.x)).toBe(true);
      expect(Number.isFinite(point.y)).toBe(true);

      expect(
        diagramRectContains(bounds, {
          ...point,
          width: 0,
          height: 0,
        }),
      ).toBe(true);
    }

    for (let i = 1; i < edge.points.length; i++) {
      const a = edge.points[i - 1]!;
      const b = edge.points[i]!;

      expect(a.x === b.x || a.y === b.y).toBe(true);

      expect(Math.abs(a.x - b.x) + Math.abs(a.y - b.y)).toBeGreaterThan(0);

      for (const rect of [
        ...layout.nodes.map((node) => node.rect),
        ...layout.groups.map((group) => group.header),
      ]) {
        expect(segmentCrossesDiagramRect(a, b, rect)).toBe(false);
      }
    }
  }
}

function denseFixture(): ObjectDiagramProps {
  return {
    objectVersion: 1,
    title: "Maximum bounded inventory",
    layout: "horizontal",
    animation: "flow",
    groups: [
      { id: "outer-a", label: "Platform A" },
      { id: "outer-b", label: "Platform B" },
      { id: "inner-a", label: "Runtime A", parentId: "outer-a" },
      { id: "inner-b", label: "Runtime B", parentId: "outer-b" },
    ],
    nodes: Array.from({ length: 12 }, (_, i) => ({
      id: `n-${i}`,
      label: `Component ${i}`,
      kind: DIAGRAM_OBJECT_KINDS[i]!,
      ...(i < 10
        ? {
            groupId: ["outer-a", "outer-b", "inner-a", "inner-b"][i % 4]!,
          }
        : {}),
    })),
    edges: Array.from({ length: 24 }, (_, i) => ({
      from: `n-${i % 12}`,
      to: `n-${((i % 12) + (i < 12 ? 1 : 5)) % 12}`,
    })),
  };
}

describe("semantic object diagram layout", () => {
  const formats = [landscape, portrait];

  for (const name of ["agent", "distributed"]) {
    it.each(formats)(
      `lays out ${name} without overlapping nodes or obstructed edges`,
      (format) => {
        const input = fixture(name);
        const before = structuredClone(input);
        const result = layoutObjectDiagram(input, format);

        verify(input, result);

        expect(input).toEqual(before);
        expect(result).toEqual(layoutObjectDiagram(input, format));
        expect(result.direction).toBe(
          format === portrait ? "vertical" : "horizontal",
        );
      },
    );
  }

  for (const name of ["agent", "distributed"]) {
    it.each(formats)(
      `keeps animated ${name} geometry bounded and deterministic`,
      (format) => {
        const input = fixture(name);
        const original = layoutObjectDiagram(input, format);
        const animated = layoutObjectDiagram(input, format, "animated");
        verify(input, animated);
        expect(animated.scale).toBeGreaterThanOrEqual(original.scale);
        expect(animated).toEqual(
          layoutObjectDiagram(input, format, "animated"),
        );
        expect(layoutObjectDiagram(input, format)).toEqual(original);
        if (format === landscape) {
          expect(animated.nodes).toEqual(original.nodes);
          expect(animated.groups).toEqual(original.groups);
        }
      },
    );
  }

  it("reduces shared route length without changing packing or ports", () => {
    let improvements = 0;
    for (const name of ["agent", "distributed"]) {
      for (const format of formats) {
        const input = fixture(name);
        const before = layoutObjectDiagram(input, format, "animated-packing");
        const after = layoutObjectDiagram(input, format, "animated");
        verify(input, after);
        expect(after.nodes).toEqual(before.nodes);
        expect(after.groups).toEqual(before.groups);
        expect(after.scale).toBe(before.scale);
        const oldLength = sharedDiagramRouteLength(before.edges);
        const newLength = sharedDiagramRouteLength(after.edges);
        expect(newLength).toBeLessThanOrEqual(oldLength + 1e-6);
        if (newLength < oldLength - 1e-6) improvements++;
        for (const [index, edge] of after.edges.entries()) {
          const prior = before.edges[index]!;
          expect(edge.points[0]).toEqual(prior.points[0]);
          expect(edge.points.at(-1)).toEqual(prior.points.at(-1));
        }
      }
    }
    expect(improvements).toBeGreaterThan(0);
  });

  it("counts collinear shared segments but not crossings or endpoint contact", () => {
    const edge = (id: string, points: DiagramPoint[]) => ({
      id,
      from: id,
      to: "target",
      points,
    });
    const first = edge("first", [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
    ]);
    const second = edge("second", [
      { x: 30, y: 0 },
      { x: 10, y: 0 },
    ]);
    const crossing = edge("crossing", [
      { x: 20, y: -10 },
      { x: 20, y: 10 },
    ]);
    const touching = edge("touching", [
      { x: 40, y: 0 },
      { x: 50, y: 0 },
    ]);
    expect(sharedDiagramRouteLength([first, second, crossing, touching])).toBe(
      20,
    );
  });

  it("improves distributed portrait object scale by at least ten percent", () => {
    const input = fixture("distributed");
    const original = layoutObjectDiagram(input, portrait);
    const animated = layoutObjectDiagram(input, portrait, "animated");
    expect(animated.scale / original.scale).toBeGreaterThanOrEqual(1.1);
  });

  it.each(formats)("keeps dense animated layouts bounded", (format) => {
    const input = denseFixture();
    verify(input, layoutObjectDiagram(input, format, "animated"));
  });

  it.each(formats)(
    "supports maximum nodes, groups, hierarchy depth and connections",
    (format) => {
      const input = denseFixture();

      verify(input, layoutObjectDiagram(input, format));
    },
  );

  it.each(formats)("supports a single root node without edges", (format) => {
    const input: ObjectDiagramProps = {
      ...fixture("agent"),
      nodes: [{ id: "one", label: "Server", kind: "server" }],
      groups: [],
      edges: [],
    };

    verify(input, layoutObjectDiagram(input, format));
  });

  it("reflows a simple horizontal sequence into vertical portrait order", () => {
    const input: ObjectDiagramProps = {
      ...fixture("agent"),
      nodes: [
        { id: "a", label: "Client", kind: "browser" },
        { id: "b", label: "Service", kind: "api" },
      ],
      groups: [],
      edges: [{ from: "a", to: "b" }],
    };

    const horizontal = layoutObjectDiagram(input, landscape);
    const vertical = layoutObjectDiagram(input, portrait);

    expect(horizontal.nodes[0]!.rect.x).toBeLessThan(
      horizontal.nodes[1]!.rect.x,
    );

    expect(vertical.nodes[0]!.rect.y).toBeLessThan(vertical.nodes[1]!.rect.y);

    expect(vertical.nodes[0]!.rect.x).toBe(vertical.nodes[1]!.rect.x);
  });

  it.each(formats)(
    "retains distinct ports for reciprocal directed edges",
    (format) => {
      const input = fixture("agent");
      const layout = layoutObjectDiagram(input, format);

      const forward = layout.edges.find(
        (edge) => edge.from === "agent" && edge.to === "memory",
      )!;

      const reverse = layout.edges.find(
        (edge) => edge.from === "memory" && edge.to === "agent",
      )!;

      expect(forward.points).not.toEqual([...reverse.points].reverse());

      expect(forward.id).not.toBe(reverse.id);
    },
  );

  it("keeps all node and group geometry independent of edge inventory", () => {
    const input = fixture("distributed");
    const a = layoutObjectDiagram(input, landscape);
    const b = layoutObjectDiagram({ ...input, edges: [] }, landscape);

    expect(a.nodes).toEqual(b.nodes);
    expect(a.groups).toEqual(b.groups);
    expect(b.edges).toEqual([]);
  });

  it("honors vertical layout in landscape", () => {
    const input = { ...fixture("agent"), layout: "vertical" as const };
    const result = layoutObjectDiagram(input, landscape);

    expect(result.direction).toBe("vertical");
    verify(input, result);
  });

  it("does not mutate input geometry between different orientations", () => {
    const input = fixture("agent");
    const a = layoutObjectDiagram(input, landscape);

    layoutObjectDiagram(input, portrait);

    expect(layoutObjectDiagram(input, landscape)).toEqual(a);
  });

  it("rejects malformed edge references before layout", () => {
    expect(() =>
      layoutObjectDiagram(
        {
          ...fixture("agent"),
          edges: [{ from: "agent", to: "missing" }],
        },
        landscape,
      ),
    ).toThrow();
  });

  it("rejects cyclic hierarchy before layout", () => {
    expect(() =>
      layoutObjectDiagram(
        {
          ...fixture("agent"),
          groups: [
            { id: "cloud", label: "Cloud", parentId: "runtime" },
            { id: "runtime", label: "Runtime", parentId: "cloud" },
          ],
        },
        landscape,
      ),
    ).toThrow();
  });

  it("rejects an unsupported video format", () => {
    expect(() =>
      layoutObjectDiagram(fixture("agent"), {
        ...landscape,
        width: 0,
      } as unknown as VideoFormat),
    ).toThrow();
  });

  it("allows boundary contact but rejects obstacle interior crossing", () => {
    const rect = { x: 10, y: 10, width: 20, height: 20 };

    expect(
      segmentCrossesDiagramRect({ x: 0, y: 10 }, { x: 40, y: 10 }, rect),
    ).toBe(false);

    expect(
      segmentCrossesDiagramRect({ x: 0, y: 20 }, { x: 40, y: 20 }, rect),
    ).toBe(true);

    expect(
      segmentCrossesDiagramRect({ x: 20, y: 0 }, { x: 20, y: 40 }, rect),
    ).toBe(true);

    expect(() =>
      segmentCrossesDiagramRect({ x: 0, y: 0 }, { x: 40, y: 40 }, rect),
    ).toThrow("orthogonal");
  });

  it.each(formats)(
    "keeps every semantic glyph kind compatible with automatic layout",
    (format) => {
      const input: ObjectDiagramProps = {
        ...fixture("agent"),
        groups: [],
        edges: [],
        nodes: DIAGRAM_OBJECT_KINDS.slice(0, 12).map((kind, index) => ({
          id: `node-${index}`,
          label: kind,
          kind,
        })),
      };

      verify(input, layoutObjectDiagram(input, format));

      const last = {
        ...input,
        nodes: [{ id: "last", label: "AI agent", kind: "ai-agent" }],
      } satisfies ObjectDiagramProps;

      verify(last, layoutObjectDiagram(last, format));
    },
  );
});
