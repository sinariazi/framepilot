import {
  routedFlowLayoutInput,
  flowTransfers,
  type ActorArtwork,
  type RoutedFlowDetail,
  type ObjectDiagramProps,
  type Theme,
  type VideoFormat,
} from "@framepilot/schemas";
import { useMemo } from "react";
import { ActorArtworkGraphic } from "./ActorArtworkGraphic.tsx";
import { DiagramObjectGlyph } from "./DiagramObjectGlyph.tsx";
import { StandardArchitectureArtwork } from "./StandardArchitectureArtwork.tsx";
import { semanticPalette } from "./AuthoredStateSequenceVisual.tsx";
import { flowFrame } from "./AuthoredFlowVisual.tsx";
import { pointAlongPolyline, type Point } from "./geometry.ts";
import {
  layoutObjectDiagram,
  type DiagramRect,
  type ObjectDiagramLayout,
} from "./object-diagram-layout.ts";
import { objectRouteArrow } from "./ObjectDiagramVisual.tsx";
import {
  guidedCameraBounds,
  reachedFlowActors,
  guidedActorScale,
} from "./guided-presentation.ts";
import { themeTokens } from "./layout.ts";
import {
  foregroundFlowActor,
  foregroundInventorySize,
  foregroundInventorySlot,
} from "./foreground-composition.ts";

import {
  authoredViewBox,
  type ContentViewport,
} from "./authored-presentation.ts";

type Window = { startFrame: number; endFrame: number };

// Remove the layout engine's unused outer viewport, not any graph geometry.
// Bounds include groups, every routed point and generous stroke/arrow margin.
export function routedFlowViewBox(layout: ObjectDiagramLayout): DiagramRect {
  const rects = [...layout.nodes, ...layout.groups].map((item) => item.rect);
  const points = [
    ...rects.flatMap((r) => [
      { x: r.x, y: r.y },
      { x: r.x + r.width, y: r.y + r.height },
    ]),
    ...layout.edges.flatMap((e) => e.points),
  ];
  if (!points.length) throw Error("Empty routed flow layout.");
  const pad = Math.max(12, 16 * layout.scale);
  const x = Math.min(...points.map((p) => p.x)) - pad;
  const y = Math.min(...points.map((p) => p.y)) - pad;
  return {
    x,
    y,
    width: Math.max(...points.map((p) => p.x)) + pad - x,
    height: Math.max(...points.map((p) => p.y)) + pad - y,
  };
}

// New composed artwork transfers use only the already routed corridor.
// At departure/arrival the token changes from its inventory slot to/from
// the port; never sweep across the actor's illustration or text.
export function composedRoutePoint(
  points: readonly Point[],
  progress: number,
  tileSize: number,
): Point {
  const length = points
    .slice(1)
    .reduce(
      (total, point, index) =>
        total +
        Math.hypot(point.x - points[index]!.x, point.y - points[index]!.y),
      0,
    );
  if (!length) return pointAlongPolyline(points, progress);
  // Reserve over half the route for motion even when the marker is wider
  // than the corridor; tile clearance then limits the marker itself.
  const inset = Math.min((tileSize / 2 + 2) / length, 0.24);
  return pointAlongPolyline(points, inset + progress * (1 - 2 * inset));
}

export function composedRouteTileSize(
  layout: ObjectDiagramLayout,
  point: Point,
  desired: number,
) {
  const obstacles = [
    ...layout.nodes.map((node) => node.rect),
    ...layout.groups.map((group) => group.header),
  ];
  const clearance = Math.min(
    ...obstacles.map((rect) =>
      Math.max(
        rect.x - point.x,
        point.x - rect.x - rect.width,
        rect.y - point.y,
        point.y - rect.y - rect.height,
      ),
    ),
  );
  return Math.max(0, Math.min(desired, 2 * clearance - 3));
}

