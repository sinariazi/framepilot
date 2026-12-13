import { useMemo } from "react";
import { Img, staticFile } from "remotion";
import {
  ObjectDiagramPropsSchema,
  type ObjectDiagramProps,
  type ObjectAnimationPlan,
  type TechnicalNodeState,
  type Theme,
  type VideoFormat,
} from "@framepilot/schemas";
import { clamp01, frameProgress } from "./animation.ts";
import { stagedProgress } from "./geometry.ts";
import { fitText, themeTokens } from "./layout.ts";
import {
  layoutObjectDiagram,
  type DiagramPoint,
  type DiagramRect,
  type TechnicalSpatialSlots,
} from "./object-diagram-layout.ts";
import { DiagramObjectGlyph } from "./DiagramObjectGlyph.tsx";
import { CinematicProp } from "./CinematicProp.tsx";
import { IllustratedAssetV1 } from "./IllustratedAssetV1.tsx";
import tabler from "../python/framepilot_video/assets/tabler-architecture-v1.json" with { type: "json" };
import { SceneCanvas } from "./SceneCanvas.tsx";
import { compileObjectAnimation } from "./object-animation-engine.ts";

export type ObjectDiagramVisualProps = {
  diagram: ObjectDiagramProps;
  theme: Theme;
  format: VideoFormat;
  durationInFrames: number;
  frame: number;
  animationPlan?: ObjectAnimationPlan;
  technicalState?: readonly TechnicalNodeState[];
  technicalSpatial?: TechnicalSpatialSlots;
};

// Reveal based only on the local composition frame.
// Preserve this path for diagrams without an explicit animation plan.
export function objectDiagramProgress(
  frame: number,
  duration: number,
  fps: number,
  animation: ObjectDiagramProps["animation"],
  nodeCount: number,
  edgeCount: number,
) {
  if (
    !Number.isInteger(duration) ||
    duration < 1 ||
    !Number.isInteger(frame) ||
    frame < 0 ||
    frame >= duration
  ) {
    throw new Error("Invalid semantic diagram frame.");
  }

  if (duration === 1) {
    return {
      groups: 1,
      nodes: Array<number>(nodeCount).fill(1),
      edges: Array<number>(edgeCount).fill(1),
    };
  }

  const nodeEnd = Math.min(duration - 1, Math.max(1, Math.round(fps * 0.7)));

  const groupEnd = Math.min(nodeEnd, Math.max(1, Math.round(fps * 0.3)));

  const edgeDuration = duration - nodeEnd;

  return {
    groups: frameProgress(frame, 0, groupEnd),
    nodes: Array.from({ length: nodeCount }, (_, index) =>
      stagedProgress(frame, nodeEnd + 1, index, nodeCount, fps),
    ),
    edges: Array.from({ length: edgeCount }, (_, index) => {
      if (frame < nodeEnd) return 0;

      return animation === "flow"
        ? stagedProgress(frame - nodeEnd, edgeDuration, index, edgeCount, fps)
        : frameProgress(
            frame,
            nodeEnd,
            Math.min(duration - 1, nodeEnd + Math.round(fps * 0.7)),
          );
    }),
  };
}

function segmentLength(a: DiagramPoint, b: DiagramPoint) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

// Reveal a polyline by physical path length, rather than by point
// count. Unequal-length segments therefore move at a consistent rate.
export function visibleObjectRoute(
  points: readonly DiagramPoint[],
  progress: number,
): DiagramPoint[] {
  if (points.length < 2) return [...points];

  const normalized = clamp01(progress);

  if (normalized === 0) return [points[0]!];
  if (normalized === 1) return [...points];

  const lengths = points
    .slice(1)
    .map((point, index) => segmentLength(points[index]!, point));

  let remaining = lengths.reduce((sum, length) => sum + length, 0) * normalized;

  const result = [points[0]!];

  for (let index = 0; index < lengths.length; index++) {
    const length = lengths[index]!;
    const start = points[index]!;
    const end = points[index + 1]!;

    if (length === 0) continue;

    if (remaining >= length) {
      result.push(end);
      remaining -= length;
    } else {
      if (remaining > 0) {
        const ratio = remaining / length;

        result.push({
          x: start.x + (end.x - start.x) * ratio,
          y: start.y + (end.y - start.y) * ratio,
        });
      }
      break;
    }
  }

  return result;
}

