import {
  FormatSchema,
  ObjectDiagramPropsSchema,
  type DiagramObjectEdge,
  type DiagramObjectGroup,
  type DiagramObjectNode,
  type ObjectDiagramProps,
  type TechnicalLifecycleTargets,
  type VideoFormat,
} from "@framepilot/schemas";

export type DiagramPoint = { x: number; y: number };

export type DiagramRect = DiagramPoint & {
  width: number;
  height: number;
};

export type PositionedDiagramNode = DiagramObjectNode & {
  rect: DiagramRect;
};

export type PositionedDiagramGroup = DiagramObjectGroup & {
  rect: DiagramRect;
  header: DiagramRect;
  depth: number;
};

export type RoutedDiagramEdge = DiagramObjectEdge & {
  id: string;
  points: DiagramPoint[];
};

export type ObjectDiagramLayout = {
  width: number;
  height: number;
  direction: "horizontal" | "vertical";
  scale: number;
  nodes: PositionedDiagramNode[];
  groups: PositionedDiagramGroup[];
  edges: RoutedDiagramEdge[];
  dense: boolean;
};

// Derived only from the measured manifest; not an AI/creator wire field.
export type TechnicalSpatialSlots = {
  template: ObjectDiagramProps;
  slots: readonly number[];
  entranceTargets?: readonly string[];
  lifecycle?: TechnicalLifecycleTargets;
};

const NODE_WIDTH = 180;
const NODE_HEIGHT = 124;
const GAP = 32;
const GROUP_PADDING = 24;
const GROUP_HEADER = 52;
const OUTER_MARGIN = 24;
const CLEARANCE = 8;
const PORT_OFFSET = 14;

type Block = {
  width: number;
  height: number;
  order: number;
  node?: DiagramObjectNode;
  group?: DiagramObjectGroup;
  children: Placement[];
};

type Placement = {
  block: Block;
  x: number;
  y: number;
};

type Packed = {
  width: number;
  height: number;
  children: Placement[];
};

type Direction = ObjectDiagramLayout["direction"];

function pack(
  blocks: Block[],
  direction: Direction,
  targetRatio: number,
  gap = GAP,
  columnsOnly?: number,
): Packed {
  if (!blocks.length) {
    throw new Error("Cannot lay out an empty diagram container.");
  }

  let selected: Packed | undefined;
  let best = Infinity;

  for (let columns = 1; columns <= blocks.length; columns++) {
    if (columnsOnly !== undefined && columns !== columnsOnly) continue;
    const rows = Math.ceil(blocks.length / columns);
    const widths = Array<number>(columns).fill(0);
    const heights = Array<number>(rows).fill(0);

    const cells = blocks.map((block, index) => {
      const col =
        direction === "horizontal" ? index % columns : Math.floor(index / rows);

      const row =
        direction === "horizontal" ? Math.floor(index / columns) : index % rows;

      widths[col] = Math.max(widths[col]!, block.width);
      heights[row] = Math.max(heights[row]!, block.height);

      return { block, col, row };
    });

    if (widths.includes(0) || heights.includes(0)) continue;

    const width =
      widths.reduce((sum, value) => sum + value, 0) + gap * (columns - 1);

    const height =
      heights.reduce((sum, value) => sum + value, 0) + gap * (rows - 1);

    // Score aspect fit and compactness without browser measurement.
    const score =
      Math.abs(Math.log(width / height / targetRatio)) +
      (width * height) / 10_000_000;

    if (score >= best) continue;

    best = score;

    selected = {
      width,
      height,
      children: cells.map(({ block, col, row }) => ({
        block,
        x:
          widths.slice(0, col).reduce((a, b) => a + b, 0) +
          gap * col +
          (widths[col]! - block.width) / 2,
        y:
          heights.slice(0, row).reduce((a, b) => a + b, 0) +
          gap * row +
          (heights[row]! - block.height) / 2,
      })),
    };
  }

  if (!selected) {
    throw new Error("Unable to select a bounded diagram layout.");
  }

  return selected;
}

