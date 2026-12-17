import { clamp01, easeOutCubic, frameProgress } from "./animation.ts";

export type Point = { x: number; y: number };
export type GraphNode = Point & { id: string; width: number; height: number };

export function stagedProgress(
  frame: number,
  duration: number,
  index: number,
  count: number,
  fps: number,
): number {
  const end = Math.min(duration - 1, Math.round(fps * 1.6));
  const start = count <= 1 ? 0 : Math.floor((end * 0.55 * index) / (count - 1));
  return easeOutCubic(
    frameProgress(
      frame,
      start,
      Math.max(start, Math.round(start + end * 0.45)),
    ),
  );
}

export function graphLayout(
  ids: readonly string[],
  layout: "horizontal" | "vertical" | "radial",
  width: number,
  height: number,
): GraphNode[] {
  if (!ids.length) return [];
  if (layout === "radial" && ids.length > 1) {
    const nodeWidth = Math.min(
      width * 0.25,
      width / Math.max(3, Math.ceil(ids.length / 2)),
    );
    const nodeHeight = Math.min(
      height * 0.19,
      height / Math.max(3, Math.ceil(ids.length / 2)),
    );
    const rx = (width - nodeWidth) * 0.45;
    const ry = (height - nodeHeight) * 0.45;
    return ids.map((id, i) => {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / ids.length;
      return {
        id,
        x: width / 2 + rx * Math.cos(angle),
        y: height / 2 + ry * Math.sin(angle),
        width: nodeWidth,
        height: nodeHeight,
      };
    });
  }
  const horizontal = layout !== "vertical";
  const longSlots = Math.min(
    ids.length,
    horizontal ? (width >= height ? 4 : 2) : height >= width ? 4 : 3,
  );
  const shortSlots = Math.ceil(ids.length / longSlots);
  const cols = horizontal ? longSlots : shortSlots;
  const rows = horizontal ? shortSlots : longSlots;
  const cellW = width / cols;
  const cellH = height / rows;
  return ids.map((id, i) => {
    const col = horizontal ? i % cols : Math.floor(i / rows);
    const row = horizontal ? Math.floor(i / cols) : i % rows;
    return {
      id,
      x: (col + 0.5) * cellW,
      y: (row + 0.5) * cellH,
      width: Math.min(cellW * 0.72, width * 0.55),
      height: Math.min(cellH * 0.62, height * 0.28),
    };
  });
}

// Edge endpoints at the boundaries of rectangular nodes, not their centers.
export function edgeEndpoints(
  from: GraphNode,
  to: GraphNode,
): { from: Point; to: Point } {
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const scale = (node: GraphNode) =>
    1 /
    Math.max(Math.abs(dx) / (node.width / 2), Math.abs(dy) / (node.height / 2));
  if (dx === 0 && dy === 0)
    return { from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y } };
  const a = scale(from),
    b = scale(to);
  return {
    from: { x: from.x + dx * a, y: from.y + dy * a },
    to: { x: to.x - dx * b, y: to.y - dy * b },
  };
}

export function chartDomain(values: readonly number[]) {
  const min = Math.min(0, ...values),
    max = Math.max(0, ...values);
  return { min, max: max === min ? min + 1 : max };
}

export function chartY(
  value: number,
  domain: { min: number; max: number },
  top: number,
  height: number,
): number {
  return top + height * (1 - (value - domain.min) / (domain.max - domain.min));
}

export function visibleLine(
  points: readonly Point[],
  progress: number,
): Point[] {
  if (points.length < 2) return [...points];
  const position = clamp01(progress) * (points.length - 1);
  const index = Math.floor(position);
  const prefix = points.slice(0, index + 1);
  const next = points[index + 1],
    current = points[index];
  if (next && current && position > index)
    prefix.push({
      x: current.x + (next.x - current.x) * (position - index),
      y: current.y + (next.y - current.y) * (position - index),
    });
  return prefix;
}

export function walkPhase(frame: number, fps: number): number {
  return Math.sin((frame / fps) * Math.PI * 2 * 1.5);
}


// Interpolate by distance along a renderer-owned polyline. Shared by
// linear and obstacle-routed illustrative token movement.
export function pointAlongPolyline(points: readonly Point[], progress: number): Point {
  if (!points.length) throw Error("Cannot interpolate an empty route.");
  const lengths=points.slice(1).map((p,i)=>Math.hypot(p.x-points[i]!.x,p.y-points[i]!.y));
  let distance=clamp01(progress)*lengths.reduce((sum,n)=>sum+n,0);
  for (const [i,len] of lengths.entries()) {
    if(distance<=len||i===lengths.length-1) {
      const a=points[i]!,b=points[i+1]!;
      const p=len?Math.min(1,distance/len):1;
      return {x:a.x+(b.x-a.x)*p,y:a.y+(b.y-a.y)*p};
    }
    distance-=len;
  }
  return points.at(-1)!;
}
