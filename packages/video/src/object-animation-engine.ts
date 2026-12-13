import {
  FormatSchema,
  LIMITS,
  validateObjectAnimationBinding,
  technicalTrafficIssue,
  unavailableTechnicalNode,
  ObjectStatusSchema,
  type TechnicalNodeState,
  type ObjectAnimationEvent,
  type ObjectStatus,
  type VideoFormat,
} from "@framepilot/schemas";
import {
  layoutObjectDiagram,
  type DiagramPoint,
  type DiagramRect,
  type TechnicalSpatialSlots,
} from "./object-diagram-layout.ts";

type NodeEvent = Extract<ObjectAnimationEvent, { nodeId: string }>;
type EdgeEvent = Extract<ObjectAnimationEvent, { from: string }>;

const active = (event: ObjectAnimationEvent, frame: number) =>
  event.startFrame <= frame && frame < event.endFrame;

function progress(event: ObjectAnimationEvent, frame: number) {
  return (frame - event.startFrame + 1) / (event.endFrame - event.startFrame);
}

function envelope(event: ObjectAnimationEvent, frame: number) {
  const phase =
    (frame - event.startFrame + 1) / (event.endFrame - event.startFrame + 1);
  return Math.sin(Math.PI * phase);
}

function visibility(events: readonly NodeEvent[], frame: number) {
  let opacity = events[0]?.type === "enter" ? 0 : 1;
  for (const event of events) {
    if (frame < event.startFrame) break;
    const value = active(event, frame) ? progress(event, frame) : 1;
    opacity = event.type === "enter" ? value : 1 - value;
  }
  return opacity;
}

function edgeProgress(events: readonly EdgeEvent[], frame: number) {
  const disconnect = events.find((event) => event.type === "disconnect");
  if (disconnect && frame >= disconnect.startFrame)
    return frame >= disconnect.endFrame ? 0 : 1 - progress(disconnect, frame);
  const draw = events.find((event) => event.type === "draw");
  if (!draw || frame >= draw.endFrame) return 1;
  if (frame < draw.startFrame) return 0;
  return progress(draw, frame);
}

// Keep the original route interior fixed. Within the reserved endpoint
// clearance, use an orthogonal elbow to track the translated card port.
function shiftedStart(
  points: readonly DiagramPoint[],
  offset: DiagramPoint,
  clearance: number,
): DiagramPoint[] {
  if (!offset.x && !offset.y) return [...points];
  const a = points[0]!;
  const b = points[1]!;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distance = Math.min(clearance, Math.abs(dx) + Math.abs(dy));
  const anchor = {
    x: a.x + Math.sign(dx) * distance,
    y: a.y + Math.sign(dy) * distance,
  };
  const port = { x: a.x + offset.x, y: a.y + offset.y };
  const elbow = dx ? { x: anchor.x, y: port.y } : { x: port.x, y: anchor.y };
  return [port, elbow, anchor, ...points.slice(1)];
}

function trackEndpoints(
  points: readonly DiagramPoint[],
  from: DiagramPoint,
  to: DiagramPoint,
  scale: number,
) {
  const first = shiftedStart(points, from, 8 * scale);
  const last = shiftedStart(first.reverse(), to, 8 * scale).reverse();
  return last
    .filter(
      (point, index) =>
        index === 0 ||
        point.x !== last[index - 1]!.x ||
        point.y !== last[index - 1]!.y,
    )
    .map((point) => ({ ...point }));
}

