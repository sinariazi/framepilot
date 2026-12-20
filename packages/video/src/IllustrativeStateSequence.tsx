import type { ReactNode } from "react";
import { fitText } from "./layout.ts";

// Generic ordered-state presentation. Columns are explanatory steps, not
// measurements or a second execution state machine. Only reached steps show.
export type SequenceCell = { text: string; color: string };
export type SequenceRow = {
  id: string;
  label: string;
  badge?: ReactNode;
  cells: readonly SequenceCell[];
};
export function IllustrativeStateSequence({
  rows,
  steps,
  active,
  portrait,
  ink,
  muted,
  panel,
  fontFamily,
  readable = false,
  largeBadge = false,
  geometry,
}: {
  rows: readonly SequenceRow[];
  steps: readonly string[];
  active: number;
  portrait: boolean;
  ink: string;
  muted: string;
  panel: string;
  fontFamily: string;
  readable?: boolean;
  largeBadge?: boolean;
  geometry?: { x: number; y: number; w: number; rowH: number; labelW: number };
}) {
  const { x, y, w, labelW, rowH } = geometry ?? {
    x: 56,
    y: 266,
    w: portrait ? 788 : 1488,
    labelW: portrait ? 245 : 230,
    rowH: portrait ? 175 : 116,
  };
  const sideBadge = !!geometry && !portrait;
  const cw = portrait ? w - labelW - 14 : (w - labelW - 14) / steps.length;
  const label = (
    cx: number,
    cy: number,
    text: string,
    size: number,
    max: number,
    color: string,
  ) => (
    <text
      x={cx}
      y={cy}
      textAnchor="middle"
      fill={color}
      fontFamily={fontFamily}
      fontWeight="600"
      fontSize={Math.min(size, max / Math.max(1, text.length) / 0.6)}
    >
      {text}
    </text>
  );
  return (
    <g data-state-sequence="true">
      {portrait
        ? label(
            x + labelW + cw / 2,
            y + 42,
            active < 0 ? "Before the outcome" : steps[active]!,
            35,
            cw - 22,
            ink,
          )
        : steps.map((step, i) => (
            <g key={step} opacity={i <= active ? 1 : 0.22}>
              {label(
                x + labelW + cw * (i + 0.5),
                y + 42,
                step,
                29,
                cw - 18,
                ink,
              )}
            </g>
          ))}
      {rows.map((row, i) => {
        const cy = y + 85 + i * rowH;
        return (
          <g key={row.id} data-sequence-row={row.id}>
            <rect
              x={x}
              y={cy}
              width={w}
              height={rowH - 10}
              rx="13"
              fill={panel}
              stroke={muted}
              strokeOpacity=".36"
            />
            {row.badge ? (
              <g
                transform={`translate(${sideBadge ? x + 36 : x + labelW / 2} ${sideBadge ? cy + (rowH - 10) / 2 : geometry ? cy + (rowH - 10) / 2 - 42 : cy + (largeBadge ? 32 : 24)})`}
              >
                {row.badge}
              </g>
            ) : null}
            {label(
              x + labelW / 2 + (sideBadge && row.badge ? 32 : 0),
              cy +
                (rowH - 10) / 2 +
                (row.badge && !sideBadge ? (largeBadge ? 35 : 24) : 9),
              row.label,
              geometry ? 36 : 30,
              labelW - (sideBadge && row.badge ? 90 : 24),
              ink,
            )}
            {(portrait ? [active] : steps.map((_, j) => j)).map((j) => {
              const cell = j >= 0 && j <= active ? row.cells[j] : undefined;
              const cx = x + labelW + (portrait ? 0 : j * cw);
              return (
                <g key={j} data-sequence-cell={row.id + ":" + j}>
                  {cell ? (
                    <g>
                      <rect
                        x={cx + 7}
                        y={cy + 12}
                        width={cw - 14}
                        height={rowH - 34}
                        rx="10"
                        fill={cell.color}
                        fillOpacity={j === active ? 0.16 : 0.06}
                        stroke={cell.color}
                        strokeWidth={j === active ? 3 : 1.5}
                      />
                      {readable ? (
                        <foreignObject
                          x={cx + 15}
                          y={cy + 18}
                          width={cw - 30}
                          height={rowH - 46}
                          data-state-cell-wrapped="true"
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              textAlign: "center",
                              fontFamily,
                              fontWeight: 600,
                              color: cell.color,
                              height: "100%",
                              lineHeight: 1.15,
                              fontSize: fitText(
                                cell.text,
                                cw - 40,
                                rowH - 50,
                                geometry ? 44 : 36,
                                1.15,
                              ),
                              overflowWrap: "anywhere",
                            }}
                          >
                            {cell.text}
                          </div>
                        </foreignObject>
                      ) : (
                        label(
                          cx + cw / 2,
                          cy + (rowH - 10) / 2 + 9,
                          cell.text,
                          30,
                          cw - 30,
                          cell.color,
                        )
                      )}
                    </g>
                  ) : (
                    <line
                      x1={cx + 25}
                      x2={cx + cw - 25}
                      y1={cy + (rowH - 10) / 2}
                      y2={cy + (rowH - 10) / 2}
                      stroke={muted}
                      strokeOpacity=".28"
                      strokeDasharray="5 6"
                    />
                  )}
                </g>
              );
            })}
          </g>
        );
      })}
    </g>
  );
}
