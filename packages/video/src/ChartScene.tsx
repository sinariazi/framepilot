import type { Scene } from "@framepilot/schemas";
import { useCurrentFrame } from "remotion";
import type { SceneViewProps } from "./contracts.ts";
import { chartDomain, chartY, visibleLine } from "./geometry.ts";
import { easeOutCubic, frameProgress } from "./animation.ts";
import { themeTokens } from "./layout.ts";
import { SceneCanvas } from "./SceneCanvas.tsx";

type Chart = Extract<Scene, { type: "line-chart" | "bar-chart" }>;

const short = (value: string, max: number) =>
  Array.from(value).length > max
    ? Array.from(value)
        .slice(0, max - 1)
        .join("") + "…"
    : value;
const tick = (value: number) => Number(value.toPrecision(3)).toString();

export function ChartVisual({
  scene,
  theme,
  format,
  durationInFrames,
  frame,
}: SceneViewProps<Chart> & { frame: number }) {
  const { title, xLabel, yLabel, values, labels } = scene.props;
  const tokens = themeTokens(theme);
  const w = format.height > format.width ? 620 : 1000;
  const h = format.height > format.width ? 730 : 510;
  const plot = { x: 100, y: 22, width: w - 130, height: h - 126 };
  const domain = chartDomain(values);
  const baseline = chartY(0, domain, plot.y, plot.height);
  const progress = easeOutCubic(
    frameProgress(
      frame,
      0,
      Math.min(durationInFrames - 1, Math.round(format.fps * 1.7)),
    ),
  );
  const bars = scene.type === "bar-chart";
  const step = plot.width / (bars ? values.length : values.length - 1);
  const points = values.map((value, i) => ({
    x: plot.x + step * (i + (bars ? 0.5 : 0)),
    y: chartY(value, domain, plot.y, plot.height),
  }));
  const line = visibleLine(points, progress);
  const labelEvery = Math.ceil(values.length / (w < 700 ? 4 : 7));
  return (
    <SceneCanvas theme={theme} format={format} title={title}>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: "100%", height: "100%", fontFamily: tokens.fontFamily }}
        role="img"
        aria-label={title}
      >
        {Array.from({ length: 5 }, (_, i) => {
          const value = domain.min + ((domain.max - domain.min) * i) / 4;
          const y = chartY(value, domain, plot.y, plot.height);
          return (
            <g key={i}>
              <line
                x1={plot.x}
                y1={y}
                x2={plot.x + plot.width}
                y2={y}
                stroke={tokens.foreground}
                strokeOpacity={0.16}
              />
              <text
                x={plot.x - 10}
                y={y + 5}
                fontSize={15}
                textAnchor="end"
                fill={tokens.foreground}
              >
                {tick(value)}
              </text>
            </g>
          );
        })}
        <path
          d={`M${plot.x} ${plot.y} V${plot.y + plot.height} H${plot.x + plot.width}`}
          stroke={tokens.foreground}
          strokeWidth={2}
          fill="none"
        />
        <line
          x1={plot.x}
          y1={baseline}
          x2={plot.x + plot.width}
          y2={baseline}
          stroke={tokens.foreground}
          strokeWidth={1.5}
          strokeOpacity={0.7}
        />
        {bars ? (
          points.map((point, i) => {
            const y = baseline + (point.y - baseline) * progress;
            return (
              <rect
                key={i}
                x={point.x - step * 0.32}
                y={Math.min(baseline, y)}
                width={step * 0.64}
                height={Math.abs(y - baseline)}
                rx={Math.min(5, step * 0.12)}
                fill={tokens.accent}
              />
            );
          })
        ) : (
          <>
            <polyline
              points={line.map((point) => point.x + "," + point.y).join(" ")}
              fill="none"
              stroke={tokens.accent}
              strokeWidth={5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {points.map((point, i) =>
              i <= progress * (points.length - 1) ? (
                <circle
                  key={i}
                  cx={point.x}
                  cy={point.y}
                  r={values.length > 30 ? 2 : 5}
                  fill={tokens.accent}
                />
              ) : null,
            )}
          </>
        )}
        {points.map((point, i) =>
          i % labelEvery === 0 ? (
            <text
              key={i}
              x={point.x}
              y={plot.y + plot.height + 27}
              textAnchor="middle"
              fontSize={15}
              fill={tokens.foreground}
            >
              {short(labels?.[i] ?? String(i + 1), w < 700 ? 9 : 12)}
            </text>
          ) : null,
        )}
        <text
          x={plot.x + plot.width / 2}
          y={h - 19}
          textAnchor="middle"
          fontSize={20}
          fontWeight={600}
          fill={tokens.foreground}
        >
          {short(xLabel, 40)}
        </text>
        <text
          transform={`translate(23 ${plot.y + plot.height / 2}) rotate(-90)`}
          textAnchor="middle"
          fontSize={20}
          fontWeight={600}
          fill={tokens.foreground}
        >
          {short(yLabel, 40)}
        </text>
      </svg>
    </SceneCanvas>
  );
}
export function ChartScene(props: SceneViewProps<Chart>) {
  return <ChartVisual {...props} frame={useCurrentFrame()} />;
}
