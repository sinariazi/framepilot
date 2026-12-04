import type { ComparisonSymbol, Scene, VideoFormat } from "@framepilot/schemas";
import { useCurrentFrame } from "remotion";
import type { SceneViewProps } from "./contracts.ts";
import { stagedProgress } from "./geometry.ts";
import { fitText, safeBounds, themeTokens } from "./layout.ts";
import { SceneCanvas } from "./SceneCanvas.tsx";

type Comparison = Extract<Scene, { type: "comparison" }>;

export function comparisonLayout(format: VideoFormat) {
  const { width, height, portrait } = safeBounds(format);
  const titleHeight = Math.floor(height * 0.17);
  const gap = Math.floor(Math.min(width, height) * 0.04);
  const available = height - titleHeight - gap;
  const panelWidth = portrait ? width : Math.floor((width - gap) / 2);
  const panelHeight = portrait ? Math.floor((available - gap) / 2) : available;
  const padding = Math.floor(Math.min(panelWidth, panelHeight) * 0.065);
  const innerWidth = panelWidth - 2 * padding;
  const innerHeight = panelHeight - 2 * padding;
  const labelHeight = Math.floor(innerHeight * 0.18);
  const detailHeight = Math.floor(innerHeight * 0.25);
  const symbolHeight = innerHeight - labelHeight - detailHeight;
  return {
    width,
    height,
    portrait,
    titleHeight,
    gap,
    panelWidth,
    panelHeight,
    padding,
    innerWidth,
    labelHeight,
    detailHeight,
    symbolHeight,
  };
}

type Node = { x: number; y: number };
export function comparisonGraph(symbol: ComparisonSymbol): {
  nodes: Node[];
  edges: [number, number][];
} {
  const outer = [
    { x: 60, y: 30 },
    { x: 240, y: 30 },
    { x: 240, y: 150 },
    { x: 60, y: 150 },
  ];
  switch (symbol) {
    case "hub":
      return {
        nodes: [...outer, { x: 150, y: 90 }],
        edges: [
          [4, 0],
          [4, 1],
          [4, 2],
          [4, 3],
        ],
      };
    case "network":
      return {
        nodes: outer,
        edges: [
          [0, 1],
          [1, 2],
          [2, 3],
          [3, 0],
          [0, 2],
          [1, 3],
        ],
      };
    case "sequence":
      return {
        nodes: [
          { x: 45, y: 90 },
          { x: 115, y: 90 },
          { x: 185, y: 90 },
          { x: 255, y: 90 },
        ],
        edges: [
          [0, 1],
          [1, 2],
          [2, 3],
        ],
      };
    case "cycle":
      return {
        nodes: outer,
        edges: [
          [0, 1],
          [1, 2],
          [2, 3],
          [3, 0],
        ],
      };
  }
}

function Structure({
  symbol,
  foreground,
  accent,
  background,
  progress,
}: {
  symbol: ComparisonSymbol;
  foreground: string;
  accent: string;
  background: string;
  progress: number;
}) {
  const graph = comparisonGraph(symbol);
  return (
    <svg
      viewBox="0 0 300 180"
      role="img"
      aria-label={symbol + " schematic"}
      style={{ width: "100%", height: "100%", display: "block" }}
    >
      <g stroke={foreground} strokeWidth={3} strokeLinecap="round" fill="none">
        {graph.edges.map(([a, b], index) => {
          const start = graph.nodes[a]!,
            end = graph.nodes[b]!;
          const dx = end.x - start.x,
            dy = end.y - start.y,
            length = Math.hypot(dx, dy);
          const ux = dx / length,
            uy = dy / length;
          const x1 = start.x + ux * 15,
            y1 = start.y + uy * 15,
            x2 = end.x - ux * 15,
            y2 = end.y - uy * 15;
          const x = x1 + (x2 - x1) * progress,
            y = y1 + (y2 - y1) * progress;
          return (
            <g key={index}>
              <path d={`M${x1} ${y1} L${x} ${y}`} />
              {(symbol === "sequence" || symbol === "cycle") &&
                progress === 1 && (
                  <path
                    d={`M${x2 - ux * 10 - uy * 5} ${y2 - uy * 10 + ux * 5} L${x2} ${y2} L${x2 - ux * 10 + uy * 5} ${y2 - uy * 10 - ux * 5}`}
                  />
                )}
            </g>
          );
        })}
      </g>
      {graph.nodes.map((node, index) => (
        <circle
          key={index}
          cx={node.x}
          cy={node.y}
          r={13}
          fill={symbol === "hub" && index === 4 ? accent : background}
          stroke={accent}
          strokeWidth={4}
        />
      ))}
    </svg>
  );
}

export function ComparisonVisual({
  scene,
  theme,
  format,
  durationInFrames,
  frame,
}: SceneViewProps<Comparison> & { frame: number }) {
  const l = comparisonLayout(format);
  const tokens = themeTokens(theme);
  return (
    <SceneCanvas theme={theme} format={format}>
      <div
        style={{
          width: l.width,
          height: l.height,
          flexShrink: 0,
          display: "flex",
          flexDirection: "column",
          gap: l.gap,
        }}
      >
        <div
          style={{
            height: l.titleHeight,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            fontWeight: 700,
            color: tokens.accent,
            overflowWrap: "anywhere",
            fontSize: fitText(
              scene.props.title,
              l.width,
              l.titleHeight,
              72,
              1.12,
            ),
            lineHeight: 1.12,
          }}
        >
          {scene.props.title}
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: l.portrait ? "column" : "row",
            gap: l.gap,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {[scene.props.left, scene.props.right].map((side, index) => {
            const progress = stagedProgress(
              frame,
              durationInFrames,
              index,
              2,
              format.fps,
            );
            return (
              <section
                key={index}
                aria-label={side.label}
                style={{
                  width: l.panelWidth,
                  height: l.panelHeight,
                  padding: l.padding,
                  boxSizing: "border-box",
                  flexShrink: 0,
                  display: "flex",
                  flexDirection: "column",
                  borderRadius: l.padding * 0.55,
                  boxShadow: `inset 0 0 0 3px ${tokens.accent}`,
                  opacity: progress,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    height: l.labelHeight,
                    flexShrink: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    textAlign: "center",
                    color: tokens.accent,
                    fontWeight: 700,
                    fontSize: fitText(
                      side.label,
                      l.innerWidth,
                      l.labelHeight,
                      54,
                      1.12,
                    ),
                    lineHeight: 1.12,
                    overflowWrap: "anywhere",
                  }}
                >
                  {side.label}
                </div>
                <div
                  style={{
                    height: l.symbolHeight,
                    flexShrink: 0,
                    minHeight: 0,
                  }}
                >
                  <Structure
                    symbol={side.symbol}
                    {...tokens}
                    progress={progress}
                  />
                </div>
                <div
                  style={{
                    height: l.detailHeight,
                    flexShrink: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    textAlign: "center",
                    fontWeight: 600,
                    fontSize: fitText(
                      side.detail,
                      l.innerWidth,
                      l.detailHeight,
                      42,
                      1.18,
                    ),
                    lineHeight: 1.18,
                    overflowWrap: "anywhere",
                  }}
                >
                  {side.detail}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </SceneCanvas>
  );
}
export function ComparisonScene(props: SceneViewProps<Comparison>) {
  return <ComparisonVisual {...props} frame={useCurrentFrame()} />;
}
