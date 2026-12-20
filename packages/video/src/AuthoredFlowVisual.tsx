import {
  flowTokenIntroductionPhase,
  flowTransfers,
  type FlowDetail,
  type IllustrativeFlowDetail,
  type ObjectDiagramProps,
  type Theme,
  type VideoFormat,
} from "@framepilot/schemas";
import { DiagramObjectGlyph } from "./DiagramObjectGlyph.tsx";
import { StandardArchitectureArtwork } from "./StandardArchitectureArtwork.tsx";
import {
  semanticPalette,
  stateSequenceStage,
} from "./AuthoredStateSequenceVisual.tsx";
import {
  edgeEndpoints,
  pointAlongPolyline,
  type GraphNode,
  type Point,
} from "./geometry.ts";
import { themeTokens } from "./layout.ts";

type Window = { startFrame: number; endFrame: number };

// Pure projection of authored illustrative transfers at a frame. No
// autonomous execution, queue ordering, retry or workload semantics.
export function flowFrame(
  detail: IllustrativeFlowDetail,
  windows: readonly Window[] | undefined,
  frame: number,
) {
  const locations = new Map(
    detail.tokens
      .filter((t) => flowTokenIntroductionPhase(t) === undefined)
      .map((t) => [t.id, t.nodeId]),
  );
  const movements: {
    id: string;
    from: string;
    to: string;
    progress: number;
  }[] = [];
  const active = stateSequenceStage(windows, frame);
  for (let i = 0; i <= active; i++) {
    const p = detail.phases[i]!;
    for (const token of detail.tokens)
      if (flowTokenIntroductionPhase(token) === i + 1)
        locations.set(token.id, token.nodeId);
    const window = windows![i]!;
    const span = window.endFrame - window.startFrame;
    for (const t of flowTransfers(p)) {
      for (const [j, id] of t.tokenIds.entries()) {
        const start =
          window.startFrame + Math.floor((j * span) / t.tokenIds.length);
        const slotEnd =
          window.startFrame + Math.floor(((j + 1) * span) / t.tokenIds.length);
        // Keep the exact authored slot, but show an arrival hold inside it.
        // No earlier introduction or movement into the next phase.
        const end =
          detail.kind === "flow-v2" && detail.direction === "guided-v1"
            ? Math.min(
                slotEnd,
                start + Math.max(2, Math.ceil((slotEnd - start) * 0.78)),
              )
            : slotEnd;
        if (frame >= end) locations.set(id, t.to);
        else if (frame >= start) {
          locations.delete(id);
          movements.push({
            id,
            from: t.from,
            to: t.to,
            progress: (frame - start) / Math.max(1, end - start - 1),
          });
        }
      }
    }
  }
  return { active, locations, moving: movements[0], movements };
}

