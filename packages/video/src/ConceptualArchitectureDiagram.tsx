import type {
  ObjectDiagramProps,
  ObjectAnimationPlan,
  Theme,
  VideoFormat,
} from "@framepilot/schemas";
import { StandardArchitectureArtwork } from "./StandardArchitectureArtwork.tsx";
import { themeTokens } from "./layout.ts";

type Point = { x: number; y: number };
const roles = [
  "conceptual-client",
  "conceptual-service",
  "conceptual-cache",
  "conceptual-database",
] as const;
type Role = (typeof roles)[number];

// This presentation is specific to the canonical cache-aside projection.
// Other conceptual diagrams retain their existing general diagram renderer.
export function isCacheConceptualProjection(diagram: ObjectDiagramProps) {
  return (
    diagram.nodes.length >= 2 &&
    diagram.nodes.length <= 4 &&
    diagram.nodes.some(
      (node) => node.id === "conceptual-service" && node.kind === "server",
    ) &&
    diagram.nodes.every(
      (node) =>
        roles.some((role) => role === node.id) &&
        (node.id === "conceptual-client"
          ? node.kind === "browser"
          : node.id === "conceptual-cache"
            ? node.kind === "server" && node.label === "Cache"
            : node.id === "conceptual-database"
              ? node.kind === "database" && node.label === "Database"
              : node.kind === "server"),
    ) &&
    diagram.edges.every(
      (edge) =>
        edge.from === "conceptual-service" || edge.to === "conceptual-service",
    )
  );
}

// Reserve the same role positions as the execution composition, even when
// an ordinary scene selects fewer actors. Do not materialize absent actors.
export function conceptualArchitectureLayout(
  diagram: ObjectDiagramProps,
  format: VideoFormat,
) {
  if (!isCacheConceptualProjection(diagram))
    throw Error("Expected a canonical conceptual cache projection.");
  const portrait = format.height > format.width;
  const width = portrait ? 900 : 1600,
    height = portrait ? 1320 : 900;
  const halfWidth = portrait ? 176 : 180,
    halfHeight = portrait ? 132 : 148;
  const slots: Record<Role, Point> = portrait
    ? {
        "conceptual-client": { x: 450, y: 265 },
        "conceptual-service": { x: 450, y: 580 },
        "conceptual-cache": { x: 225, y: 915 },
        "conceptual-database": { x: 675, y: 915 },
      }
    : {
        "conceptual-client": { x: 220, y: 410 },
        "conceptual-service": { x: 760, y: 410 },
        "conceptual-cache": { x: 1320, y: 250 },
        "conceptual-database": { x: 1320, y: 570 },
      };
  const points = new Map(
    diagram.nodes.map((node) => [node.id, slots[node.id as Role]]),
  );
  // Reciprocal routes are one available relationship with two arrowheads;
  // no duplicate lines, no simulated packet, and no new directed connection.
  const seen = new Set<string>();
  const relationships = diagram.edges.flatMap((edge) => {
    const key = [edge.from, edge.to].sort().join(":");
    if (seen.has(key)) return [];
    seen.add(key);
    const a = points.get(edge.from)!,
      b = points.get(edge.to)!;
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const t = Math.min(
      dx === 0 ? Infinity : halfWidth / Math.abs(dx),
      dy === 0 ? Infinity : halfHeight / Math.abs(dy),
    );
    const start = { x: a.x + dx * t, y: a.y + dy * t },
      end = { x: b.x - dx * t, y: b.y - dy * t };
    const reverse = diagram.edges.some(
      (other) => other.from === edge.to && other.to === edge.from,
    );
    return [
      {
        key,
        from: edge.from,
        to: edge.to,
        start,
        end,
        reverse,
        angle: (Math.atan2(dy, dx) * 180) / Math.PI,
      },
    ];
  });
  return {
    portrait,
    width,
    height,
    halfWidth,
    halfHeight,
    points,
    relationships,
  };
}

export function conceptualFocus(
  plan: ObjectAnimationPlan | undefined,
  frame: number,
) {
  const events = plan?.events ?? [];
  if (events.some((event) => event.type !== "highlight"))
    throw Error("Conceptual presentation cannot render operational events.");
  return new Set(
    events.flatMap((event) =>
      event.type === "highlight" &&
      event.startFrame <= frame &&
      frame < event.endFrame
        ? [event.nodeId]
        : [],
    ),
  );
}