export function objectRouteArrow(
  points: readonly DiagramPoint[],
  size: number,
): string | null {
  const end = points.at(-1);
  const start = points.at(-2);

  if (!start || !end) return null;

  const length = segmentLength(start, end);

  if (length <= 0 || size <= 0) return null;

  const ux = (end.x - start.x) / length;
  const uy = (end.y - start.y) / length;
  const arrowLength = Math.min(length, size);
  const halfWidth = arrowLength * 0.52;

  const baseX = end.x - ux * arrowLength;
  const baseY = end.y - uy * arrowLength;

  return [
    `${end.x},${end.y}`,
    `${baseX - uy * halfWidth},${baseY + ux * halfWidth}`,
    `${baseX + uy * halfWidth},${baseY - ux * halfWidth}`,
  ].join(" ");
}

function DiagramLabel({
  rect,
  label,
  maximum,
  color,
  fontFamily,
  weight,
  align = "center",
}: {
  rect: DiagramRect;
  label: string;
  maximum: number;
  color: string;
  fontFamily: string;
  weight: number;
  align?: "left" | "center";
}) {
  const fontSize = fitText(label, rect.width, rect.height, maximum, 1.12);

  return (
    <foreignObject {...rect}>
      <div
        data-diagram-label="true"
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: align === "left" ? "flex-start" : "center",
          boxSizing: "border-box",
          overflow: "hidden",
          fontFamily,
          fontSize,
          fontWeight: weight,
          lineHeight: 1.12,
          textAlign: align,
          color,
        }}
      >
        <span
          style={{
            display: "block",
            width: "100%",
            overflowWrap: "anywhere",
            whiteSpace: "normal",
          }}
        >
          {label}
        </span>
      </div>
    </foreignObject>
  );
}

