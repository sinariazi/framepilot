import {
  ObjectDiagramPropsSchema,
  type DiagramObjectNode,
  type ObjectDiagramProps,
  type Scene,
} from "@framepilot/schemas";

type DiagramScene = Extract<Scene, { type: "diagram" }>;
type LegacyProps = Exclude<DiagramScene["props"], ObjectDiagramProps>;

export function convertDiagram(props: LegacyProps) {
  return ObjectDiagramPropsSchema.safeParse({
    ...props,
    objectVersion: 1,
    layout: props.layout === "radial" ? "horizontal" : props.layout,
    nodes: props.nodes.map((node) => ({ ...node, kind: "generic" })),
    groups: [],
  });
}

export function pruneEmptyGroups(props: ObjectDiagramProps) {
  const groups = new Map(props.groups.map((group) => [group.id, group]));
  const occupied = new Set<string>();
  for (const node of props.nodes) {
    let id = node.groupId;
    const visited = new Set<string>();
    while (id !== undefined && !visited.has(id)) {
      visited.add(id);
      occupied.add(id);
      id = groups.get(id)?.parentId;
    }
  }
  return {
    ...props,
    groups: props.groups.filter((group) => occupied.has(group.id)),
  };
}

export function removeDiagramNode(props: ObjectDiagramProps, id: string) {
  return pruneEmptyGroups({
    ...props,
    nodes: props.nodes.filter((node) => node.id !== id),
    edges: props.edges.filter((edge) => edge.from !== id && edge.to !== id),
  });
}

export function moveDiagramNode(
  props: ObjectDiagramProps,
  id: string,
  groupId: string | undefined,
) {
  return pruneEmptyGroups({
    ...props,
    nodes: props.nodes.map((node) =>
      node.id === id ? { ...node, groupId } : node,
    ),
  });
}

export function wrapDiagramNode(
  props: ObjectDiagramProps,
  node: DiagramObjectNode,
  id: string,
) {
  const group = { id, label: "New group", parentId: node.groupId };
  return {
    ...props,
    groups: [...props.groups, group],
    nodes: props.nodes.map((item) =>
      item.id === node.id ? { ...item, groupId: id } : item,
    ),
  };
}

// Removing a boundary promotes its members rather than deleting content.
export function removeDiagramGroup(props: ObjectDiagramProps, id: string) {
  const parentId = props.groups.find((group) => group.id === id)?.parentId;
  return {
    ...props,
    groups: props.groups
      .filter((group) => group.id !== id)
      .map((group) => {
        if (group.parentId === id) return { ...group, parentId };
        return group;
      }),
    nodes: props.nodes.map((node) =>
      node.groupId === id ? { ...node, groupId: parentId } : node,
    ),
  };
}

export function availableDiagramEdges(props: ObjectDiagramProps) {
  return props.nodes.flatMap((from) =>
    props.nodes
      .filter(
        (to) =>
          to.id !== from.id &&
          !props.edges.some(
            (edge) => edge.from === from.id && edge.to === to.id,
          ),
      )
      .map((to) => ({ from: from.id, to: to.id })),
  );
}
