// Shared relative-time visual primitive. Positions are normalized layout
// fractions, not measured durations or source-supplied frame timings.
export type TimelineRow = {
  label: string;
  positions: readonly number[];
  color: string;
};
export function IllustrativeTimeline({
  x, y, width, rowHeight, rows, ink, muted, fontFamily, reveal = 1,
}: {
  x: number;
  y: number;
  width: number;
  rowHeight: number;
  rows: readonly TimelineRow[];
  ink: string;
  muted: string;
  fontFamily: string;
  reveal?: number;
}) {
  const labelWidth = Math.min(250, width * .27);
  const start = x + labelWidth + 18;
  const span = width - labelWidth - 46;
  return (
    <g data-illustrative-timeline="true" fontFamily={fontFamily}>
      {rows.map((row, i) => {
        const cy = y + i * rowHeight;
        return (
          <g key={row.label} data-timeline-row={row.label}>
            <text x={x} y={cy + 7} fill={ink} fontWeight="600"
              fontSize={Math.min(25, labelWidth / Math.max(1, row.label.length) / .64)}>
              {row.label}
            </text>
            <line x1={start} y1={cy} x2={start + span} y2={cy} stroke={muted} strokeWidth="2" />
            <path d={`M${start+span-10} ${cy-5} L${start+span} ${cy} L${start+span-10} ${cy+5}`}
              fill="none" stroke={muted} strokeWidth="2" />
            {row.positions.map((p, index) => {
              const opacity = Math.max(0, Math.min(1, (reveal - p) * 16 + 1));
              return <g key={index} opacity={opacity} data-timeline-event={index}>
                <line x1={start + span * p} x2={start + span * p}
                  y1={cy-14} y2={cy+14} stroke={row.color} strokeWidth="3" />
                <circle cx={start + span * p} cy={cy} r="8" fill={row.color} />
              </g>;
            })}
          </g>
        );
      })}
    </g>
  );
}