function buildTree(
  props: ObjectDiagramProps,
  direction: Direction,
  ratio: number,
  directed?: { portrait: boolean; linear: boolean },
): Packed {
  const members = (parentId: string | undefined): Block[] => {
    const direct = props.nodes.flatMap((node, order) =>
      node.groupId === parentId
        ? [
            {
              node,
              order,
              width: directed
                ? directed.portrait
                  ? 320
                  : 230
                : props.artworkPresentation?.version === 2
                  ? 260
                  : props.artworkPresentation
                    ? 210
                    : NODE_WIDTH,
              height: directed
                ? directed.portrait
                  ? 145
                  : 190
                : props.artworkPresentation?.version === 2
                  ? 228
                  : props.artworkPresentation
                    ? 178
                    : NODE_HEIGHT,
              children: [],
            },
          ]
        : [],
    );

    const nested = props.groups
      .filter((group) => group.parentId === parentId)
      .map((group): Block => {
        const children = members(group.id);
        const packed = pack(children, direction, ratio, directed ? 76 : GAP);

        return {
          group,
          order: Math.min(...children.map((child) => child.order)),
          width: packed.width + GROUP_PADDING * 2,
          height: packed.height + GROUP_HEADER + GROUP_PADDING,
          children: packed.children.map((entry) => ({
            ...entry,
            x: entry.x + GROUP_PADDING,
            y: entry.y + GROUP_HEADER,
          })),
        };
      });

    return [...direct, ...nested].sort((a, b) => a.order - b.order);
  };

  const roots = members(undefined);
  return pack(
    roots,
    direction,
    ratio,
    directed ? 76 : GAP,
    directed?.linear ? (directed.portrait ? 1 : roots.length) : undefined,
  );
}

export function diagramRectContains(
  outer: DiagramRect,
  inner: DiagramRect,
): boolean {
  const epsilon = 1e-7;

  return (
    inner.x >= outer.x - epsilon &&
    inner.y >= outer.y - epsilon &&
    inner.x + inner.width <= outer.x + outer.width + epsilon &&
    inner.y + inner.height <= outer.y + outer.height + epsilon
  );
}

export function diagramRectsOverlap(a: DiagramRect, b: DiagramRect): boolean {
  const epsilon = 1e-7;

  return (
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > epsilon &&
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > epsilon
  );
}

function expanded(rect: DiagramRect, clearance: number): DiagramRect {
  return {
    x: rect.x - clearance,
    y: rect.y - clearance,
    width: rect.width + clearance * 2,
    height: rect.height + clearance * 2,
  };
}

function inside(point: DiagramPoint, rect: DiagramRect): boolean {
  return (
    point.x > rect.x &&
    point.x < rect.x + rect.width &&
    point.y > rect.y &&
    point.y < rect.y + rect.height
  );
}

// Boundary contact is permitted. Traversing an interior is not.
export function segmentCrossesDiagramRect(
  a: DiagramPoint,
  b: DiagramPoint,
  rect: DiagramRect,
): boolean {
  const epsilon = 1e-7;

  if (Math.abs(a.x - b.x) < epsilon) {
    return (
      a.x > rect.x + epsilon &&
      a.x < rect.x + rect.width - epsilon &&
      Math.min(Math.max(a.y, b.y), rect.y + rect.height) -
        Math.max(Math.min(a.y, b.y), rect.y) >
        epsilon
    );
  }

  if (Math.abs(a.y - b.y) < epsilon) {
    return (
      a.y > rect.y + epsilon &&
      a.y < rect.y + rect.height - epsilon &&
      Math.min(Math.max(a.x, b.x), rect.x + rect.width) -
        Math.max(Math.min(a.x, b.x), rect.x) >
        epsilon
    );
  }

  throw new Error("Diagram routing requires orthogonal segments.");
}

type Side = "left" | "right" | "top" | "bottom";

function center(rect: DiagramRect): DiagramPoint {
  return {
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
  };
}

function sideOrder(rect: DiagramRect, target: DiagramRect): Side[] {
  const a = center(rect);
  const b = center(target);
  const dx = b.x - a.x;
  const dy = b.y - a.y;

  const horizontal: Side[] = dx >= 0 ? ["right", "left"] : ["left", "right"];

  const vertical: Side[] = dy >= 0 ? ["bottom", "top"] : ["top", "bottom"];

  return Math.abs(dx) >= Math.abs(dy)
    ? [horizontal[0]!, vertical[0]!, vertical[1]!, horizontal[1]!]
    : [vertical[0]!, horizontal[0]!, horizontal[1]!, vertical[1]!];
}

