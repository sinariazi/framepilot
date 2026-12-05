import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  DIAGRAM_OBJECT_KINDS,
  DIAGRAM_OBJECT_LIMITS,
  DiagramObjectKindSchema,
  ObjectDiagramPropsSchema,
  ObjectDiagramPropsWireSchema,
  getObjectDiagramJsonSchema,
  type ObjectDiagramProps,
} from "./diagram-objects.ts";
import { SceneSchema } from "./scenes.ts";
import { StoryboardSchema } from "./storyboard.ts";

function fixture(): ObjectDiagramProps {
  return {
    objectVersion: 1,
    title: "AI agent architecture",
    layout: "horizontal",
    animation: "flow",
    nodes: [
      { id: "client", label: "Browser", kind: "browser" },
      {
        id: "gateway",
        label: "Gateway",
        kind: "api",
        groupId: "cloud",
      },
      {
        id: "agent",
        label: "AI agent",
        kind: "ai-agent",
        groupId: "runtime",
      },
      {
        id: "memory",
        label: "Memory",
        kind: "memory",
        groupId: "runtime",
      },
    ],
    groups: [
      { id: "cloud", label: "Cloud environment" },
      {
        id: "runtime",
        label: "Agent runtime",
        parentId: "cloud",
      },
    ],
    edges: [
      { from: "client", to: "gateway" },
      { from: "gateway", to: "agent" },
      { from: "agent", to: "memory" },
      { from: "memory", to: "agent" },
    ],
  };
}