export function ObjectDiagramVisual({
  diagram,
  theme,
  format,
  durationInFrames,
  frame,
  animationPlan,
  technicalState,
  technicalSpatial,
}: ObjectDiagramVisualProps) {
  const { props, layout } = useMemo(() => {
    const props = ObjectDiagramPropsSchema.parse(diagram);

    return {
      props,
      layout: layoutObjectDiagram(
        props,
        format,
        animationPlan ? "animated" : "original",
        technicalSpatial,
      ),
    };
  }, [diagram, format, animationPlan, technicalSpatial]);

  const engine = useMemo(
    () =>
      animationPlan
        ? compileObjectAnimation(
            { diagram: props, plan: animationPlan },
            format,
            durationInFrames,
            technicalState,
            technicalSpatial,
          )
        : undefined,
    [
      props,
      animationPlan,
      format,
      durationInFrames,
      technicalState,
      technicalSpatial,
    ],
  );
  const animated = engine?.at(frame);
  const activeEdges = new Set(
    animated?.edges
      .filter(
        (edge) =>
          edge.opacity > 0 &&
          (!!edge.packet || (edge.progress > 0 && edge.progress < 1)),
      )
      .map((edge) => edge.id),
  );
  const tokens = themeTokens(theme);

  const progress = objectDiagramProgress(
    frame,
    durationInFrames,
    format.fps,
    props.animation,
    layout.nodes.length,
    layout.edges.length,
  );

  const scale = layout.scale;
  const strokeWidth = Math.max(0.7, 2.2 * scale);

  return (
    <SceneCanvas
      theme={theme}
      format={format}
      title={props.title}
      fixedTitle={technicalSpatial !== undefined}
    >
      <svg
        data-object-diagram="1"
        data-animation-plan={animationPlan?.animationVersion}
        data-layout-direction={layout.direction}
        data-dense={String(layout.dense)}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={props.title}
        style={{
          width: "100%",
          height: "100%",
          display: "block",
        }}
      >
        {/* Layer 1: parent and nested system boundaries. */}
        {layout.groups.map((group) => (
          <g
            key={group.id}
            data-diagram-group={group.id}
            data-group-depth={group.depth}
            opacity={animated ? 1 : progress.groups}
          >
            <rect
              {...group.rect}
              rx={10 * scale}
              fill={tokens.accent}
              fillOpacity={group.depth === 1 ? 0.045 : 0.035}
              stroke={tokens.accent}
              strokeOpacity={0.75}
              strokeWidth={strokeWidth}
              strokeDasharray={`${7 * scale} ${4 * scale}`}
            />
            <DiagramLabel
              rect={group.header}
              label={group.label}
              maximum={18 * scale}
              color={tokens.foreground}
              fontFamily={tokens.fontFamily}
              weight={700}
              align="left"
            />
          </g>
        ))}

        {/* Layer 2: directed paths behind the node cards. */}
        {layout.edges.map((edge, index) => {
          const state = animated?.edges[index];
          const muted = activeEdges.size > 0 && !activeEdges.has(edge.id);
          const value = state?.progress ?? progress.edges[index]!;
          const visible = visibleObjectRoute(
            state?.points ?? edge.points,
            value,
          );

          const arrow = state?.blocked
            ? null
            : objectRouteArrow(visible, 11 * scale);

          return (
            <g
              key={edge.id}
              data-diagram-edge={edge.id}
              data-from={edge.from}
              data-to={edge.to}
              data-progress={value}
              data-route-muted={muted ? "true" : undefined}
              data-route-blocked={state?.blocked ? "true" : undefined}
              opacity={state?.opacity ?? (value === 0 ? 0 : 1)}
            >
              <polyline
                points={visible.map((p) => `${p.x},${p.y}`).join(" ")}
                fill="none"
                stroke={
                  technicalState !== undefined && state?.blocked
                    ? "#dc5656"
                    : tokens.accent
                }
                strokeOpacity={state?.blocked ? 0.28 : muted ? 0.35 : undefined}
                strokeDasharray={
                  state?.blocked ? `${6 * scale} ${5 * scale}` : undefined
                }
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {arrow ? (
                <polygon
                  points={arrow}
                  fill={tokens.accent}
                  fillOpacity={muted ? 0.35 : undefined}
                  data-route-arrow="true"
                />
              ) : null}
            </g>
          );
        })}

        {/* Explicit active paths sit above inactive paths, below the cards. */}
        {animated?.edges.map((edge) => {
          if (!activeEdges.has(edge.id) || edge.blocked) return null;
          const visible = visibleObjectRoute(edge.points, edge.progress);
          const points = visible.map((p) => `${p.x},${p.y}`).join(" ");
          const arrow = objectRouteArrow(visible, 11 * scale);
          return (
            <g key={edge.id} data-active-route={edge.id} opacity={edge.opacity}>
              <polyline
                points={points}
                fill="none"
                stroke={tokens.background}
                strokeWidth={strokeWidth + 5 * scale}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polyline
                points={points}
                fill="none"
                stroke={tokens.foreground}
                strokeWidth={strokeWidth * 2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {arrow ? (
                <polygon points={arrow} fill={tokens.foreground} />
              ) : null}
            </g>
          );
        })}

        {/* Layer 3: semantic objects with stable identities. */}
        {layout.nodes.map((node, index) => {
          const state = animated?.nodes[index];
          const r = state?.rect ?? node.rect;
          const emphasis = state?.emphasis ?? 0;
          const status = state?.status;
          const statusColor =
            status === "blocked" || status === "failed"
              ? "#dc5656"
              : status === "trial"
                ? "#e5a84c"
                : "#329c80";
          const artwork = props.artworkPresentation?.nodes.find(
            (item) => item.nodeId === node.id,
          );
          const standard = props.artworkPresentation?.version === 2 && artwork;
          const stateProgress = state?.stateProgress ?? 1;
          const stateReveal = Math.min(1, stateProgress);
          const showState = standard && status && status !== "neutral";
          const rejection = standard ? state?.rejection : undefined;
          const focus =
            standard && status && status !== "neutral"
              ? 0.45 + 0.55 * stateReveal
              : 0;
          const size = artwork
            ? Math.min(
                r.width * (standard ? 0.75 : 0.72),
                r.height * (standard ? 0.48 : 0.6),
              )
            : Math.min(r.width * 0.4, r.height * 0.46);
          const asset =
            artwork &&
            tabler.assets.find((item) => item.id === artwork.assetId);
          if (artwork?.assetId.startsWith("tabler:") && !asset)
            throw new Error("Pinned Tabler artwork missing.");

          return (
            <g
              key={node.id}
              data-diagram-node={node.id}
              data-node-kind={node.kind}
              data-architecture-artwork={artwork?.assetId}
              data-object-status={status}
              data-request-rejected={
                state?.rejection !== undefined ? "true" : undefined
              }
              data-artwork-source-blob={asset?.gitBlobSha}
              data-artwork-version={props.artworkPresentation?.version}
              data-group-id={node.groupId}
              opacity={state?.opacity ?? progress.nodes[index]}
              data-object-emphasis={state?.emphasis}
              data-offset-x={state?.offset.x}
              data-offset-y={state?.offset.y}
            >
              <rect
                {...r}
                rx={9 * scale}
                fill={tokens.background}
                stroke={
                  standard
                    ? showState
                      ? statusColor
                      : tokens.accent
                    : artwork
                      ? "none"
                      : tokens.accent
                }
                strokeOpacity={
                  standard ? (showState ? focus : 0.65) : undefined
                }
                strokeWidth={
                  standard ? (showState ? 3 : 1.3) * scale : strokeWidth
                }
              />
              {standard ? (
                <rect
                  {...r}
                  rx={9 * scale}
                  fill={tokens.foreground}
                  fillOpacity={0.05}
                />
              ) : null}
              {showState ? (
                <g data-state-reveal={stateReveal}>
                  {/* Reveal the state through a boundary sweep, not a fictional failure counter. */}
                  <rect
                    {...r}
                    rx={9 * scale}
                    fill={statusColor}
                    fillOpacity={0.09 * stateReveal}
                    stroke={statusColor}
                    strokeWidth={4 * scale}
                    pathLength={1}
                    strokeDasharray={`${stateReveal} 1`}
                  />
                </g>
              ) : null}
              {emphasis > 0 ? (
                <rect
                  {...r}
                  data-object-highlight={node.id}
                  rx={9 * scale}
                  fill={tokens.accent}
                  fillOpacity={0.14 * emphasis}
                  stroke={tokens.foreground}
                  strokeOpacity={emphasis}
                  strokeWidth={strokeWidth * (1 + emphasis)}
                />
              ) : null}
              {artwork ? (
                <g
                  transform={`translate(${r.x + r.width / 2} ${r.y + size / 2 + (standard ? r.height * 0.045 : 0)})`}
                >
                  {standard ? (
                    <g>
                      {standard.assetId.startsWith("generic:") ? (
                        <rect
                          x={-size / 2}
                          y={-size / 2}
                          width={size}
                          height={size}
                          rx={size * 0.12}
                          fill={
                            node.kind === "api"
                              ? "#50428b"
                              : node.kind === "database"
                                ? "#305c72"
                                : "#274c65"
                          }
                        />
                      ) : null}
                      <foreignObject
                        x={-size / 2}
                        y={-size / 2}
                        width={size}
                        height={size}
                      >
                        <Img
                          src={staticFile(
                            "icons/" +
                              standard.assetId.replace(":", "-") +
                              ".svg",
                          )}
                          alt=""
                          style={{
                            width: "100%",
                            height: "100%",
                            boxSizing: "border-box",
                            padding: standard.assetId.startsWith("generic:")
                              ? "17%"
                              : 0,
                            objectFit: "contain",
                          }}
                        />
                      </foreignObject>
                    </g>
                  ) : asset ? (
                    <image
                      x={-size / 2}
                      y={-size / 2}
                      width={size}
                      height={size}
                      href={
                        "data:image/svg+xml," +
                        encodeURIComponent(
                          asset.svg.replaceAll(
                            "currentColor",
                            tokens.foreground,
                          ),
                        )
                      }
                    />
                  ) : artwork.assetId === "framepilot:gateway-v1" ? (
                    <g transform={`scale(${size / 264})`}>
                      <CinematicProp
                        kind="gateway"
                        background={tokens.background}
                        foreground={tokens.foreground}
                        accent={tokens.accent}
                      />
                    </g>
                  ) : (
                    <g transform={`scale(${size / 224})`}>
                      <IllustratedAssetV1
                        kind="browser"
                        background={tokens.background}
                        foreground={tokens.foreground}
                        accent={tokens.accent}
                      />
                    </g>
                  )}
                </g>
              ) : (
                <DiagramObjectGlyph
                  kind={node.kind}
                  x={r.x + (r.width - size) / 2}
                  y={r.y + r.height * 0.065}
                  size={size}
                  color={tokens.accent}
                />
              )}
              <DiagramLabel
                rect={{
                  x: r.x + r.width * 0.07,
                  y: r.y + r.height * (standard ? 0.53 : artwork ? 0.61 : 0.56),
                  width: r.width * 0.86,
                  height:
                    r.height *
                    (standard ? 0.17 : status ? 0.19 : artwork ? 0.28 : 0.37),
                }}
                label={node.label}
                maximum={(standard ? 23 : 21) * scale}
                color={tokens.foreground}
                fontFamily={tokens.fontFamily}
                weight={600}
              />
              {showState && rejection === undefined ? (
                <g opacity={Math.min(1, 0.25 + stateReveal)}>
                  <rect
                    x={r.x + r.width * 0.07}
                    y={r.y + r.height * 0.75}
                    width={r.width * 0.86}
                    height={r.height * 0.19}
                    rx={8 * scale}
                    fill={statusColor}
                    fillOpacity={0.18 + 0.35 * stateReveal}
                    stroke={statusColor}
                    strokeWidth={1.5 * scale}
                  />
                  <DiagramLabel
                    rect={{
                      x: r.x + r.width * 0.09,
                      y: r.y + r.height * 0.75,
                      width: r.width * 0.82,
                      height: r.height * 0.19,
                    }}
                    label={
                      status === "trial"
                        ? "Recovery trial"
                        : status === "succeeded"
                          ? "Success"
                          : status === "blocked"
                            ? "Blocked"
                            : status === "failed"
                              ? "Failed"
                              : "Ready"
                    }
                    maximum={21 * scale}
                    color={tokens.foreground}
                    fontFamily={tokens.fontFamily}
                    weight={700}
                  />
                </g>
              ) : !standard && status && status !== "neutral" ? (
                <g>
                  <rect
                    x={r.x + r.width * 0.15}
                    y={r.y + r.height * 0.81}
                    width={r.width * 0.7}
                    height={r.height * 0.18}
                    rx={8 * scale}
                    fill={statusColor}
                    fillOpacity={0.14}
                    stroke={statusColor}
                    strokeWidth={scale}
                  />
                  <DiagramLabel
                    rect={{
                      x: r.x + r.width * 0.17,
                      y: r.y + r.height * 0.81,
                      width: r.width * 0.66,
                      height: r.height * 0.18,
                    }}
                    label={
                      status === "trial"
                        ? "Recovery trial"
                        : status === "succeeded"
                          ? "Success"
                          : status === "blocked"
                            ? "Blocked"
                            : status === "failed"
                              ? "Failed"
                              : "Ready"
                    }
                    maximum={(standard ? 18 : 14) * scale}
                    color={tokens.foreground}
                    fontFamily={tokens.fontFamily}
                    weight={700}
                  />
                </g>
              ) : null}
              {rejection !== undefined ? (
                <g
                  data-local-rejection-motion="true"
                  data-rejection-progress={rejection}
                >
                  {/* Show a request arriving and returning at the local boundary.
                      This is a symbolic request, not an invented downstream edge. */}
                  <rect
                    x={r.x + r.width * 0.04}
                    y={r.y + r.height * 0.69}
                    width={r.width * 0.92}
                    height={r.height * 0.16}
                    rx={8 * scale}
                    fill={tokens.background}
                    stroke={statusColor}
                    strokeWidth={1.5 * scale}
                  />
                  <path
                    d={`M${r.x + r.width * 0.13} ${r.y + r.height * 0.77} H${r.x + r.width * 0.7}`}
                    stroke={tokens.foreground}
                    strokeOpacity={0.35}
                    strokeWidth={2 * scale}
                    strokeDasharray={`${5 * scale} ${4 * scale}`}
                  />
                  <rect
                    x={r.x + r.width * 0.72}
                    y={r.y + r.height * 0.7}
                    width={r.width * 0.035}
                    height={r.height * 0.14}
                    rx={3 * scale}
                    fill={statusColor}
                  />
                  <g
                    transform={`translate(${r.x + r.width * (0.19 + 0.4 * (rejection < 0.44 ? rejection / 0.44 : Math.max(0, 1 - (rejection - 0.44) / 0.42)))} ${r.y + r.height * 0.77})`}
                  >
                    <rect
                      x={-r.width * 0.11}
                      y={-r.height * 0.07}
                      width={r.width * 0.22}
                      height={r.height * 0.14}
                      rx={5 * scale}
                      fill={rejection < 0.44 ? tokens.accent : statusColor}
                    />
                    <DiagramLabel
                      rect={{
                        x: -r.width * 0.11,
                        y: -r.height * 0.07,
                        width: r.width * 0.22,
                        height: r.height * 0.14,
                      }}
                      label={rejection < 0.44 ? "REQ" : "REJECT"}
                      maximum={13 * scale}
                      color={rejection < 0.44 ? tokens.background : "#fff"}
                      fontFamily={tokens.fontFamily}
                      weight={700}
                    />
                  </g>
                  {rejection >= 0.44 ? (
                    <g
                      transform={`translate(${r.x + r.width * 0.83} ${r.y + r.height * 0.77})`}
                    >
                      <circle r={15 * scale} fill={statusColor} />
                      <path
                        d={`M${-6 * scale} ${-6 * scale} L${6 * scale} ${6 * scale} M${6 * scale} ${-6 * scale} L${-6 * scale} ${6 * scale}`}
                        stroke="#fff"
                        strokeWidth={3 * scale}
                        strokeLinecap="round"
                      />
                    </g>
                  ) : null}
                  <rect
                    x={r.x + r.width * 0.07}
                    y={r.y + r.height * 0.86}
                    width={r.width * 0.86}
                    height={r.height * 0.12}
                    rx={5 * scale}
                    fill={statusColor}
                  />
                  <DiagramLabel
                    rect={{
                      x: r.x + r.width * 0.09,
                      y: r.y + r.height * 0.86,
                      width: r.width * 0.82,
                      height: r.height * 0.12,
                    }}
                    label={
                      rejection < 0.44 ? "Incoming request" : "Rejected locally"
                    }
                    maximum={18 * scale}
                    color="#fff"
                    fontFamily={tokens.fontFamily}
                    weight={700}
                  />
                </g>
              ) : state?.rejection !== undefined ? (
                <g>
                  {/* A request marker stays inside its local object, not on
                      a fabricated directed edge to the downstream actor. */}
                  <circle
                    cx={
                      r.x +
                      r.width *
                        (0.12 +
                          0.18 *
                            Math.sin(Math.PI * Math.min(1, state.rejection)))
                    }
                    cy={r.y + r.height * 0.3}
                    r={8 * scale}
                    fill="#b93442"
                    stroke={tokens.background}
                    strokeWidth={2 * scale}
                  />
                  <g
                    transform={`translate(${r.x + r.width * 0.8} ${r.y + r.height * 0.24})`}
                  >
                    <circle
                      r={15 * scale}
                      fill="#b93442"
                      stroke={tokens.background}
                      strokeWidth={2 * scale}
                    />
                    <path
                      d={`M${-6 * scale},${-6 * scale} L${6 * scale},${6 * scale} M${6 * scale},${-6 * scale} L${-6 * scale},${6 * scale}`}
                      stroke="white"
                      strokeWidth={3 * scale}
                      strokeLinecap="round"
                    />
                    <DiagramLabel
                      rect={{
                        x: -37 * scale,
                        y: 17 * scale,
                        width: 74 * scale,
                        height: 23 * scale,
                      }}
                      label="Rejected locally"
                      maximum={12 * scale}
                      color={tokens.foreground}
                      fontFamily={tokens.fontFamily}
                      weight={700}
                    />
                  </g>
                </g>
              ) : null}
            </g>
          );
        })}

        {/* Packets stay above cards so arrival at a port remains visible. */}
        {animated?.edges.map((edge) => {
          const packet = edge.packet;
          if (!packet || edge.opacity === 0) return null;
          return (
            <g
              key={packet.eventId}
              data-object-packet={packet.eventId}
              data-packet-edge={edge.id}
              data-packet-progress={packet.progress}
              data-packet-kind={packet.kind}
              opacity={edge.opacity}
            >
              <circle
                cx={packet.position.x}
                cy={packet.position.y}
                r={(packet.kind === "probe" ? 11 : 8) * scale}
                fill={packet.kind === "probe" ? "#e5a84c" : tokens.accent}
                stroke={tokens.background}
                strokeWidth={Math.max(1, 2 * scale)}
              />
              <circle
                cx={packet.position.x}
                cy={packet.position.y}
                r={3 * scale}
                fill={tokens.foreground}
              />
            </g>
          );
        })}
      </svg>
    </SceneCanvas>
  );
}