function port(rect: DiagramRect, side: Side, offset: number) {
  const mid = center(rect);

  switch (side) {
    case "left":
      return {
        point: { x: rect.x, y: mid.y + offset },
        stub: {
          x: rect.x - CLEARANCE,
          y: mid.y + offset,
        },
      };
    case "right":
      return {
        point: {
          x: rect.x + rect.width,
          y: mid.y + offset,
        },
        stub: {
          x: rect.x + rect.width + CLEARANCE,
          y: mid.y + offset,
        },
      };
    case "top":
      return {
        point: { x: mid.x + offset, y: rect.y },
        stub: {
          x: mid.x + offset,
          y: rect.y - CLEARANCE,
        },
      };
    case "bottom":
      return {
        point: {
          x: mid.x + offset,
          y: rect.y + rect.height,
        },
        stub: {
          x: mid.x + offset,
          y: rect.y + rect.height + CLEARANCE,
        },
      };
  }
}

function distance(a: DiagramPoint, b: DiagramPoint) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function simplify(points: DiagramPoint[]): DiagramPoint[] {
  const result: DiagramPoint[] = [];

  for (const point of points) {
    const last = result.at(-1);

    if (last && last.x === point.x && last.y === point.y) {
      continue;
    }

    const prior = result.at(-2);

    if (
      prior &&
      last &&
      ((prior.x === last.x &&
        last.x === point.x &&
        (last.y - prior.y) * (point.y - last.y) >= 0) ||
        (prior.y === last.y &&
          last.y === point.y &&
          (last.x - prior.x) * (point.x - last.x) >= 0))
    ) {
      result[result.length - 1] = point;
    } else {
      result.push(point);
    }
  }

  return result;
}

type RouteTracks = Map<string, [number, number][]>;

function trackSegment(a: DiagramPoint, b: DiagramPoint) {
  const vertical = a.x === b.x;
  const start = vertical ? a.y : a.x;
  const end = vertical ? b.y : b.x;
  return {
    key: vertical ? "x:" + a.x : "y:" + a.y,
    low: Math.min(start, end),
    high: Math.max(start, end),
  };
}

function addTracks(tracks: RouteTracks, points: readonly DiagramPoint[]) {
  for (let i = 1; i < points.length; i++) {
    const { key, low, high } = trackSegment(points[i - 1]!, points[i]!);
    const intervals = tracks.get(key) ?? [];
    intervals.push([low, high]);
    tracks.set(key, intervals);
  }
}

function sharedSegmentLength(
  a: DiagramPoint,
  b: DiagramPoint,
  tracks: RouteTracks,
): number {
  const { key, low, high } = trackSegment(a, b);
  return (tracks.get(key) ?? []).reduce(
    (sum, [start, end]) =>
      sum + Math.max(0, Math.min(high, end) - Math.max(low, start)),
    0,
  );
}

function sharedPathLength(
  points: readonly DiagramPoint[],
  tracks: RouteTracks,
) {
  let total = 0;
  for (let i = 1; i < points.length; i++)
    total += sharedSegmentLength(points[i - 1]!, points[i]!, tracks);
  return total;
}

// Count positive collinear overlap once per distinct edge pair.
export function sharedDiagramRouteLength(edges: readonly RoutedDiagramEdge[]) {
  const tracks: RouteTracks = new Map();
  let total = 0;
  for (const edge of edges) {
    total += sharedPathLength(edge.points, tracks);
    addTracks(tracks, edge.points);
  }
  return total;
}

function extraLanes(values: number[]) {
  const result = [...values];
  for (let i = 1; i < values.length; i++) {
    const a = values[i - 1]!;
    const b = values[i]!;
    if (b - a >= 16) result.push((a + b) / 2);
  }
  return result.sort((a, b) => a - b);
}

