import type { ContentViewport } from "./authored-presentation.ts";
import type { VideoFormat } from "@framepilot/schemas";
import { subtitleLayout } from "./layout.ts";
type Kind = "evidence" | "loop" | "choice" | "experiment";
export function NarrativeConcept({
  kind,
  format,
  frame,
  labels,
  contentViewport,
}: {
  kind: Kind;
  format: VideoFormat;
  frame: number;
  labels?: string[];
  contentViewport?: ContentViewport;
}) {
  if (labels)
    return (
      <AuthoredConcept
        contentViewport={contentViewport}
        labels={labels}
        kind={kind}
        format={format}
        frame={frame}
      />
    );
  const h = ((contentViewport?.height ?? format.height) * 1000) / format.width,
    safe = contentViewport
      ? h
      : (subtitleLayout(format).top * 1000) / format.width;
  const t = Math.max(0, frame / format.fps),
    ink = "#393632",
    red = "#bb6750",
    green = "#557d6c";
  const portrait = format.height > format.width;
  const card = (x: number, y: number, label: string, color: string) => (
    <g transform={`translate(${x} ${y})`}>
      <rect
        x={-125}
        y={-48}
        width={250}
        height={96}
        rx={12}
        fill="#fff5e3"
        stroke={color}
        strokeWidth={3}
      />
      <text textAnchor="middle" y={7} fontSize={23} fill={ink}>
        {label}
      </text>
    </g>
  );
  return (
    <svg
      viewBox={`0 0 1000 ${h}`}
      style={{ width: "100%", height: "100%" }}
      data-narrative-concept={kind}
      role="img"
      aria-label={kind}
    >
      <rect width={1000} height={h} fill="#f3e9d7" />
      <svg
        width={1000}
        height={safe}
        viewBox={portrait ? "0 -200 800 900" : "0 0 800 420"}
        preserveAspectRatio="xMidYMid meet"
      >
        <g fontFamily="sans-serif" strokeLinecap="round" strokeLinejoin="round">
          {kind === "evidence" && (
            <>
              <text
                x={200}
                y={55}
                textAnchor="middle"
                fontSize={25}
                fill={green}
              >
                Observed
              </text>
              <text x={600} y={55} textAnchor="middle" fontSize={25} fill={red}>
                Imagined
              </text>
              {card(200, 190, "No reply yet", green)}
              {["They are angry", "I said too much", "It is over"].map(
                (s, i) => (
                  <g
                    key={s}
                    opacity={Math.min(1, Math.max(0, (t - i * 0.5) * 3))}
                  >
                    {card(600, 120 + i * 105, s, red)}
                  </g>
                ),
              )}
              <path
                d="M350 70V375"
                stroke={ink}
                strokeDasharray="5 10"
                strokeWidth={2}
              />
            </>
          )}
          {kind === "loop" && (
            <>
              <circle
                cx={400}
                cy={210}
                r={130}
                fill="none"
                stroke={red}
                strokeWidth={9}
                strokeDasharray="14 8"
              />
              <circle
                cx={400 + 130 * Math.cos(t * 2)}
                cy={210 + 130 * Math.sin(t * 2)}
                r={15}
                fill={red}
              />
              {card(400, 70, "Uncertainty", red)}
              {card(600, 210, "More analysis", red)}
              {card(400, 350, "Brief relief", red)}
              {card(200, 210, "New doubt", red)}
              <text
                x={400}
                y={216}
                textAnchor="middle"
                fontSize={24}
                fill={ink}
              >
                Repeat
              </text>
            </>
          )}
          {kind === "choice" && (
            <>
              {card(400, 75, "Can I act now?", ink)}
              <path
                d="M400 125V165L200 220M400 165L600 220"
                fill="none"
                stroke={ink}
                strokeWidth={4}
              />
              {card(200, 270, "Yes: take a step", green)}
              {card(600, 270, "No: set it aside", red)}
              <path
                d="M170 345l20 20 45 -50"
                fill="none"
                stroke={green}
                strokeWidth={7}
              />
              <path d="M570 345h60" stroke={red} strokeWidth={7} />
            </>
          )}
          {kind === "experiment" && (
            <>
              {card(200, 100, "Prediction", red)}
              {card(600, 100, "Observation", green)}
              <path d="M340 100H460" stroke={ink} strokeWidth={4} />
              <path
                d="M445 90l15 10 -15 10"
                fill="none"
                stroke={ink}
                strokeWidth={4}
              />
              <rect
                x={90}
                y={185}
                width={220}
                height={130}
                rx={10}
                fill="#ead0bd"
              />
              <rect
                x={490}
                y={185}
                width={220}
                height={130}
                rx={10}
                fill="#c7d9c8"
              />
              <text
                x={200}
                y={255}
                textAnchor="middle"
                fontSize={25}
                fill={ink}
              >
                Assumption
              </text>
              <text
                x={600}
                y={255}
                textAnchor="middle"
                fontSize={25}
                fill={ink}
              >
                New evidence
              </text>
              <path d="M400 170V340" stroke={ink} strokeDasharray="5 10" />
            </>
          )}
        </g>
      </svg>
    </svg>
  );
}

