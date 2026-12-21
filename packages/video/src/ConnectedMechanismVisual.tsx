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

type Bounds = { left: number; top: number; right: number; bottom: number };
type Point = { x: number; y: number };

// Geometry is owned by the renderer. The same stable stage is used by preview,
// standard export and independent scene renders. Titles, notes and captions
// are outside the transformed group.
export function adaptiveMechanismGeometry(w: number, h: number, count: number) {
  const portrait = w < 1000;
  const safe = { left: 40, top: 180, right: w - 40, bottom: h - 126 };
  const middleY = (safe.top + safe.bottom) / 2;
  const middleX = w / 2;
  const spacing = portrait
    ? Math.min(
        count === 2 ? 420 : 305,
        (safe.bottom - safe.top - 220) / (count - 1),
      )
    : Math.min(count === 2 ? 660 : 480, (w - 440) / (count - 1));
  const span = portrait ? w * 0.49 : Math.min(390, spacing - 62);
  const iconX = w * 0.245;
  const textX = w * 0.38;
  const slots = Array.from({ length: count }, (_, i) => {
    const offset = (i - (count - 1) / 2) * spacing;
    const x = portrait ? iconX : middleX + offset;
    const y = portrait ? middleY + offset : middleY - 103;
    return { x, y, textX: portrait ? textX : x, span };
  });
  const first = slots[0]!,
    last = slots[count - 1]!;
  // Conservative envelope includes peak artwork scale, full label width,
  // occupancy cells and the intervening gate labels.
  const bounds = portrait
    ? {
        left: iconX - 100,
        right: textX + span,
        top: first.y - 100,
        bottom: last.y + 100,
      }
    : {
        left: first.x - Math.max(100, span / 2),
        right: last.x + Math.max(100, span / 2),
        top: first.y - 100,
        bottom: first.y + 232,
      };
  return { portrait, safe, bounds, slots };
}

export function fittedMechanismCamera(
  bounds: Bounds,
  safe: Bounds,
  target: Point | undefined,
  progress: number,
) {
  if (!target || progress <= 0 || progress >= 1)
    return { scale: 1, x: 0, y: 0 };
  const pulse = Math.sin(Math.PI * progress) ** 2;
  const fit = Math.max(
    1,
    Math.min(
      1.16,
      (safe.right - safe.left) / (bounds.right - bounds.left),
      (safe.bottom - safe.top) / (bounds.bottom - bounds.top),
    ),
  );
  const scale = 1 + (fit - 1) * pulse;
  const clamp = (v: number, min: number, max: number) =>
    Math.min(max, Math.max(min, v));
  const desiredX =
    (1 - scale) * target.x +
    pulse * 0.12 * ((safe.left + safe.right) / 2 - target.x);
  const desiredY =
    (1 - scale) * target.y +
    pulse * 0.12 * ((safe.top + safe.bottom) / 2 - target.y);
  return {
    scale,
    x: clamp(
      desiredX,
      safe.left - scale * bounds.left,
      safe.right - scale * bounds.right,
    ),
    y: clamp(
      desiredY,
      safe.top - scale * bounds.top,
      safe.bottom - scale * bounds.bottom,
    ),
  };
}

export function ConnectedMechanismVisual({
  rows,
  opening,
  mechanism,
  actionOnly = false,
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
  actionOnly?: boolean;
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
  const adaptive =
    mechanism.composition?.layout === "adaptive-open"
      ? adaptiveMechanismGeometry(w, h, rows.length)
      : undefined;
  const open = !!mechanism.composition;
  const cameraIds =
    !actionOnly && moving && mechanism.composition?.layout === "adaptive-open"
      ? mechanism.composition.camera[active]
      : null;
  const targets =
    adaptive && cameraIds
      ? adaptive.slots.filter((_, i) => cameraIds.includes(rows[i]!.id))
      : [];
  const target = targets.length
    ? {
        x:
          targets.reduce(
            (sum, slot) =>
              sum + (portrait ? (slot.x + slot.textX) / 2 : slot.x),
            0,
          ) / targets.length,
        y: targets.reduce((sum, slot) => sum + slot.y, 0) / targets.length,
      }
    : undefined;
  const camera = adaptive
    ? fittedMechanismCamera(adaptive.bounds, adaptive.safe, target, progress)
    : undefined;
  // A transient, bounded focus gesture preserves actor and route geometry.
  // It starts and ends at the resting scale and never predicts a future phase.
  const focus = moving ? mechanism.composition?.focus[active] : undefined;
  const pulse = actionOnly
    ? 0
    : Math.sin(Math.PI * Math.max(0, Math.min(1, progress)));
  return (
    <g
      data-connected-mechanism="v1"
      data-mechanism-composition={mechanism.composition?.layout}
      data-camera-scale={camera?.scale.toFixed(5)}
      data-camera-target={cameraIds?.join(":")}
      transform={
        camera
          ? `translate(${camera.x} ${camera.y}) scale(${camera.scale})`
          : undefined
      }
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
        const slotA = adaptive?.slots[i],
          slotB = adaptive?.slots[i + 1];
        const x = slotA
          ? slotA.x + (portrait ? 0 : 100)
          : open
            ? portrait
              ? a.x + 98
              : a.x + a.w / 2 + 78
            : portrait
              ? a.x + a.w / 2
              : a.x + a.w;
        const y = slotA
          ? slotA.y + (portrait ? 100 : 0)
          : open
            ? portrait
              ? a.y + a.h / 2 + 88
              : a.y + 64
            : portrait
              ? a.y + a.h
              : a.y + a.h / 2;
        const length = slotB
          ? portrait
            ? slotB.y - 100 - y
            : slotB.x - 100 - x
          : open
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
              adaptive ? 29 : 25,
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
        const slot = adaptive?.slots[i];
        const iconX = slot?.x ?? (portrait ? r.x + 98 : r.x + r.w / 2);
        const iconY = slot?.y ?? (portrait ? r.y + r.h / 2 : r.y + 64);
        const tx = slot?.textX ?? (portrait ? r.x + 195 : iconX);
        const ty = slot
          ? slot.y + (portrait ? (occ ? -48 : -18) : 124)
          : portrait
            ? r.y + (occ ? 45 : r.h / 2 - 20)
            : r.y + (open ? 164 : 140);
        const focused = open && focus === row.id;
        const scale = slot
          ? 1.5 + (focused ? 0.1 * pulse : 0)
          : open
            ? (portrait ? 1.3 : 1.1) + (focused ? 0.13 * pulse : 0)
            : 1;
        const span = slot?.span ?? (portrait ? r.w - 220 : r.w - 32);
        const unitsW = Math.min(span, 264);
        const ux = portrait ? tx : tx - unitsW / 2;
        const unit = occ ? unitsW / occ.capacity : 0;
        return (
          <g
            key={row.id}
            data-board-actor={row.id}
            data-board-x={slot?.x ?? r.x}
            data-board-y={slot?.y ?? r.y}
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
