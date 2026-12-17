import type {
  ObjectDiagramProps, ObjectAnimationPlan, QueueBufferingDetail, Theme, VideoFormat,
} from "@framepilot/schemas";
import { DiagramObjectGlyph } from "./DiagramObjectGlyph.tsx";
import { StandardArchitectureArtwork } from "./StandardArchitectureArtwork.tsx";
import { conceptualFocus } from "./ConceptualArchitectureDiagram.tsx";
import { themeTokens } from "./layout.ts";

type Window = { startFrame: number; endFrame: number };
type Timing = { growth: Window; drain: Window };
const amber = "#F2BB65";
const muted = "#9BAAB5";
const panel = "#19232C";

// Schematic examples, not rates, measured counts or an ordering guarantee.
export function bufferingState(timing: Timing | undefined, frame: number) {
  const progress = (window: Window) =>
    Math.min(1, Math.max(0, (frame - window.startFrame + 1) /
      (window.endFrame - window.startFrame)));
  if (!timing || frame < timing.growth.startFrame)
    return { phase: "baseline", amount: 1 } as const;
  if (frame < timing.drain.startFrame)
    return { phase: "growth", amount: 1 + 4 * progress(timing.growth) } as const;
  return { phase: "drain", amount: 5 - 3 * progress(timing.drain) } as const;
}