// Search a finite rectilinear visibility grid. Coordinates come from
// obstacle boundaries, the endpoint stubs and the outer routing margin.
function routeGrid(
  start: DiagramPoint,
  end: DiagramPoint,
  obstacles: DiagramRect[],
  bounds: DiagramRect,
  tracks?: RouteTracks,
): DiagramPoint[] | null {
  let xs = [
    ...new Set([
      bounds.x,
      bounds.x + bounds.width,
      start.x,
      end.x,
      ...obstacles.flatMap((r) => [r.x, r.x + r.width]),
    ]),
  ].sort((a, b) => a - b);

  let ys = [
    ...new Set([
      bounds.y,
      bounds.y + bounds.height,
      start.y,
      end.y,
      ...obstacles.flatMap((r) => [r.y, r.y + r.height]),
    ]),
  ].sort((a, b) => a - b);

  // Midpoints add at most one lane per existing interval. This keeps
  // the search bounded independently of output resolution.
  if (tracks) {
    xs = extraLanes(xs);
    ys = extraLanes(ys);
  }
  const columns = xs.length;
  const count = columns * ys.length;

  const pointFor = (index: number): DiagramPoint => ({
    x: xs[index % columns]!,
    y: ys[Math.floor(index / columns)]!,
  });

  const indexFor = (p: DiagramPoint) =>
    ys.indexOf(p.y) * columns + xs.indexOf(p.x);

  const source = indexFor(start);
  const target = indexFor(end);

  const blocked = Array.from({ length: count }, (_, index) => {
    const point = pointFor(index);

    return (
      point.x < bounds.x ||
      point.x > bounds.x + bounds.width ||
      point.y < bounds.y ||
      point.y > bounds.y + bounds.height ||
      obstacles.some((rect) => inside(point, rect))
    );
  });

  if (blocked[source] || blocked[target]) return null;

  const costs = Array<number>(count).fill(Infinity);
  const parents = Array<number>(count).fill(-1);
  const open = new Set<number>([source]);

  costs[source] = 0;

  while (open.size) {
    let current = -1;
    let best = Infinity;

    for (const candidate of open) {
      const score = costs[candidate]! + distance(pointFor(candidate), end);

      if (score < best || (score === best && candidate < current)) {
        current = candidate;
        best = score;
      }
    }

    if (current < 0) break;

    if (current === target) {
      const path: DiagramPoint[] = [];
      let cursor = target;

      while (cursor !== -1) {
        path.push(pointFor(cursor));
        cursor = parents[cursor]!;
      }

      return path.reverse();
    }

    open.delete(current);

    const col = current % columns;
    const row = Math.floor(current / columns);

    const neighbors = [
      ...(col > 0 ? [current - 1] : []),
      ...(col + 1 < columns ? [current + 1] : []),
      ...(row > 0 ? [current - columns] : []),
      ...(row + 1 < ys.length ? [current + columns] : []),
    ];

    const a = pointFor(current);

    for (const next of neighbors) {
      if (blocked[next]) continue;

      const b = pointFor(next);

      if (obstacles.some((rect) => segmentCrossesDiagramRect(a, b, rect))) {
        continue;
      }

      const shared = tracks ? sharedSegmentLength(a, b, tracks) : 0;
      const cost = costs[current]! + distance(a, b) + 4 * shared;

      if (cost >= costs[next]!) continue;

      costs[next] = cost;
      parents[next] = current;
      open.add(next);
    }
  }

  return null;
}

function routeEdge(
  edge: DiagramObjectEdge,
  nodes: Map<string, PositionedDiagramNode>,
  groups: PositionedDiagramGroup[],
  bounds: DiagramRect,
): RoutedDiagramEdge {
  const from = nodes.get(edge.from);
  const to = nodes.get(edge.to);

  if (!from || !to) {
    throw new Error("Unresolved object diagram edge.");
  }

  const obstacles = [
    ...Array.from(nodes.values(), (node) => expanded(node.rect, CLEARANCE)),
    ...groups.map((group) => expanded(group.header, 4)),
  ];

  // Reciprocal edges receive opposite port offsets. Shared route
  // segments and edge crossings are still permitted in this version.
  const offset = edge.from < edge.to ? PORT_OFFSET : -PORT_OFFSET;

  for (const sourceSide of sideOrder(from.rect, to.rect)) {
    const start = port(from.rect, sourceSide, offset);

    for (const targetSide of sideOrder(to.rect, from.rect)) {
      const end = port(to.rect, targetSide, offset);

      const middle = routeGrid(start.stub, end.stub, obstacles, bounds);

      if (!middle) continue;

      return {
        ...edge,
        id: `${edge.from}:${edge.to}`,
        points: simplify([start.point, ...middle, end.point]),
      };
    }
  }

  throw new Error(`No safe route for diagram edge ${edge.from}:${edge.to}.`);
}