// Distance-based sampling works for unequal segments and exact endpoints.
export function sampleObjectRoute(
  points: readonly DiagramPoint[],
  fraction: number,
): DiagramPoint {
  if (
    !points.length ||
    !Number.isFinite(fraction) ||
    fraction < 0 ||
    fraction > 1 ||
    points.some(
      (point) => !Number.isFinite(point.x) || !Number.isFinite(point.y),
    )
  )
    throw new Error("Invalid packet route or progress.");
  if (fraction === 0) return { ...points[0]! };
  if (fraction === 1) return { ...points.at(-1)! };
  const lengths = points.slice(1).map((point, index) => {
    const prior = points[index]!;
    return Math.hypot(point.x - prior.x, point.y - prior.y);
  });
  let remaining = lengths.reduce((sum, length) => sum + length, 0) * fraction;
  for (const [index, length] of lengths.entries()) {
    if (length === 0) continue;
    if (remaining <= length) {
      const a = points[index]!;
      const b = points[index + 1]!;
      const t = remaining / length;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    remaining -= length;
  }
  return { ...points.at(-1)! };
}

export type AnimatedObjectState = {
  id: string;
  rect: DiagramRect;
  opacity: number;
  emphasis: number;
  offset: DiagramPoint;
  status?: ObjectStatus;
  stateProgress?: number;
  rejection?: number;
};

export type AnimatedEdgeState = {
  id: string;
  points: DiagramPoint[];
  progress: number;
  opacity: number;
  blocked?: boolean;
  packet: {
    eventId: string;
    position: DiagramPoint;
    progress: number;
    kind?: "probe";
  } | null;
};

export function compileObjectAnimation(
  input: unknown,
  formatInput: VideoFormat,
  durationInFrames: number,
  technicalState?: readonly TechnicalNodeState[],
  technicalSpatial?: TechnicalSpatialSlots,
) {
  const format = FormatSchema.parse(formatInput);
  const { diagram, plan } = validateObjectAnimationBinding(
    input,
    durationInFrames,
  );
  if (durationInFrames > LIMITS.maxSceneSeconds * format.fps)
    throw new Error("Animation exceeds the format-specific duration limit.");
  const initialStatuses = new Map(
    technicalState?.map((item) => [
      item.nodeId,
      ObjectStatusSchema.parse(item.status),
    ]),
  );
  if (technicalState !== undefined) {
    if (
      diagram.artworkPresentation?.version !== 2 ||
      initialStatuses.size !== technicalState.length ||
      technicalState.some(
        (item) => !diagram.nodes.some((node) => node.id === item.nodeId),
      )
    )
      throw Error("Invalid derived technical state.");
    const issue = technicalTrafficIssue(
      plan.events,
      technicalState,
      technicalSpatial?.entranceTargets,
      technicalSpatial?.lifecycle,
    );
    if (issue) throw Error(issue);
  }
  if (technicalSpatial && technicalState === undefined)
    throw new Error(
      "Technical spatial slots require a measured technical state.",
    );
  const layout = layoutObjectDiagram(
    diagram,
    format,
    "animated",
    technicalSpatial,
  );
  const events = [...plan.events].sort((a, b) => a.startFrame - b.startFrame);
  const nodeEvents = new Map(
    layout.nodes.map((node) => [
      node.id,
      events.filter(
        (event): event is NodeEvent =>
          "nodeId" in event && event.nodeId === node.id,
      ),
    ]),
  );
  const visibilityEvents = new Map(
    [...nodeEvents].map(([id, list]) => [
      id,
      list.filter((event) => event.type === "enter" || event.type === "exit"),
    ]),
  );
  const edgeEvents = new Map(
    layout.edges.map((edge) => [
      edge.id,
      events.filter(
        (event): event is EdgeEvent =>
          "from" in event && event.from === edge.from && event.to === edge.to,
      ),
    ]),
  );

  function at(frame: number) {
    if (!Number.isInteger(frame) || frame < 0 || frame >= durationInFrames)
      throw new Error("Invalid object animation frame.");
    const nodes: AnimatedObjectState[] = layout.nodes.map((node) => {
      const list = nodeEvents.get(node.id)!;
      const emphasis = list.find(
        (event) =>
          (event.type === "highlight" || event.type === "pulse") &&
          active(event, frame),
      );
      const move = list.find(
        (event) => event.type === "move" && active(event, frame),
      );
      const offset = { x: 0, y: 0 };
      if (move?.type === "move") {
        // Less than the existing eight-unit routing clearance.
        const distance = 4 * layout.scale * envelope(move, frame);
        if (move.direction === "left") offset.x = -distance;
        if (move.direction === "right") offset.x = distance;
        if (move.direction === "up") offset.y = -distance;
        if (move.direction === "down") offset.y = distance;
      }
      const opacity = visibility(visibilityEvents.get(node.id)!, frame);
      const status = list
        .filter((event) => event.type === "state" && event.startFrame <= frame)
        .at(-1);
      const rejection = list.find(
        (event) => event.type === "reject" && active(event, frame),
      );
      return {
        id: node.id,
        rect: {
          ...node.rect,
          x: node.rect.x + offset.x,
          y: node.rect.y + offset.y,
        },
        opacity,
        offset,
        ...(status?.type === "state"
          ? {
              status: status.status,
              stateProgress: Math.min(1, progress(status, frame)),
            }
          : initialStatuses.has(node.id)
            ? { status: initialStatuses.get(node.id), stateProgress: 1 }
            : {}),
        ...(rejection ? { rejection: progress(rejection, frame) } : {}),
        emphasis: emphasis
          ? emphasis.type === "highlight"
            ? 1
            : envelope(emphasis, frame)
          : 0,
      };
    });
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const edges: AnimatedEdgeState[] = layout.edges.map((edge) => {
      const from = byId.get(edge.from)!;
      const to = byId.get(edge.to)!;
      const list = edgeEvents.get(edge.id)!;
      const points = trackEndpoints(
        edge.points,
        from.offset,
        to.offset,
        layout.scale,
      );
      const packet = list.find(
        (event) =>
          (event.type === "packet" || event.type === "probe") &&
          active(event, frame),
      );
      const draw = edgeProgress(list, frame);
      const packetProgress = packet
        ? packet.endFrame - packet.startFrame === 1
          ? 1
          : (frame - packet.startFrame) /
            (packet.endFrame - packet.startFrame - 1)
        : 0;
      const blocked =
        technicalState === undefined
          ? from.status === "blocked"
          : unavailableTechnicalNode(from.status) ||
            (packet?.type !== "probe" &&
              (unavailableTechnicalNode(to.status) ||
                (technicalSpatial?.lifecycle?.causalRecovery &&
                  (from.status === "trial" || to.status === "trial"))));
      return {
        id: edge.id,
        points,
        progress: draw,
        opacity: draw === 0 ? 0 : Math.min(from.opacity, to.opacity),
        ...(blocked ? { blocked: true } : {}),
        packet: packet
          ? {
              eventId: packet.id,
              ...(packet.type === "probe" ? { kind: "probe" as const } : {}),
              progress: packetProgress,
              position: sampleObjectRoute(points, packetProgress),
            }
          : null,
      };
    });
    return { frame, nodes, edges };
  }

  // The parsed binding and layout are private to the evaluator; callers
  // receive fresh frame objects and cannot mutate subsequent evaluation.
  return { at, durationInFrames };
}
