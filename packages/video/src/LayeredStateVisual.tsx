import type { SequenceRow } from "./IllustrativeStateSequence.tsx";

// Stable actor tracks, with only reached state values. All text is authored data.
export function LayeredStateVisual({
  rows,
  steps,
  active,
  progress,
  w,
  h,
  ink,
  accent,
  fontFamily,
}: {
  rows: readonly SequenceRow[];
  steps: readonly string[];
  active: number;
  progress: number;
  w: number;
  h: number;
  ink: string;
  accent: string;
  fontFamily: string;
}) {
  const x = 56,
    span = w - 112,
    top = 215,
    bottom = h - 120;
  const rowH = (bottom - top) / rows.length;
  const actorW = span * 0.45;
  const label = (
    value: string,
    cx: number,
    cy: number,
    size: number,
    max: number,
    color: string,
    opacity = 1,
  ) => (
    <text
      x={cx}
      y={cy}
      fill={color}
      opacity={opacity}
      fontFamily={fontFamily}
      fontWeight="600"
      fontSize={Math.min(size, max / Math.max(1, value.length) / 0.64)}
    >
      {value}
    </text>
  );
  return (
    <g data-layered-state="true">
      {steps.slice(0, active + 1).map((step, i) => {
        const stepW = span / steps.length;
        return (
          <g key={step} data-layered-step={i}>
            <line
              x1={x + i * stepW}
              x2={x + (i + 1) * stepW - 14}
              y1={173}
              y2={173}
              stroke={i === active ? accent : ink}
              strokeWidth={4}
              opacity={i === active ? 1 : 0.35}
            />
            {label(
              step,
              x + i * stepW,
              201,
              26,
              stepW - 15,
              i === active ? accent : ink,
            )}
          </g>
        );
      })}
      {rows.map((row, i) => {
        const y = top + i * rowH,
          center = y + rowH / 2;
        const now = row.cells[active],
          previous = row.cells[active - 1];
        const changed =
          !!now &&
          (!previous ||
            now.text !== previous.text ||
            now.color !== previous.color);
        return (
          <g key={row.id} data-layered-actor={row.id}>
            <line
              x1={x}
              x2={x + span}
              y1={y + rowH - 8}
              y2={y + rowH - 8}
              stroke={ink}
              opacity=".2"
            />
            <g transform={`translate(${x + 48} ${center})`}>{row.badge}</g>
            {label(row.label, x + 111, center + 10, 38, actorW - 120, ink)}
            {now && (
              <g
                data-state-current={now.text}
                data-state-change={changed ? "true" : "false"}
              >
                <rect
                  x={x + actorW}
                  y={center - rowH * 0.29}
                  width="6"
                  height={rowH * 0.58}
                  rx="3"
                  fill={now.color}
                  opacity={changed ? 0.55 + 0.45 * progress : 0.5}
                />
                <g
                  transform={`translate(0 ${changed ? (1 - progress) * 5 : 0})`}
                >
                  {label(
                    now.text,
                    x + actorW + 24,
                    center + (changed && previous ? 0 : 13),
                    Math.min(58, rowH * 0.36),
                    span - actorW - 30,
                    now.color,
                  )}
                  {changed && previous && (
                    <g data-state-previous={previous.text}>
                      {label(
                        "Was: " + previous.text,
                        x + actorW + 24,
                        center + Math.min(39, rowH * 0.24),
                        Math.min(26, rowH * 0.18),
                        span - actorW - 30,
                        ink,
                        0.65,
                      )}
                    </g>
                  )}
                </g>
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}