export function AuthoredFlowVisual({
  diagram,
  detail,
  theme,
  format,
  frame,
  windows,
}: {
  diagram: ObjectDiagramProps;
  detail: FlowDetail;
  theme: Theme;
  format: VideoFormat;
  frame: number;
  windows?: readonly Window[];
}) {
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const palette = semanticPalette(background, foreground, accent);
  const portrait = format.height > format.width;
  const w = portrait ? 900 : 1600,
    h = portrait ? 1320 : 900;
  const state = flowFrame(detail, windows, frame);
  const phase = detail.phases[state.active];
  const count = detail.actors.length;
  const gap = portrait ? 60 : 56;
  const cardW = portrait ? 740 : (1496 - (count - 1) * gap) / count;
  const cardH = portrait
    ? Math.min(190, (840 - (count - 1) * gap) / count)
    : 350;
  const nodes: GraphNode[] = detail.actors.map((a, i) => ({
    id: a.nodeId,
    width: cardW,
    height: cardH,
    x: portrait ? w / 2 : 52 + cardW / 2 + i * (cardW + gap),
    y: portrait ? 210 + cardH / 2 + i * (cardH + gap) : 415,
  }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const label = (
    x: number,
    y: number,
    text: string,
    size: number,
    max: number,
    color = foreground,
  ) => (
    <text
      x={x}
      y={y}
      textAnchor="middle"
      fill={color}
      fontFamily={fontFamily}
      fontWeight="600"
      fontSize={Math.min(size, max / Math.max(1, text.length) / 0.62)}
    >
      {text}
    </text>
  );
  const tileSize = portrait ? 44 : Math.min(50, (cardW - 48) / 3 - 10);
  // Fixed identity slots are a visual layout only, not queue capacity.
  const slot = (node: GraphNode, i: number): Point => ({
    x: node.x + (portrait ? 112 : 0) + ((i % 3) - 1) * (tileSize + 10),
    y:
      node.y +
      (portrait ? -tileSize / 2 - 5 : 54) +
      Math.floor(i / 3) * (tileSize + 10),
  });
  const tile = (id: string, p: Point, moving = false) => {
    const token = detail.tokens.find((t) => t.id === id)!;
    return (
      <g
        key={id}
        transform={`translate(${p.x} ${p.y})`}
        data-flow-token={id}
        data-flow-moving={moving ? "true" : undefined}
      >
        <rect
          x={-tileSize / 2}
          y={-tileSize / 2}
          width={tileSize}
          height={tileSize}
          rx="8"
          fill={background}
          stroke={accent}
          strokeWidth={moving ? 4 : 2.5}
        />
        {label(0, 7, token.label, 22, tileSize - 8, accent)}
      </g>
    );
  };
  const endpoints = (from: string, to: string) => {
    const ends = edgeEndpoints(byId.get(from)!, byId.get(to)!);
    const reverse = diagram.edges.some((e) => e.from === to && e.to === from);
    const sign =
      nodes.findIndex((n) => n.id === from) <
      nodes.findIndex((n) => n.id === to)
        ? -1
        : 1;
    const offset = reverse ? sign * 10 : 0;
    for (const p of [ends.from, ends.to]) {
      if (portrait) p.x += offset;
      else p.y += offset;
    }
    return ends;
  };
  const movement = state.moving;
  const movingPoint = movement
    ? (() => {
        const i = detail.tokens.findIndex((t) => t.id === movement.id);
        const ends = endpoints(movement.from, movement.to);
        const points = [
          slot(byId.get(movement.from)!, i),
          ends.from,
          ends.to,
          slot(byId.get(movement.to)!, i),
        ];
        return pointAlongPolyline(points, movement.progress);
      })()
    : undefined;
  return (
    <div style={{ position: "absolute", inset: 0, background }}>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: "100%", height: "100%" }}
        role="img"
        aria-label={diagram.title}
        data-conceptual-composition="flow-v1"
        data-flow-stage={state.active}
      >
        {label(w / 2, 58, diagram.title, 58, w - 100)}
        {label(w / 2, 132, detail.intro, 38, w - 100)}
        {diagram.edges.map((e) => {
          const { from, to } = endpoints(e.from, e.to);
          const angle =
            (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
          const active = movement?.from === e.from && movement.to === e.to;
          const color = active ? accent : foreground;
          return (
            <g key={e.from + ":" + e.to} data-flow-route={e.from + ":" + e.to}>
              <line
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                stroke={color}
                strokeOpacity={active ? 1 : 0.45}
                strokeWidth={active ? 5 : 3}
              />
              <path
                d="M-12 -7 L0 0 L-12 7 Z"
                fill={color}
                transform={`translate(${to.x} ${to.y}) rotate(${angle})`}
              />
            </g>
          );
        })}
        {detail.actors.map((actor, i) => {
          const n = nodes[i]!,
            node = diagram.nodes[i]!;
          const color = palette[actor.tone];
          const asset = diagram.artworkPresentation?.nodes.find(
            (a) => a.nodeId === node.id,
          );
          const gx = portrait ? n.x - cardW / 2 + 74 : n.x;
          const gy = portrait ? n.y - 10 : n.y - 65;
          const glyphSize = portrait ? 62 : 68;
          return (
            <g key={actor.nodeId} data-flow-actor={actor.nodeId}>
              <rect
                x={n.x - cardW / 2}
                y={n.y - cardH / 2}
                width={cardW}
                height={cardH}
                rx="18"
                fill={background}
                stroke={color}
                strokeWidth="2.5"
              />
              {asset ? (
                <g
                  transform={`translate(${n.x - cardW / 2 + 28} ${n.y - cardH / 2 + 24})`}
                  data-architecture-artwork={asset.assetId}
                >
                  <StandardArchitectureArtwork
                    assetId={asset.assetId}
                    kind={node.kind}
                    size={30}
                  />
                </g>
              ) : null}
              <DiagramObjectGlyph
                kind={node.kind}
                x={gx - glyphSize / 2}
                y={gy - glyphSize / 2}
                size={glyphSize}
                color={color}
              />
              {label(
                portrait ? n.x - 136 : n.x,
                portrait ? n.y - 22 : n.y - cardH / 2 + 42,
                actor.role,
                27,
                portrait ? 180 : cardW - 30,
                color,
              )}
              {label(
                portrait ? n.x - 136 : n.x,
                portrait ? n.y + 24 : n.y + 8,
                node.label,
                31,
                portrait ? 180 : cardW - 30,
              )}
              {detail.tokens.map((t, j) =>
                state.locations.get(t.id) === actor.nodeId
                  ? tile(t.id, slot(n, j))
                  : null,
              )}
            </g>
          );
        })}
        {movement && movingPoint ? tile(movement.id, movingPoint, true) : null}
        {phase
          ? label(
              w / 2,
              portrait ? 1120 : 680,
              phase.summary,
              42,
              w - 100,
              accent,
            )
          : null}
        {phase
          ? label(w / 2, portrait ? 1190 : 760, phase.note, 31, w - 100)
          : null}
        {label(
          w / 2,
          portrait ? 1260 : 835,
          windows
            ? "Illustrative tokens · not measured work or capacity"
            : "Draft preview · measured motion pending",
          25,
          w - 100,
        )}
      </svg>
    </div>
  );
}