function AuthoredConcept({
  labels,
  kind,
  format,
  frame,
  contentViewport,
}: {
  contentViewport?: ContentViewport;
  labels: string[];
  kind: Kind;
  format: VideoFormat;
  frame: number;
}) {
  const h = ((contentViewport?.height ?? format.height) * 1000) / format.width,
    safe = contentViewport
      ? h
      : (subtitleLayout(format).top * 1000) / format.width;
  const positions =
    kind === "loop"
      ? [
          [400, 75],
          [650, 210],
          [400, 345],
          [150, 210],
        ]
      : [
          [200, 115],
          [600, 115],
          [200, 315],
          [600, 315],
        ];
  return (
    <svg
      viewBox={`0 0 1000 ${h}`}
      style={{ width: "100%", height: "100%" }}
      data-authored-concept={kind}
    >
      <rect width={1000} height={h} fill="#f3e9d7" />
      <svg
        width={1000}
        height={safe}
        viewBox="0 0 800 420"
        preserveAspectRatio="xMidYMid meet"
      >
        <g fontFamily="sans-serif">
          {positions.map(([x, y], i) => {
            const edges =
              kind === "loop"
                ? [1, 2, 3, 0]
                : kind === "choice"
                  ? [1, 3, -1, -1]
                  : kind === "experiment"
                    ? [1, -1, 3, -1]
                    : [1, -1, 3, -1];
            const target = edges[i]!;
            if (target < 0) return null;
            const next = positions[target]!;
            return (
              <path
                key={i}
                d={`M${x} ${y}L${next[0]} ${next[1]}${kind === "choice" && i === 0 ? ` M${x} ${y}L${positions[2]![0]} ${positions[2]![1]}` : ""}`}
                stroke="#9b7863"
                strokeWidth={4}
                opacity={0.55}
              />
            );
          })}
          {positions.map(([x, y], i) => (
            <g
              key={i}
              transform={`translate(${x} ${y})`}
              opacity={Math.min(
                1,
                Math.max(0.85, (frame / format.fps - i * 0.4) * 3),
              )}
            >
              <rect
                x={-135}
                y={-45}
                width={270}
                height={90}
                rx={18}
                fill={i % 2 ? "#ead0bd" : "#d5e0cb"}
                stroke="#393632"
                strokeWidth={2}
              />
              <text
                textAnchor="middle"
                y={6}
                fontSize={Math.min(
                  24,
                  420 /
                    Math.max(
                      1,
                      labels[kind === "choice" ? [0, 1, 3, 2][i]! : i]!.length,
                    ),
                )}
                fill="#393632"
              >
                {labels[kind === "choice" ? [0, 1, 3, 2][i]! : i]}
              </text>
            </g>
          ))}
        </g>
      </svg>
    </svg>
  );
}
