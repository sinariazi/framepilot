import type { EvidencePanel } from "@framepilot/schemas";

type Stack = Extract<EvidencePanel, { type: "unit-stack-v1" }>;
export function UnitStackVisual({
  panel,
  previous,
  rowCount,
  maxUnits,
  reveal,
  x,
  y,
  width,
  height,
  foreground,
  palette,
  fontFamily,
}: {
  panel: Stack;
  previous?: Stack;
  rowCount: number;
  maxUnits: number;
  reveal: number;
  x: number;
  y: number;
  width: number;
  height: number;
  foreground: string;
  palette: Record<Stack["tone"], string>;
  fontFamily: string;
}) {
  const span = width - 48,
    left = x + 24,
    labelW = span * 0.36;
  const rowH = (height - 62) / Math.max(rowCount, 1);
  const columns = Math.max(1, Math.min(8, maxUnits)),
    tileRows = maxUnits > 8 ? 2 : 1;
  const gap = 6,
    tile = Math.min(
      135,
      (span - labelW - (columns - 1) * gap - 16) / columns,
      (rowH - 3 * gap) / tileRows,
    );
  const label = (
    value: string,
    px: number,
    py: number,
    size: number,
    max: number,
    color: string,
  ) => (
    <text
      x={px}
      y={py}
      fill={color}
      fontFamily={fontFamily}
      fontWeight="600"
      fontSize={Math.min(size, max / Math.max(1, value.length) / 0.64)}
    >
      {value}
    </text>
  );
  const source =
    panel.provenance.kind === "illustrative"
      ? "Illustrative example"
      : "Source: " + panel.provenance.source;
  return (
    <g data-evidence-type="unit-stack-v1">
      {panel.rows.map((row, i) => {
        const ry = y + i * rowH,
          color = palette[row.tone],
          old = previous?.rows[i]?.count ?? 0;
        const center = ry + rowH / 2;
        return (
          <g
            key={row.label}
            data-unit-row={row.label}
            data-unit-count={row.count}
          >
            {label(
              row.label,
              left,
              center - rowH * 0.12,
              Math.min(30, rowH * 0.25),
              labelW - 14,
              foreground,
            )}
            {label(
              String(row.count),
              left,
              center + rowH * 0.35,
              Math.min(82, rowH * 0.44),
              labelW - 14,
              color,
            )}
            {Array.from({ length: row.count }, (_, j) => {
              const opacity =
                j < old
                  ? 1
                  : Math.max(
                      0,
                      Math.min(
                        1,
                        reveal * Math.max(1, row.count - old) - (j - old),
                      ),
                    );
              return (
                <rect
                  key={j}
                  data-unit={j + 1}
                  x={left + labelW + (j % columns) * (tile + gap)}
                  y={
                    center -
                    (tileRows * tile + (tileRows - 1) * gap) / 2 +
                    Math.floor(j / columns) * (tile + gap)
                  }
                  width={tile}
                  height={tile}
                  rx={Math.min(5, tile * 0.12)}
                  fill={color}
                  opacity={opacity}
                />
              );
            })}
            <line
              x1={left}
              x2={left + span}
              y1={ry + rowH - 2}
              y2={ry + rowH - 2}
              stroke={foreground}
              opacity=".2"
            />
          </g>
        );
      })}
      {label(
        "1 tile = " + panel.unit,
        left,
        y + height - 34,
        25,
        span,
        foreground,
      )}
      {label(source, left, y + height - 8, 23, span, foreground)}
    </g>
  );
}
