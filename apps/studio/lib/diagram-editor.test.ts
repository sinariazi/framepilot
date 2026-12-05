import { describe, expect, it } from "vitest";
import {
  ObjectDiagramPropsSchema,
  StoryboardSchema,
  type ObjectDiagramProps,
} from "@framepilot/schemas";
import agent from "../../../examples/object-diagram-agent.json";
import {
  availableDiagramEdges,
  convertDiagram,
  moveDiagramNode,
  removeDiagramGroup,
  removeDiagramNode,
  wrapDiagramNode,
} from "./diagram-editor.ts";
import {
  newScene,
  replaceScene,
  validateStoryboard,
} from "./storyboard-editor.ts";

function fixture(): ObjectDiagramProps {
  return ObjectDiagramPropsSchema.parse(agent);
}

const valid = (props: ObjectDiagramProps) =>
  expect(ObjectDiagramPropsSchema.safeParse(props).success).toBe(true);

describe("semantic diagram authoring", () => {
  it("converts a legacy diagram without losing IDs, labels or connections", () => {
    const scene = newScene("scene", "diagram");
    if (scene.type !== "diagram" || "objectVersion" in scene.props)
      throw Error("Expected legacy diagram");
    const result = convertDiagram({ ...scene.props, layout: "radial" });
    expect(result.success).toBe(true);
    if (!result.success) throw result.error;
    expect(result.data).toMatchObject({
      objectVersion: 1,
      layout: "horizontal",
      nodes: scene.props.nodes.map((node) => ({ ...node, kind: "generic" })),
      edges: scene.props.edges,
      groups: [],
    });
    expect(scene.props).not.toHaveProperty("objectVersion");
  });

  it("refuses conversion rather than silently truncating legacy labels", () => {
    const scene = newScene("scene", "diagram");
    if (scene.type !== "diagram" || "objectVersion" in scene.props)
      throw Error("Expected legacy diagram");
    expect(
      convertDiagram({ ...scene.props, title: "x".repeat(81) }).success,
    ).toBe(false);
  });

  it("removes a node and its incident edges without mutating input", () => {
    const props = fixture();
    const before = structuredClone(props);
    const result = removeDiagramNode(props, "agent");
    valid(result);
    expect(result.nodes.some((node) => node.id === "agent")).toBe(false);
    expect(
      result.edges.some((edge) => edge.from === "agent" || edge.to === "agent"),
    ).toBe(false);
    expect(props).toEqual(before);
  });

  it("prunes empty nested groups when the last descendant leaves", () => {
    let props = fixture();
    for (const id of ["agent", "memory", "tool"]) {
      props = moveDiagramNode(props, id, undefined);
      valid(props);
    }
    expect(props.groups.map((group) => group.id)).toEqual(["cloud"]);
  });

  it("wraps an existing object in a group without losing connections", () => {
    const props = fixture();
    const result = wrapDiagramNode(props, props.nodes[0]!, "client-group");
    valid(result);
    expect(result.nodes[0]?.groupId).toBe("client-group");
    expect(result.edges).toEqual(props.edges);
  });

  it("allows nested grouping and rejects excessive depth", () => {
    const props = fixture();
    const gateway = props.nodes.find((node) => node.id === "api")!;
    valid(wrapDiagramNode(props, gateway, "gateway-group"));
    const agentNode = props.nodes.find((node) => node.id === "agent")!;
    expect(
      ObjectDiagramPropsSchema.safeParse(
        wrapDiagramNode(props, agentNode, "too-deep"),
      ).success,
    ).toBe(false);
  });

  it("promotes child groups and objects when removing a parent boundary", () => {
    const props = fixture();
    const result = removeDiagramGroup(props, "cloud");
    valid(result);
    expect(result.groups).toEqual([
      { id: "runtime", label: "Agent runtime", parentId: undefined },
    ]);
    expect(result.nodes.find((node) => node.id === "api")?.groupId).toBe(
      undefined,
    );
    expect(result.edges).toEqual(props.edges);
  });

  it("offers only missing directed non-self connections", () => {
    const props = fixture();
    for (const edge of availableDiagramEdges(props)) {
      expect(edge.from).not.toBe(edge.to);
      expect(props.edges).not.toContainEqual(edge);
    }
    expect(availableDiagramEdges(props)).toHaveLength(6 * 5 - 8);
  });

  it("retains edited props in a validated storyboard JSON round trip", () => {
    const scene = newScene("scene", "diagram", "A narrated architecture.");
    const board = StoryboardSchema.parse({
      schemaVersion: 1,
      title: "Architecture",
      themeId: "minimal-ink",
      format: { width: 1920, height: 1080, fps: 30 },
      scenes: [scene],
    });
    const props = moveDiagramNode(fixture(), "memory", "cloud");
    const updated = replaceScene(board, { ...scene, type: "diagram", props });
    expect(validateStoryboard(updated)).toEqual([]);
    const restored = StoryboardSchema.parse(
      JSON.parse(JSON.stringify(updated)),
    );
    expect(restored.scenes[0]?.props).toEqual(
      JSON.parse(JSON.stringify(props)),
    );
    expect(board.scenes[0]).toEqual(scene);
    expect(updated.scenes[0]?.narration).toBe(scene.narration);
  });
});