// The two inventory rows occupy the bottom 31% of each actor card.
// Maintain the existing slot envelope and route clearance while permitting
// larger labels when the shared layout actually has room.
export function routedFlowInventoryTileSize(
  layout: ObjectDiagramLayout,
  guided: boolean,
) {
  return Math.min(
    ...layout.nodes.map((n) =>
      Math.min(n.rect.width / 4.5, n.rect.height / 5.5),
    ),
    guided ? 54 : 38,
  );
}

// Presentation of the same finite flow projection on the existing
// obstacle-aware diagram layout. Groups are explanatory, not runtime domains.
export function AuthoredRoutedFlowVisual({
  diagram,
  detail,
  theme,
  format,
  frame,
  windows,
  actorArtwork,
  contentViewport,
}: {
  diagram: ObjectDiagramProps;
  detail: RoutedFlowDetail;
  theme: Theme;
  format: VideoFormat;
  frame: number;
  windows?: readonly Window[];
  actorArtwork?: ActorArtwork;
  contentViewport?: ContentViewport;
}) {
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const palette = semanticPalette(background, foreground, accent);
  const portrait = format.height > format.width;
  const { w, h } = authoredViewBox(format, contentViewport);
  const guided = detail.direction === "guided-v1";
  const layout = useMemo(
    () =>
      layoutObjectDiagram(
        routedFlowLayoutInput(detail, diagram),
        format,
        guided ? "authored-directed" : "animated",
      ),
    [detail, diagram, format, guided],
  );
  const bounds = routedFlowViewBox(layout);
  const compact = !!contentViewport && !portrait;
  const state = flowFrame(detail, windows, frame);
  const phase = detail.phases[state.active];
  const reached = guided ? reachedFlowActors(detail, state.active) : undefined;
  const previouslyReached = guided
    ? reachedFlowActors(detail, state.active - 1)
    : undefined;
  const window = windows?.[state.active];
  const shotProgress = window
    ? (frame - window.startFrame) /
      Math.max(1, window.endFrame - window.startFrame - 1)
    : 0;
  const focusIds = new Set(
    phase ? flowTransfers(phase).flatMap((m) => [m.from, m.to]) : [],
  );
  const actionOnly = detail.motion === "action-only-v1";
  const camera =
    guided && !actionOnly
      ? guidedCameraBounds(
          bounds,
          layout.nodes.filter((n) => focusIds.has(n.id)).map((n) => n.rect),
          shotProgress,
        )
      : guided
        ? guidedCameraBounds(bounds, [], 0)
        : bounds;
  const composed = actorArtwork !== undefined;
  const separated = actorArtwork?.version === 2;
  const foregroundFraming =
    guided && separated && detail.framing === "foreground-v1";
  const byId = new Map(layout.nodes.map((n) => [n.id, n.rect]));
  const tileSize = foregroundFraming
    ? Math.min(
        ...layout.nodes.map((n) =>
          foregroundInventorySize(
            foregroundFlowActor(n.rect, portrait).inventory,
          ),
        ),
        54,
      )
    : routedFlowInventoryTileSize(
        layout,
        guided && actorArtwork?.version === 2,
      );
  // Keep the result legible during subsequent narrated holds. A reached
  // inventory is not a success claim; only authored token destinations count.
  const finalTransfer = detail.phases.reduce(
    (last, p, i) => (flowTransfers(p).length > 0 ? i : last),
    -1,
  );
  const settled =
    guided &&
    finalTransfer >= 0 &&
    state.active >= finalTransfer &&
    state.movements.length === 0 &&
    state.locations.size === detail.tokens.length &&
    flowTransfers(detail.phases[finalTransfer]!).every((transfer) =>
      transfer.tokenIds.every((id) => state.locations.get(id) === transfer.to),
    );
  const occupied = new Set(state.locations.values());
  const slot = (rect: DiagramRect, i: number): Point =>
    foregroundFraming
      ? foregroundInventorySlot(
          foregroundFlowActor(rect, portrait).inventory,
          i,
        )
      : {
          x: rect.x + rect.width / 2 + ((i % 3) - 1) * tileSize * 1.25,
          y: rect.y + rect.height * 0.69 + Math.floor(i / 3) * tileSize * 1.2,
        };
  const label = (
    x: number,
    y: number,
    value: string,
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
      fontSize={Math.min(size, max / Math.max(1, value.length) / 0.62)}
    >
      {value}
    </text>
  );
  // Full-size inventory, dynamically bound the moving marker by its actual
  // clearance from every actor and group header along the routed corridor.
  const movingTileSize = tileSize;
  const tile = (id: string, p: Point, moving = false) => {
    const size =
      moving && separated
        ? composedRouteTileSize(layout, p, movingTileSize)
        : tileSize;
    const token = detail.tokens.find((t) => t.id === id)!;
    if (size <= 0) return null;
    return (
      <g
        key={id}
        transform={`translate(${p.x} ${p.y})`}
        data-flow-token={id}
        data-flow-moving={moving ? "true" : undefined}
      >
        <rect
          x={-size / 2}
          y={-size / 2}
          width={size}
          height={size}
          rx={size * 0.12}
          fill={background}
          stroke={accent}
          strokeWidth={
            moving && separated ? Math.min(2.5, size / 3) : moving ? 2.5 : 1.5
          }
        />
        {label(0, size * 0.19, token.label, size * 0.6, size * 0.88, accent)}
      </g>
    );
  };
  return (
    <div style={{ position: "absolute", inset: 0, background }}>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: "100%", height: "100%" }}
        role="img"
        aria-label={diagram.title}
        data-conceptual-composition="flow-v2"
        data-flow-stage={state.active}
        data-flow-framing={foregroundFraming ? "foreground-v1" : undefined}
      >
        {label(
          w / 2,
          compact ? 52 : composed ? 68 : 58,
          diagram.title,
          58,
          w - 100,
        )}
        {(!guided || (phase?.summary ?? detail.intro) !== diagram.title) &&
          label(
            w / 2,
            compact ? 98 : 132,
            composed ? (phase?.summary ?? detail.intro) : detail.intro,
            composed ? 34 : 38,
            w - 100,
            composed ? accent : foreground,
          )}
        <svg
          x="40"
          y={compact ? 120 : composed ? 150 : 165}
          width={w - 80}
          height={
            contentViewport
              ? h - (compact ? 225 : 290)
              : composed
                ? portrait
                  ? 1010
                  : 620
                : portrait
                  ? 905
                  : 480
          }
          viewBox={`${camera.x} ${camera.y} ${camera.width} ${camera.height}`}
          data-flow-viewport="fitted"
          data-flow-direction={guided ? "guided-v1" : undefined}
        >
          {layout.groups
            .filter(
              (g) =>
                !reached ||
                detail.groups
                  .find((group) => group.id === g.id)
                  ?.nodeIds.some((id) => reached.has(id)),
            )
            .map((g) => (
              <g key={g.id} data-flow-group={g.id}>
                <rect
                  {...g.rect}
                  rx={8 * layout.scale}
                  stroke={palette.group}
                  strokeWidth="2"
                  strokeDasharray="5 3"
                  fill={palette.group}
                  fillOpacity=".06"
                />
                {label(
                  g.header.x + g.header.width / 2,
                  g.header.y + g.header.height * 0.72,
                  g.label,
                  Math.min(20 * layout.scale, g.header.height * 0.74),
                  g.header.width - 4,
                  palette.group,
                )}
              </g>
            ))}
          {layout.edges
            .filter(
              (e) => !reached || (reached.has(e.from) && reached.has(e.to)),
            )
            .map((e) => {
              const active = state.movements.some(
                (m) => m.from === e.from && m.to === e.to,
              );
              const color = active ? accent : foreground;
              const arrow = objectRouteArrow(e.points, 10 * layout.scale);
              return (
                <g
                  key={e.id}
                  data-flow-route={e.id}
                  data-flow-route-active={active ? "true" : undefined}
                >
                  <polyline
                    points={e.points.map((p) => p.x + "," + p.y).join(" ")}
                    fill="none"
                    stroke={color}
                    strokeOpacity={active ? 1 : composed ? 0.38 : 0.45}
                    strokeWidth={active ? (composed ? 4 : 3) : 1.5}
                    strokeLinejoin="round"
                  />
                  {arrow ? <polygon points={arrow} fill={color} /> : null}
                </g>
              );
            })}
          {layout.nodes
            .filter((node) => !reached || reached.has(node.id))
            .map((node) => {
              const actor = detail.actors.find((a) => a.nodeId === node.id)!;
              const r = node.rect,
                cx = r.x + r.width / 2;
              const color = palette[actor.tone];
              const asset = diagram.artworkPresentation?.nodes.find(
                (a) => a.nodeId === node.id,
              );
              const glyphSize = Math.min(r.height * 0.24, r.width * 0.21);
              const selection = actorArtwork?.nodes.find(
                (a) => a.nodeId === node.id,
              );
              const active = state.movements.some(
                (m) => m.from === node.id || m.to === node.id,
              );
              const restingFocus = settled && occupied.has(node.id);
              if (composed) {
                if (!selection) throw Error("Missing composed actor artwork.");
                // The graph is stable between phases. Artwork conveys identity;
                // the highlighted routes and conserved labelled tokens carry motion.
                const fg = foregroundFraming
                  ? foregroundFlowActor(r, portrait)
                  : undefined;
                const size = fg
                  ? fg.artSize
                  : separated
                    ? Math.min(
                        r.height * (guided ? 0.42 : 0.48),
                        r.width * (guided ? 0.32 : 0.35),
                      )
                    : Math.min(r.height * 0.37, r.width * 0.23);
                const iconX =
                    fg?.artX ?? r.x + r.width * (separated ? 0.23 : 0.21),
                  iconY = fg?.artY ?? r.y + r.height * (guided ? 0.27 : 0.3);
                const tx =
                  fg?.labelX ?? r.x + r.width * (separated ? 0.69 : 0.64);
                return (
                  <g
                    key={node.id}
                    data-flow-actor={node.id}
                    data-flow-actor-active={active ? "true" : undefined}
                    data-flow-settled-inventory={
                      restingFocus ? "true" : undefined
                    }
                    opacity={
                      !foregroundFraming &&
                      guided &&
                      previouslyReached &&
                      !previouslyReached.has(node.id)
                        ? Math.min(1, 0.35 + shotProgress * 4)
                        : undefined
                    }
                  >
                    {!foregroundFraming && (
                      <rect
                        {...r}
                        rx={Math.min(14, r.width * 0.065)}
                        fill={active || restingFocus ? accent : foreground}
                        fillOpacity={active ? 0.1 : restingFocus ? 0.08 : 0.035}
                        stroke={active || restingFocus ? accent : color}
                        strokeOpacity={active || restingFocus ? 1 : 0.55}
                        strokeWidth={active ? 3 : restingFocus ? 2.5 : 1.5}
                      />
                    )}
                    <g
                      transform={`translate(${iconX} ${iconY})${guided && active && !actionOnly ? " scale(" + guidedActorScale(shotProgress) + ")" : ""}`}
                    >
                      <ActorArtworkGraphic
                        selection={selection}
                        size={size}
                        theme={theme}
                      />
                    </g>
                    {label(
                      tx,
                      fg?.titleY ?? r.y + r.height * 0.24,
                      node.label,
                      fg?.titleSize ?? r.height * 0.15,
                      fg?.labelWidth ?? r.width * (separated ? 0.55 : 0.62),
                      fg && (active || restingFocus) ? accent : foreground,
                    )}
                    {label(
                      tx,
                      fg?.roleY ?? r.y + r.height * 0.41,
                      actor.role,
                      fg?.roleSize ?? r.height * 0.105,
                      fg?.labelWidth ?? r.width * (separated ? 0.55 : 0.62),
                      color,
                    )}
                    {!foregroundFraming && (
                      <line
                        x1={r.x + r.width * 0.09}
                        y1={r.y + r.height * 0.51}
                        x2={r.x + r.width * 0.91}
                        y2={r.y + r.height * 0.51}
                        stroke={foreground}
                        strokeOpacity=".20"
                      />
                    )}
                    {detail.tokens.map((t, i) =>
                      state.locations.get(t.id) === node.id
                        ? tile(t.id, slot(r, i))
                        : null,
                    )}
                  </g>
                );
              }
              return (
                <g key={node.id} data-flow-actor={node.id}>
                  <rect
                    {...r}
                    rx={Math.min(12, r.width * 0.05)}
                    fill={background}
                    stroke={color}
                    strokeWidth="2"
                  />
                  {asset ? (
                    <g
                      transform={`translate(${r.x + r.width * 0.11} ${r.y + r.height * 0.12})`}
                      data-architecture-artwork={asset.assetId}
                    >
                      <StandardArchitectureArtwork
                        assetId={asset.assetId}
                        kind={node.kind}
                        size={Math.min(r.width * 0.14, r.height * 0.19)}
                      />
                    </g>
                  ) : null}
                  {label(
                    cx,
                    r.y + r.height * 0.14,
                    actor.role,
                    r.height * 0.12,
                    r.width * 0.72,
                    color,
                  )}
                  <DiagramObjectGlyph
                    kind={node.kind}
                    x={cx - glyphSize / 2}
                    y={r.y + r.height * 0.19}
                    size={glyphSize}
                    color={color}
                  />
                  {label(
                    cx,
                    r.y + r.height * 0.53,
                    node.label,
                    r.height * 0.13,
                    r.width * 0.9,
                  )}
                  {detail.tokens.map((t, i) =>
                    state.locations.get(t.id) === node.id
                      ? tile(t.id, slot(r, i))
                      : null,
                  )}
                </g>
              );
            })}
          {state.movements.map((m) => {
            const i = detail.tokens.findIndex((t) => t.id === m.id);
            const edge = layout.edges.find(
              (e) => e.from === m.from && e.to === m.to,
            )!;
            return tile(
              m.id,
              separated
                ? composedRoutePoint(edge.points, m.progress, movingTileSize)
                : pointAlongPolyline(
                    [
                      slot(byId.get(m.from)!, i),
                      ...edge.points,
                      slot(byId.get(m.to)!, i),
                    ],
                    m.progress,
                  ),
              true,
            );
          })}
        </svg>
        {!foregroundFraming && contentViewport && state.movements.length > 0 ? (
          <g data-flow-active-transfer="true">
            {label(
              w / 2,
              h - (compact ? 75 : 105),
              state.movements
                .map((m) => detail.tokens.find((t) => t.id === m.id)!.label)
                .join(" · "),
              42,
              w - 100,
              accent,
            )}
          </g>
        ) : null}
        {!composed && phase
          ? label(
              w / 2,
              portrait ? 1120 : 690,
              phase.summary,
              42,
              w - 100,
              accent,
            )
          : null}
        {phase && (!guided || phase.note !== phase.summary)
          ? label(
              w / 2,
              contentViewport
                ? h - (compact ? 40 : 65)
                : composed
                  ? portrait
                    ? 1200
                    : 805
                  : portrait
                    ? 1190
                    : 760,
              phase.note,
              composed ? 28 : 31,
              w - 100,
            )
          : null}
        {label(
          w / 2,
          contentViewport ? h - (compact ? 12 : 24) : portrait ? 1260 : 835,
          windows
            ? composed
              ? "Illustrative flow"
              : "Illustrative tokens and groups · not measured work or capacity"
            : "Draft preview · measured motion pending",
          composed ? 22 : 25,
          w - 100,
        )}
      </svg>
    </div>
  );
}