function pathLength(points: readonly DiagramPoint[]) {
  return points
    .slice(1)
    .reduce((sum, point, index) => sum + distance(points[index]!, point), 0);
}

function stubAt(port: DiagramPoint, next: DiagramPoint): DiagramPoint {
  return {
    x: port.x + Math.sign(next.x - port.x) * CLEARANCE,
    y: port.y + Math.sign(next.y - port.y) * CLEARANCE,
  };
}

function refineRoutes(
  original: RoutedDiagramEdge[],
  nodes: Map<string, PositionedDiagramNode>,
  groups: PositionedDiagramGroup[],
  bounds: DiagramRect,
) {
  const edges = [...original];
  const obstacles = [
    ...Array.from(nodes.values(), (node) => expanded(node.rect, CLEARANCE)),
    ...groups.map((group) => expanded(group.header, 4)),
  ];

  // A single deterministic pass. Each accepted replacement decreases
  // total pairwise overlap, without changing ports or obstacle clearance.
  for (const [index, edge] of edges.entries()) {
    const tracks: RouteTracks = new Map();
    for (const [otherIndex, other] of edges.entries()) {
      if (otherIndex !== index) addTracks(tracks, other.points);
    }
    const before = sharedPathLength(edge.points, tracks);
    if (before === 0) continue;

    const start = edge.points[0]!;
    const end = edge.points.at(-1)!;
    const middle = routeGrid(
      stubAt(start, edge.points[1]!),
      stubAt(end, edge.points.at(-2)!),
      obstacles,
      bounds,
      tracks,
    );
    if (!middle) continue;

    const points = simplify([start, ...middle, end]);
    if (
      sharedPathLength(points, tracks) < before &&
      pathLength(points) <= pathLength(edge.points) * 1.5 + 32
    )
      edges[index] = { ...edge, points };
  }
  return edges;
}

