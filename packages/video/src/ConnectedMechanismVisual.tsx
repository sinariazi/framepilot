import type { MechanismDetail } from "@framepilot/schemas";
import type {
  SequenceCell,
  SequenceRow,
} from "./IllustrativeStateSequence.tsx";

// The board owns geometry; authored data supplies only identities and phases.
export function connectedGeometry(w: number, h: number, count: number) {
  const portrait = w < 1000;
  const top = 215,
    bottom = h - 120,
    margin = 52;
  const gap = portrait ? 112 : 126;
  const cardW = portrait
    ? w - 2 * margin
    : (w - 2 * margin - gap * (count - 1)) / count;
  const cardH = portrait
    ? (bottom - top - gap * (count - 1)) / count
    : Math.min(280, bottom - top);
  const cards = Array.from({ length: count }, (_, i) => ({
    x: portrait ? margin : margin + i * (cardW + gap),
    y: portrait ? top + i * (cardH + gap) : top + (bottom - top - cardH) / 2,
    w: cardW,
    h: cardH,
  }));
  return { portrait, cards, gap };
}

export function ConnectedMechanismVisual({
  rows,
  opening,
  mechanism,
  active,
  progress,
  moving,
  w,
  h,
  ink,
  accent,
  fontFamily,
  palette,
}: {
  rows: readonly SequenceRow[];
  opening?: readonly SequenceCell[];
  mechanism: MechanismDetail;
  active: number;
  progress: number;
  moving: boolean;
  w: number;
  h: number;
  ink: string;
  accent: string;
  fontFamily: string;
  palette: { pending: string; success: string; failure: string };
}) {
  const { portrait, cards } = connectedGeometry(w, h, rows.length);
  const label = (
    value: string,
    x: number,
    y: number,
    size: number,
    width: number,
    fill: string,
    centered = false,
  ) => (
    <text
      x={x}
      y={y}
      fill={fill}
      fontFamily={fontFamily}
      fontWeight="600"
      textAnchor={centered ? "middle" : "start"}
      fontSize={Math.min(size, width / Math.max(1, value.length) / 0.62)}
    >
      {value}
    </text>
  );
  const open = mechanism.composition?.layout === "open";
  // A transient, bounded focus gesture preserves actor and route geometry.
  // It starts and ends at the resting scale and never predicts a future phase.
  const focus = moving ? mechanism.composition?.focus[active] : undefined;
  const pulse = Math.sin(Math.PI * Math.max(0, Math.min(1, progress)));
  return (
    <g
      data-connected-mechanism="v1"
      data-mechanism-composition={open ? "open" : undefined}
    >
      {mechanism.links.map((link, i) => {
        const phase = link.phases[active];
        const mode = phase?.mode ?? link.openingMode ?? "idle";
        const color =
          mode === "blocked"
            ? palette.failure
            : mode === "trial"
              ? palette.pending
              : mode === "pass"
                ? accent
                : ink;
        const a = cards[i]!,
          b = cards[i + 1]!;
        // Borderless layouts attach the corridor to the visible actor artwork,
        // not to the invisible edge of the former card.
        const x = open
          ? portrait
            ? a.x + 98
            : a.x + a.w / 2 + 78
          : portrait
            ? a.x + a.w / 2
            : a.x + a.w;
        const y = open
          ? portrait
            ? a.y + a.h / 2 + 88
            : a.y + 64
          : portrait
            ? a.y + a.h
            : a.y + a.h / 2;
        const length = open
          ? portrait
            ? b.y + b.h / 2 - 88 - y
            : b.x + b.w / 2 - 78 - x
          : portrait
            ? b.y - y
            : b.x - x;
        const gate = length / 2;
        const transform = `translate(${x} ${y}) rotate(${portrait ? 90 : 0})`;
        const count = moving ? (phase?.packets ?? 0) : 0;
        return (
          <g
            key={link.from}
            data-mechanism-link={link.from + ":" + link.to}
            data-link-mode={mode}
            data-link-length={open ? length : undefined}
          >
            <g transform={transform}>
              <line
                x1={0}
                x2={length}
                y1={0}
                y2={0}
                stroke={color}
                strokeWidth={4}
                opacity={mode === "idle" ? 0.22 : 0.8}
                strokeDasharray={
                  mode === "idle" || mode === "blocked" ? "8 7" : undefined
                }
              />
              <path
                d={`M${length - 12} -7 L${length - 2} 0 L${length - 12} 7`}
                stroke={color}
                fill="none"
                strokeWidth={3}
                opacity={mode === "blocked" || mode === "idle" ? 0.24 : 0.8}
              />
              {mode === "blocked" && (
                <g data-gate="blocked">
                  <line
                    x1={gate}
                    x2={gate}
                    y1={-25}
                    y2={25}
                    stroke={palette.failure}
                    strokeWidth={7}
                    strokeLinecap="round"
                  />
                  <path
                    d={`M${gate + 12} -10 L${gate + 30} 10 M${gate + 12} 10 L${gate + 30} -10`}
                    stroke={palette.failure}
                    strokeWidth={3}
                  />
                </g>
              )}
              {mode === "trial" && (
                <g data-gate="trial">
                  <path
                    d={`M${gate - 8} -23 V-11 M${gate - 8} 11 V23 M${gate + 8} -23 V-11 M${gate + 8} 11 V23`}
                    stroke={color}
                    strokeWidth={4}
                  />
                </g>
              )}
              {Array.from({ length: count }, (_, j) => {
                // Packets move only inside this measured phase's corridor. A blocked
                // attempt stops on the caller side, never at the downstream actor.
                const p = progress * count - j;
                const end = mode === "blocked" ? gate - 13 : length - 10;
                return p >= 0 && p <= 1 && (p < 1 || j === count - 1) ? (
                  <circle
                    key={j}
                    data-mechanism-packet={j}
                    data-packet-position={Math.round(10 + (end - 10) * p)}
                    cx={10 + (end - 10) * p}
                    cy={0}
                    r={8}
                    fill={color}
                    stroke={ink}
                    strokeWidth={1.5}
                    opacity={1 - Math.max(0, p - 0.86) * 5}
                  />
                ) : null;
              })}
            </g>
            {label(
              mode === "blocked"
                ? "Blocked"
                : mode === "trial"
                  ? "Trial"
                  : mode === "pass"
                    ? "Allowed"
                    : "Idle",
              portrait ? x + 37 : x + length / 2,
              portrait ? y + length / 2 + 8 : y - 34,
              25,
              portrait ? 220 : length - 6,
              color,
              !portrait,
            )}
          </g>
        );
      })}
      {rows.map((row, i) => {
        const r = cards[i]!;
        const now = active < 0 ? opening?.[i] : row.cells[active];
        const color = now?.color ?? ink;
        const occ = mechanism.occupancy.find((o) => o.nodeId === row.id);
        const used = active < 0 ? occ?.openingUsed : occ?.used[active];
        const iconX = portrait ? r.x + 98 : r.x + r.w / 2;
        const iconY = portrait ? r.y + r.h / 2 : r.y + 64;
        const tx = portrait ? r.x + 195 : iconX;
        const ty = portrait
          ? r.y + (occ ? 45 : r.h / 2 - 20)
          : r.y + (open ? 164 : 140);
        const focused = open && focus === row.id;
        const scale = open
          ? (portrait ? 1.3 : 1.1) + (focused ? 0.13 * pulse : 0)
          : 1;
        const span = portrait ? r.w - 220 : r.w - 32;
        const unitsW = Math.min(span, 264);
        const ux = portrait ? tx : tx - unitsW / 2;
        const unit = occ ? unitsW / occ.capacity : 0;
        return (
          <g
            key={row.id}
            data-board-actor={row.id}
            data-board-x={r.x}
            data-board-y={r.y}
            data-composition-focus={focused ? "true" : undefined}
          >
            {!open && (
              <rect
                x={r.x}
                y={r.y}
                width={r.w}
                height={r.h}
                rx={18}
                stroke={color}
                strokeWidth={2}
                fill={color}
                fillOpacity={0.055}
                strokeOpacity={0.65}
              />
            )}
            <g
              data-artwork-scale={open ? scale.toFixed(3) : undefined}
              transform={`translate(${iconX} ${iconY})${open ? ` scale(${scale})` : ""}`}
            >
              {row.badge}
            </g>
            {label(row.label, tx, ty, 34, span, ink, !portrait)}
            {now && (
              <g data-board-current={now.text}>
                {label(
                  now.text,
                  tx,
                  ty + (open && !portrait ? 39 : 44),
                  43,
                  span,
                  color,
                  !portrait,
                )}
              </g>
            )}
            {occ && used !== undefined && (
              <g
                data-occupancy={row.id}
                data-used={used}
                data-capacity={occ.capacity}
              >
                {label(
                  occ.label + " " + used + "/" + occ.capacity,
                  tx,
                  ty + 76,
                  24,
                  span,
                  ink,
                  !portrait,
                )}
                {Array.from({ length: occ.capacity }, (_, j) => (
                  <rect
                    key={j}
                    x={ux + unit * j}
                    y={ty + 86}
                    width={unit - 5}
                    height={15}
                    rx={3}
                    fill={color}
                    fillOpacity={j < used ? 0.9 : 0.08}
                    stroke={color}
                    strokeOpacity={0.55}
                  />
                ))}
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}