describe("detached semantic diagram contracts", () => {
  it.each(DIAGRAM_OBJECT_KINDS)("accepts trusted object kind %s", (kind) => {
    expect(DiagramObjectKindSchema.parse(kind)).toBe(kind);
  });

  it("preserves nested groups, node identity and directed edges", () => {
    const value = fixture();
    const before = structuredClone(value);
    const parsed = ObjectDiagramPropsSchema.parse(value);

    expect(parsed).toEqual(before);
    expect(value).toEqual(before);
    expect(parsed).not.toBe(value);
    expect(parsed.nodes[0]).not.toBe(value.nodes[0]);
  });

  it("accepts a single root object without groups", () => {
    const value = fixture();

    expect(
      ObjectDiagramPropsSchema.parse({
        ...value,
        nodes: [{ id: "one", label: "Server", kind: "server" }],
        groups: [],
        edges: [],
      }).nodes,
    ).toHaveLength(1);
  });

  it("accepts a vertical diagram with valid nested membership", () => {
    expect(
      ObjectDiagramPropsSchema.safeParse({
        ...fixture(),
        layout: "vertical",
      }).success,
    ).toBe(true);
  });

  it("preserves legacy scene parsing and accepts the versioned opt-in", () => {
    const board = StoryboardSchema.parse(
      JSON.parse(
        readFileSync(
          new URL("../../../examples/storyboard.json", import.meta.url),
          "utf8",
        ),
      ),
    );

    const diagram = board.scenes.find((scene) => scene.type === "diagram");

    expect(diagram).toBeDefined();
    expect(SceneSchema.parse(diagram)).toEqual(diagram);

    expect(
      SceneSchema.safeParse({
        ...diagram,
        props: fixture(),
      }).success,
    ).toBe(true);
  });

  it("exposes a structural JSON Schema without bypassing semantic checks", () => {
    const schema = JSON.stringify(getObjectDiagramJsonSchema());

    expect(schema).toContain('"objectVersion"');
    expect(schema).toContain('"ai-agent"');

    const value = {
      ...fixture(),
      edges: [{ from: "agent", to: "missing" }],
    };

    expect(ObjectDiagramPropsWireSchema.safeParse(value).success).toBe(true);
    expect(ObjectDiagramPropsSchema.safeParse(value).success).toBe(false);
  });

  const invalid: [string, (value: ObjectDiagramProps) => unknown][] = [
    [
      "unknown kind",
      (v) => ({
        ...v,
        nodes: [{ ...v.nodes[0], kind: "custom-svg" }],
        groups: [],
        edges: [],
      }),
    ],
    [
      "arbitrary markup",
      (v) => ({
        ...v,
        nodes: [{ ...v.nodes[0], svg: "<svg/>" }, ...v.nodes.slice(1)],
      }),
    ],
    [
      "arbitrary URL",
      (v) => ({
        ...v,
        nodes: [
          { ...v.nodes[0], url: "https://example.com" },
          ...v.nodes.slice(1),
        ],
      }),
    ],
    ["arbitrary executable code", (v) => ({ ...v, javascript: "alert(1)" })],
    ["duplicate nodes", (v) => ({ ...v, nodes: [...v.nodes, v.nodes[0]] })],
    ["duplicate groups", (v) => ({ ...v, groups: [...v.groups, v.groups[0]] })],
    [
      "node and group identity collision",
      (v) => ({
        ...v,
        groups: [...v.groups, { id: "client", label: "Collision" }],
      }),
    ],
    [
      "dangling edge",
      (v) => ({ ...v, edges: [{ from: "agent", to: "missing" }] }),
    ],
    [
      "group used as edge endpoint",
      (v) => ({ ...v, edges: [{ from: "agent", to: "cloud" }] }),
    ],
    ["self edge", (v) => ({ ...v, edges: [{ from: "agent", to: "agent" }] })],
    [
      "duplicate directed edges",
      (v) => ({ ...v, edges: [...v.edges, v.edges[0]] }),
    ],
    [
      "dangling node membership",
      (v) => ({
        ...v,
        nodes: [{ ...v.nodes[0], groupId: "missing" }, ...v.nodes.slice(1)],
      }),
    ],
    [
      "dangling parent",
      (v) => ({
        ...v,
        groups: [v.groups[0], { ...v.groups[1], parentId: "missing" }],
      }),
    ],
    [
      "self-parent cycle",
      (v) => ({
        ...v,
        groups: [{ ...v.groups[0], parentId: "cloud" }, v.groups[1]],
      }),
    ],
    [
      "two-group cycle",
      (v) => ({
        ...v,
        groups: [{ ...v.groups[0], parentId: "runtime" }, v.groups[1]],
      }),
    ],
    [
      "excessive hierarchy depth",
      (v) => ({
        ...v,
        groups: [
          ...v.groups,
          { id: "third", label: "Third", parentId: "runtime" },
        ],
        nodes: [
          ...v.nodes,
          { id: "extra", label: "Extra", kind: "tool", groupId: "third" },
        ],
      }),
    ],
    [
      "empty group",
      (v) => ({
        ...v,
        groups: [...v.groups, { id: "empty", label: "Empty" }],
      }),
    ],
    [
      "excessive node inventory",
      (v) => ({
        ...v,
        nodes: Array.from(
          { length: DIAGRAM_OBJECT_LIMITS.maxNodes + 1 },
          (_, i) => ({ id: `n-${i}`, label: "Node", kind: "server" }),
        ),
        edges: [],
        groups: [],
      }),
    ],
    [
      "excessive group inventory",
      (v) => ({
        ...v,
        groups: Array.from(
          { length: DIAGRAM_OBJECT_LIMITS.maxGroups + 1 },
          (_, i) => ({ id: `g-${i}`, label: "Group" }),
        ),
      }),
    ],
    [
      "excessive edge inventory",
      (v) => ({
        ...v,
        edges: Array.from(
          { length: DIAGRAM_OBJECT_LIMITS.maxEdges + 1 },
          () => ({ from: "client", to: "agent" }),
        ),
      }),
    ],
    ["unsupported object version", (v) => ({ ...v, objectVersion: 2 })],
    ["unsupported layout", (v) => ({ ...v, layout: "arbitrary" })],
    [
      "blank label",
      (v) => ({
        ...v,
        nodes: [{ ...v.nodes[0], label: "   " }, ...v.nodes.slice(1)],
      }),
    ],
    [
      "overlong label",
      (v) => ({
        ...v,
        nodes: [{ ...v.nodes[0], label: "x".repeat(41) }, ...v.nodes.slice(1)],
      }),
    ],
  ];

  it.each(invalid)("rejects %s", (_, mutate) => {
    expect(ObjectDiagramPropsSchema.safeParse(mutate(fixture())).success).toBe(
      false,
    );
  });
});