export function ConceptualArchitectureDiagram({
  diagram,
  theme,
  format,
  plan,
  frame,
}: {
  diagram: ObjectDiagramProps;
  theme: Theme;
  format: VideoFormat;
  plan?: ObjectAnimationPlan;
  frame: number;
}) {
  const {
    width,
    height,
    halfWidth,
    halfHeight,
    points,
    relationships,
    portrait,
  } = conceptualArchitectureLayout(diagram, format);
  const tokens = themeTokens(theme);
  const focus = conceptualFocus(plan, frame);
  const artwork = diagram.artworkPresentation;
  if (artwork?.version !== 2)
    throw Error("Conceptual architecture requires staged standard artwork.");
  const text = (
    x: number,
    y: number,
    value: string,
    size: number,
    maxWidth: number,
    anchor: "start" | "middle" = "middle",
    color = tokens.foreground,
  ) => (
    <text
      x={x}
      y={y}
      fontSize={Math.min(size, maxWidth / Math.max(1, value.length) / 0.68)}
      fill={color}
      fontFamily={tokens.fontFamily}
      fontWeight="600"
      textAnchor={anchor}
    >
      {value}
    </text>
  );
  return (
    <div
      style={{ position: "absolute", inset: 0, background: tokens.background }}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: "100%", height: "100%", display: "block" }}
        role="img"
        aria-label={diagram.title}
        data-conceptual-composition="cache-architecture-v1"
      >
        {text(
          50,
          42,
          "ARCHITECTURE EXPLAINED",
          18,
          width - 100,
          "start",
          tokens.accent,
        )}
        {text(50, 92, diagram.title, 44, width - 100, "start")}
        {relationships.map((route) => {
          const active = focus.has(route.from) || focus.has(route.to);
          const color = active ? tokens.accent : tokens.foreground;
          const arrow = (point: Point, angle: number) => (
            <path
              d="M-15 -9 L0 0 L-15 9 Z"
              transform={`translate(${point.x} ${point.y}) rotate(${angle})`}
              fill={color}
            />
          );
          return (
            <g
              key={route.key}
              data-conceptual-relationship={route.key}
              data-reciprocal={route.reverse ? "true" : "false"}
              opacity={active ? 1 : 0.45}
            >
              <line
                x1={route.start.x}
                y1={route.start.y}
                x2={route.end.x}
                y2={route.end.y}
                stroke={color}
                strokeWidth={active ? 5 : 3}
                strokeLinecap="round"
              />
              {arrow(route.end, route.angle)}
              {route.reverse ? arrow(route.start, route.angle + 180) : null}
            </g>
          );
        })}
        {diagram.nodes.map((node) => {
          const point = points.get(node.id)!;
          const selected = focus.has(node.id);
          const asset = artwork.nodes.find((item) => item.nodeId === node.id);
          if (!asset) throw Error("Unbound conceptual architecture artwork.");
          const icon = portrait ? 112 : 120;
          return (
            <g
              key={node.id}
              transform={`translate(${point.x} ${point.y})`}
              data-conceptual-actor={node.id}
              data-conceptual-focus={selected ? "true" : "false"}
            >
              <rect
                x={-halfWidth}
                y={-halfHeight}
                width={halfWidth * 2}
                height={halfHeight * 2}
                rx="18"
                fill={tokens.foreground}
                fillOpacity={selected ? 0.09 : 0.035}
                stroke={selected ? tokens.accent : tokens.foreground}
                strokeOpacity={selected ? 1 : 0.28}
                strokeWidth={selected ? 4 : 2}
              />
              <g transform="translate(0 -38)">
                <StandardArchitectureArtwork
                  assetId={asset.assetId}
                  kind={node.kind}
                  size={icon}
                />
              </g>
              {text(0, 82, node.label, 36, halfWidth * 2 - 32)}
              {selected ? (
                <rect
                  x={-40}
                  y={halfHeight - 12}
                  width={80}
                  height={5}
                  rx="2.5"
                  fill={tokens.accent}
                />
              ) : null}
            </g>
          );
        })}
        {text(
          50,
          portrait ? 1240 : 830,
          "Available connections · not live traffic",
          22,
          width - 100,
          "start",
        )}
      </svg>
    </div>
  );
}
