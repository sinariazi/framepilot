import { guidedActorScale } from "./guided-presentation.ts";
import type {
  SequenceCell,
  SequenceRow,
} from "./IllustrativeStateSequence.tsx";

// A stable actor stage rather than a table: the board communicates state
// changes, not traffic, topology, or measured resource consumption.
export function MechanismBoardVisual({
  rows,
  opening,
  active,
  progress,
  w,
  h,
  ink,
  accent,
  fontFamily,
  step,
  guided = false,
  actionOnly = false,
}: {
  rows: readonly SequenceRow[];
  opening?: readonly SequenceCell[];
  active: number;
  progress: number;
  w: number;
  h: number;
  ink: string;
  accent: string;
  fontFamily: string;
  step?: string;
  guided?: boolean;
  actionOnly?: boolean;
}) {
  const portrait = w < 1000;
  const top = 215,
    bottom = h - 120,
    margin = 52;
  const slot = portrait
    ? (bottom - top) / rows.length
    : (w - margin * 2) / rows.length;
  const badgeSize = mechanismBadgeSize(w, h, rows.length, guided);
  const label = (
    value: string,
    x: number,
    y: number,
    size: number,
    width: number,
    color: string,
    centered = false,
    opacity = 1,
  ) => (
    <text
      x={x}
      y={y}
      fill={color}
      opacity={opacity}
      fontFamily={fontFamily}
      fontWeight="600"
      textAnchor={centered ? "middle" : "start"}
      fontSize={Math.min(size, width / Math.max(1, value.length) / 0.64)}
    >
      {value}
    </text>
  );
  return (
    <g data-mechanism-board="true">
      {step && !guided && label(step, w / 2, 188, 28, w - 104, accent, true)}
      {rows.map((row, i) => {
        const x = portrait
          ? margin + badgeSize / 2 + 19
          : margin + slot * (i + 0.5);
        const y = portrait
          ? top + slot * (i + 0.5)
          : top + (bottom - top) * 0.42;
        const textX = portrait ? margin + badgeSize + 65 : x;
        const span = portrait ? w - textX - margin : slot - 40;
        const now = active < 0 ? opening?.[i] : row.cells[active];
        const prior =
          active < 0
            ? undefined
            : active === 0
              ? opening?.[i]
              : row.cells[active - 1];
        const changed =
          active >= 0 &&
          !!now &&
          (!prior || now.text !== prior.text || now.color !== prior.color);
        const radius = badgeSize / 2 + (guided ? 15 : 10);
        const statusY = portrait ? y + 12 : y + radius + 58;
        const roleY = portrait ? y - 52 : y - radius - 22;
        return (
          <g
            key={row.id}
            data-board-actor={row.id}
            data-board-x={x}
            data-board-y={y}
          >
            {i > 0 &&
              (portrait ? (
                <line
                  x1={margin}
                  x2={w - margin}
                  y1={top + slot * i}
                  y2={top + slot * i}
                  stroke={ink}
                  opacity=".15"
                />
              ) : (
                <line
                  x1={margin + slot * i}
                  x2={margin + slot * i}
                  y1={top}
                  y2={bottom}
                  stroke={ink}
                  opacity=".15"
                />
              ))}
            <circle
              cx={x}
              cy={y}
              r={radius}
              fill={now?.color ?? ink}
              opacity=".08"
            />
            <circle
              cx={x}
              cy={y}
              r={radius + (changed ? 8 * (1 - progress) : 0)}
              fill="none"
              stroke={now?.color ?? ink}
              strokeWidth={changed ? 4 : 2}
              opacity={changed ? 0.8 - progress * 0.3 : 0.22}
            />
            <g
              transform={`translate(${x} ${y})${guided && changed && !actionOnly ? " scale(" + guidedActorScale(progress) + ")" : ""}`}
            >
              {row.badge}
            </g>
            {label(row.label, textX, roleY, 35, span, ink, !portrait)}
            {now && (
              <g
                data-board-current={now.text}
                data-board-change={String(changed)}
                data-board-opening={String(active < 0)}
              >
                {label(
                  now.text,
                  textX,
                  statusY,
                  56,
                  span,
                  now.color,
                  !portrait,
                )}
                {changed && prior && prior.text !== now.text && (
                  <g data-board-previous={prior.text}>
                    {label(
                      "Was: " + prior.text,
                      textX,
                      statusY + 36,
                      24,
                      span,
                      ink,
                      !portrait,
                      0.7,
                    )}
                  </g>
                )}
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}

export function mechanismBadgeSize(
  w: number,
  h: number,
  count: number,
  guided = false,
) {
  if (guided)
    return w < 1000
      ? Math.min(205, (h - 335) / count - 65)
      : Math.min(180, (h - 335) * 0.36);
  return w < 1000
    ? Math.min(150, (h - 335) / count - 44)
    : Math.min(148, (h - 335) * 0.36);
}