export function QueueBufferingVisual({ diagram, detail, theme, format, frame, timing, plan }: {
  diagram: ObjectDiagramProps;
  detail: QueueBufferingDetail;
  theme: Theme;
  format: VideoFormat;
  frame: number;
  timing?: Timing;
  plan?: ObjectAnimationPlan;
}) {
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const portrait = format.height > format.width;
  const width = portrait ? 900 : 1600;
  const height = portrait ? 1320 : 900;
  const state = bufferingState(timing, frame);
  const focus = conceptualFocus(plan, frame);
  const producer = diagram.nodes.find(n => n.id === detail.producerId)!;
  const queue = diagram.nodes.find(n => n.id === detail.queueId)!;
  const consumer = diagram.nodes.find(n => n.id === detail.consumerId)!;
  const layout = portrait
    ? { px: 450, py: 230, qx: 450, qy: 565, cx: 450, cy: 900, actorW: 480, queueW: 630 }
    : { px: 245, py: 410, qx: 800, qy: 410, cx: 1355, cy: 410, actorW: 350, queueW: 540 };
  const { px, py, qx, qy, cx, cy, actorW, queueW } = layout;
  const actorH = 190;
  const queueH = 240;
  const text = (x: number, y: number, label: string, size: number, maxWidth: number, color = foreground) => (
    <text x={x} y={y} fill={color} fontFamily={fontFamily} fontWeight="600"
      textAnchor="middle" fontSize={Math.min(size, maxWidth / Math.max(1, label.length) / .64)}>{label}</text>
  );
  // Exact legacy catalog binding remains visible as a small supporting badge.
  // The main explanatory geometry is original; a queue is not a server icon.
  const badge = (node: typeof producer, x: number, y: number) => {
    const asset = diagram.artworkPresentation?.nodes.find(n => n.nodeId === node.id);
    return asset ? (
      <g transform={`translate(${x} ${y})`} data-architecture-artwork={asset.assetId}>
        <StandardArchitectureArtwork assetId={asset.assetId} kind={node.kind} size={42} />
      </g>
    ) : null;
  };
  const actor = (node: typeof producer, x: number, y: number, role: "producer" | "consumer") => (
    <g transform={`translate(${x} ${y})`} data-buffer-role={role}>
      <rect x={-actorW / 2} y={-actorH / 2} width={actorW} height={actorH} rx="18"
        fill={panel} stroke={accent} strokeOpacity={focus.has(node.id) ? 1 : .65} strokeWidth={focus.has(node.id) ? 5 : 2} />
      {badge(node, -actorW / 2 + 34, -actorH / 2 + 34)}
      {text(0, -50, role.toUpperCase(), 25, actorW - 110, accent)}
      {role === "producer" ? (
        <DiagramObjectGlyph kind="api" x={-43} y={-33} size={86} color={accent} />
      ) : (
        <g fill="none" stroke={accent} strokeWidth="4" strokeLinecap="round">
          <rect x="-58" y="-24" width="116" height="70" rx="8" />
          <path d="M-39 -2h78M-39 19h48" />
          <path d="M-13 46v13M13 46v13M-27 59h54" />
        </g>
      )}
      {text(0, 81, node.label, 31, actorW - 24)}
    </g>
  );
  const route = (from: string, to: string, x1: number, y1: number, x2: number, y2: number, active: boolean) => {
    const angle = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
    const color = active ? accent : muted;
    return (
      <g data-buffer-route={from + ":" + to}>
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={active ? 5 : 3} />
        <path d="M-14 -8 L0 0 L-14 8 Z" fill={color} transform={`translate(${x2} ${y2}) rotate(${angle})`} />
      </g>
    );
  };
  const slot = (queueW - 60) / 5;
  return (
    <div style={{ position: "absolute", inset: 0, background }}>
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "100%" }} role="img"
        aria-label={diagram.title} data-conceptual-composition="queue-buffering-v1">
        {text(width / 2, 55, diagram.title, 46, width - 100)}
        {portrait
          ? route(producer.id, queue.id, px, py + actorH / 2, qx, qy - queueH / 2, state.phase === "growth")
          : route(producer.id, queue.id, px + actorW / 2, py, qx - queueW / 2, qy, state.phase === "growth")}
        {portrait
          ? route(queue.id, consumer.id, qx, qy + queueH / 2, cx, cy - actorH / 2, state.phase === "drain")
          : route(queue.id, consumer.id, qx + queueW / 2, qy, cx - actorW / 2, cy, state.phase === "drain")}
        {actor(producer, px, py, "producer")}
        {actor(consumer, cx, cy, "consumer")}
        <g transform={`translate(${qx} ${qy})`} data-buffer-role="queue" data-buffer-phase={state.phase}>
          <rect x={-queueW / 2} y={-queueH / 2} width={queueW} height={queueH} rx="20"
            fill={panel} stroke={amber} strokeWidth={focus.has(queue.id) ? 5 : 3} />
          {badge(queue, -queueW / 2 + 34, -queueH / 2 + 34)}
          {text(0, -76, queue.label, 34, queueW - 110, amber)}
          {text(0, -36, "PENDING WORK", 24, queueW - 36, muted)}
          {Array.from({ length: 5 }, (_, i) => {
            const x = -queueW / 2 + 30 + i * slot;
            const opacity = Math.max(0, Math.min(1, state.amount - i));
            return (
              <g key={i}>
                <rect x={x} y="-12" width={slot - 9} height="77" rx="8"
                  fill="none" stroke={muted} strokeDasharray="5 5" strokeOpacity=".65" />
                <g opacity={opacity} data-buffer-token={i + 1}>
                  <rect x={x + 5} y="-7" width={slot - 19} height="67" rx="6" fill={amber} />
                  <path d={`M${x + 15} 12h${slot - 39}m-${slot - 39} 16h${slot - 44}`} stroke={background} strokeWidth="3" />
                </g>
              </g>
            );
          })}
          {text(0, 99, state.phase === "growth" ? "Backlog grows" : state.phase === "drain" ? "Backlog can shrink" : "Buffers pending work", 30, queueW - 36, amber)}
        </g>
        {text(width / 2, portrait ? 1110 : 690,
          state.phase === "growth" ? "Arrivals temporarily exceed processing" :
          state.phase === "drain" ? "Consumers can catch up when capacity permits" :
          "Separate arrival and processing rates", 34, width - 100)}
        {text(width / 2, portrait ? 1180 : 760,
          "A queue does not create processing capacity.", 29, width - 100, foreground)}
        {text(width / 2, portrait ? 1240 : 830,
          timing ? "Illustrative workload · not measured rates or queue capacity" : "Draft preview · measured motion pending",
          24, width - 90, muted)}
      </svg>
    </div>
  );
}