export function layoutObjectDiagram(
  input: unknown,
  formatInput: VideoFormat,
  mode:
    | "original"
    | "animated"
    | "animated-packing"
    | "authored-directed" = "original",
  spatial?: TechnicalSpatialSlots,
): ObjectDiagramLayout {
  const props = ObjectDiagramPropsSchema.parse(input);
  const format = FormatSchema.parse(formatInput);
  const portrait = format.height > format.width;
  const template = spatial
    ? ObjectDiagramPropsSchema.parse(spatial.template)
    : props;
  if (
    spatial &&
    (mode !== "animated" ||
      props.artworkPresentation?.version !== 2 ||
      template.artworkPresentation?.version !== 2 ||
      props.groups.length ||
      template.groups.length ||
      props.layout !== template.layout ||
      spatial.slots.length !== props.nodes.length ||
      new Set(spatial.slots).size !== props.nodes.length ||
      spatial.slots.some(
        (slot) =>
          !Number.isInteger(slot) || slot < 0 || slot >= template.nodes.length,
      ))
  )
    throw new Error("Invalid derived technical spatial slots.");

  const directed =
    mode === "authored-directed"
      ? {
          portrait,
          linear:
            !props.groups.length &&
            props.edges.every(
              (e) =>
                Math.abs(
                  props.nodes.findIndex((n) => n.id === e.from) -
                    props.nodes.findIndex((n) => n.id === e.to),
                ) === 1,
            ),
        }
      : undefined;
  const direction: Direction = portrait
    ? "vertical"
    : directed
      ? "horizontal"
      : props.layout;

  // Logical viewport coordinates, independent of pixel resolution.
  const width = portrait ? 600 : 1000;
  const height = portrait ? 1000 : 600;

  const ratio = directed
    ? portrait
      ? 0.65
      : 3.1
    : direction === "horizontal"
      ? width / height
      : 0.65;

  let tree = buildTree(template, direction, ratio, directed);

  // The original candidate wins ties. Only explicit animation plans
  // opt into the portrait search; historical diagram geometry is stable.
  if (portrait && mode !== "original" && !directed) {
    const fit = (candidate: Packed) =>
      Math.min(
        width / (candidate.width + OUTER_MARGIN * 2),
        height / (candidate.height + OUTER_MARGIN * 2),
        2,
      );
    for (const candidateRatio of [0.35, 0.45, 0.5, 0.6, 0.75, 0.9, 1.2]) {
      const candidate = buildTree(template, direction, candidateRatio);
      if (fit(candidate) > fit(tree)) tree = candidate;
    }
  }
  const nodes = new Map<string, PositionedDiagramNode>();
  const groups: PositionedDiagramGroup[] = [];

  function place(block: Block, x: number, y: number, depth: number) {
    const rect = {
      x,
      y,
      width: block.width,
      height: block.height,
    };

    if (block.node) {
      nodes.set(block.node.id, {
        ...block.node,
        rect,
      });
    }

    if (block.group) {
      groups.push({
        ...block.group,
        depth,
        rect,
        header: {
          x: x + 10,
          y: y + 6,
          width: block.width - 20,
          height: 28,
        },
      });
    }

    for (const child of block.children) {
      place(
        child.block,
        x + child.x,
        y + child.y,
        block.group ? depth + 1 : depth,
      );
    }
  }

  for (const child of tree.children) {
    place(child.block, OUTER_MARGIN + child.x, OUTER_MARGIN + child.y, 1);
  }

  const logical = {
    x: 0,
    y: 0,
    width: tree.width + OUTER_MARGIN * 2,
    height: tree.height + OUTER_MARGIN * 2,
  };

  if (spatial) {
    // All slots, including unoccupied ones, remain routing obstacles.
    // Reserved entries never enter the rendered node/edge roster.
    const rects = template.nodes.map((node) => nodes.get(node.id)!.rect);
    nodes.clear();
    rects.forEach((rect, slot) => {
      const index = spatial.slots.indexOf(slot);
      const node =
        index >= 0
          ? props.nodes[index]!
          : { ...template.nodes[slot]!, id: ":reserved-" + slot };
      nodes.set(node.id, { ...node, rect });
    });
  }

  const originalEdges = props.edges.map((edge) =>
    routeEdge(edge, nodes, groups, logical),
  );
  const edges =
    (mode === "animated" || mode === "authored-directed") && !spatial
      ? refineRoutes(originalEdges, nodes, groups, logical)
      : originalEdges;

  const scale = Math.min(
    width / logical.width,
    height / logical.height,
    props.artworkPresentation?.version === 2 ? 3 : 2,
  );

  const offsetX = (width - logical.width * scale) / 2;
  const offsetY = (height - logical.height * scale) / 2;

  const transformPoint = (point: DiagramPoint): DiagramPoint => ({
    x: point.x * scale + offsetX,
    y: point.y * scale + offsetY,
  });

  const transformRect = (rect: DiagramRect): DiagramRect => ({
    ...transformPoint(rect),
    width: rect.width * scale,
    height: rect.height * scale,
  });

  return {
    width,
    height,
    direction,
    scale,
    nodes: props.nodes.map((node) => {
      const positioned = nodes.get(node.id);

      if (!positioned) {
        throw new Error("Missing positioned diagram node.");
      }

      return {
        ...positioned,
        rect: transformRect(positioned.rect),
      };
    }),
    groups: groups.map((group) => ({
      ...group,
      rect: transformRect(group.rect),
      header: transformRect(group.header),
    })),
    edges: edges.map((edge) => ({
      ...edge,
      points: edge.points.map(transformPoint),
    })),
    // Geometric fit alone does not establish text readability.
    dense: NODE_WIDTH * scale < 95 || NODE_HEIGHT * scale < 65,
  };
}
