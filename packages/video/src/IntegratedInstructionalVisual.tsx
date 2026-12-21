import type {
  ActorArtwork,
  ExtendedComparisonDetail,
  ObjectDiagramProps,
  Theme,
  VideoFormat,
} from "@framepilot/schemas";
import { ActorArtworkGraphic } from "./ActorArtworkGraphic.tsx";
import { InstructionalPanel } from "./InstructionalPanel.tsx";
import { foregroundArtworkSize } from "./foreground-composition.ts";
import { fitText, themeTokens } from "./layout.ts";
import {
  authoredViewBox,
  type ContentViewport,
} from "./authored-presentation.ts";

type Rect = { x: number; y: number; width: number; height: number };
type Point = { x: number; y: number };
export function integratedLayout(w: number, h: number, foreground = false) {
  const portrait = w < 1000,
    margin = 38,
    top = 118,
    footer = 44,
    gap = 28;
  const span = w - 2 * margin,
    usable = h - top - footer;
  const graph: Rect = portrait
    ? {
        x: margin,
        y: top,
        width: span,
        height: foreground
          ? Math.min(520, usable * 0.52)
          : Math.min(390, usable * 0.4),
      }
    : { x: margin, y: top, width: Math.floor(span * 0.34), height: usable };
  const evidence: Rect = portrait
    ? {
        x: margin,
        y: graph.y + graph.height + gap,
        width: span,
        height: usable - graph.height - gap,
      }
    : {
        x: graph.x + graph.width + gap,
        y: top,
        width: span - graph.width - gap,
        height: usable,
      };
  // Actor slots and the connecting corridor remain stable across phases.
  const region = graph.height - 84;
  const cardW = portrait
    ? Math.min(foreground ? 320 : 265, graph.width * (foreground ? 0.4 : 0.36))
    : graph.width - 30;
  const cardH = portrait
    ? Math.min(foreground ? 300 : 210, region - 15)
    : Math.min(foreground ? 210 : 155, (region - 66) / 2);
  const a: Rect = portrait
    ? {
        x: graph.x + 10,
        y: graph.y + (region - cardH) / 2,
        width: cardW,
        height: cardH,
      }
    : { x: graph.x + 15, y: graph.y + 8, width: cardW, height: cardH };
  const b: Rect = portrait
    ? {
        x: graph.x + graph.width - cardW - 10,
        y: a.y,
        width: cardW,
        height: cardH,
      }
    : { x: a.x, y: graph.y + region - cardH - 8, width: cardW, height: cardH };
  const start: Point = portrait
    ? { x: a.x + a.width, y: a.y + a.height / 2 }
    : { x: a.x + a.width / 2, y: a.y + a.height };
  const end: Point = portrait
    ? { x: b.x, y: b.y + b.height / 2 }
    : { x: b.x + b.width / 2, y: b.y };
  return { portrait, graph, evidence, actors: [a, b] as const, start, end };
}
export function integratedTransferPoint(
  start: Point,
  end: Point,
  progress: number,
) {
  const dx = end.x - start.x,
    dy = end.y - start.y,
    length = Math.hypot(dx, dy);
  const inset = Math.min(20, length * 0.24);
  const t =
    (inset + (length - 2 * inset) * Math.max(0, Math.min(1, progress))) /
    Math.max(1, length);
  return { x: start.x + dx * t, y: start.y + dy * t };
}
export function IntegratedInstructionalVisual({
  diagram,
  detail,
  theme,
  format,
  actorArtwork,
  contentViewport,
  active,
  progress,
}: {
  diagram: ObjectDiagramProps;
  detail: ExtendedComparisonDetail;
  theme: Theme;
  format: VideoFormat;
  actorArtwork: ActorArtwork;
  contentViewport?: ContentViewport;
  active: number;
  progress: number;
}) {
  const { w, h } = authoredViewBox(format, contentViewport);
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const foregroundFraming = detail.framing === "foreground-v1";
  const layout = integratedLayout(w, h, foregroundFraming);
  const open = detail.framing === "open-focus-v1" || foregroundFraming;
  const artworkSize = (r: Rect) =>
    foregroundFraming
      ? foregroundArtworkSize({
          ...r,
          width: r.width * 0.76,
          height: r.height * 0.58,
        })
      : Math.min(r.height * 0.58, r.width * 0.52, layout.portrait ? 126 : 96);
  const artY = (r: Rect) => r.y + r.height * (open ? 0.32 : 0.38);
  const [a, b] = layout.actors;
  // The graph uses the identical phase/edge binding; only the presentation changes.
  const source =
    open && layout.portrait
      ? { x: a.x + a.width / 2 + artworkSize(a) * 0.56 + 10, y: artY(a) }
      : layout.start;
  const destination =
    open && layout.portrait
      ? { x: b.x + b.width / 2 - artworkSize(b) * 0.56 - 10, y: artY(b) }
      : layout.end;
  const phase = detail.phases[active],
    focus = phase?.focus,
    panel = phase?.panels[0];
  const edge = diagram.edges[0]!;
  const forward = diagram.nodes[0]!.id === edge.from;
  const start = forward ? source : destination,
    end = forward ? destination : source;
  const routeActive = !!focus?.transfer;
  const point = integratedTransferPoint(start, end, progress);
  const dx = end.x - start.x,
    dy = end.y - start.y,
    len = Math.hypot(dx, dy);
  const ux = dx / Math.max(1, len),
    uy = dy / Math.max(1, len);
  const tip = { x: end.x - ux * 5, y: end.y - uy * 5 };
  const arrow = `${tip.x},${tip.y} ${tip.x - ux * 15 - uy * 8},${tip.y - uy * 15 + ux * 8} ${tip.x - ux * 15 + uy * 8},${tip.y - uy * 15 - ux * 8}`;
  const allCode = detail.phases.flatMap((p) =>
    p.panels.flatMap((q) => (q.type === "code" ? [q] : [])),
  );
  const slots = Math.max(1, ...allCode.map((p) => p.lines.length));
  const chars = Math.max(
    1,
    ...allCode.flatMap((p) => p.lines.map((l) => l.length)),
  );
  const evidenceH = open
    ? Math.min(
        layout.evidence.height,
        Math.max(foregroundFraming ? 320 : 280, 80 + slots * 76),
      )
    : layout.evidence.height;
  const evidence = {
    ...layout.evidence,
    height: evidenceH,
    y:
      layout.evidence.y +
      (foregroundFraming && layout.portrait
        ? 0
        : (layout.evidence.height - evidenceH) / 2),
  };
  const block = (
    rect: Rect,
    text: string,
    font: number,
    color = foreground,
    weight = 600,
  ) => (
    <foreignObject {...rect}>
      <div
        style={{
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
          fontFamily,
          fontWeight: weight,
          fontSize: fitText(text, rect.width, rect.height, font, 1.15),
          lineHeight: 1.15,
          color,
          overflowWrap: "anywhere",
        }}
      >
        {text}
      </div>
    </foreignObject>
  );
  const note = phase?.note;
  const visibleNote =
    note &&
    note !== phase.summary &&
    (panel?.type !== "statement" || note !== panel.body);
  return (
    <div style={{ position: "absolute", inset: 0, background }}>
      <svg
        role="img"
        aria-label={diagram.title}
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: "100%", height: "100%" }}
        data-conceptual-composition="comparison-v2"
        data-integrated-stage={active}
      >
        {block(
          { x: 38, y: 6, width: w - 76, height: 57 },
          diagram.title,
          54,
          foreground,
          700,
        )}
        {block(
          { x: 38, y: 65, width: w - 76, height: 45 },
          phase?.summary ?? detail.intro,
          40,
          accent,
        )}
        <g
          data-integrated-graph="true"
          data-integrated-framing={detail.framing}
        >
          <line
            x1={start.x}
            y1={start.y}
            x2={end.x}
            y2={end.y}
            stroke={routeActive ? accent : foreground}
            strokeOpacity={routeActive ? 1 : 0.45}
            strokeWidth={4}
          />
          <polygon
            points={arrow}
            fill={routeActive ? accent : foreground}
            opacity={routeActive ? 1 : 0.65}
          />
          {diagram.nodes.map((node, i) => {
            const r = layout.actors[i]!,
              selected = focus?.actorId === node.id;
            const art = actorArtwork.nodes.find((n) => n.nodeId === node.id);
            if (!art) throw Error("Missing integrated actor artwork");
            const size = artworkSize(r);
            const scale =
              open && selected && detail.motion !== "action-only-v1"
                ? 1 + 0.1 * Math.sin(Math.PI * progress) ** 2
                : 1;
            return (
              <g
                key={node.id}
                data-integrated-actor={node.id}
                data-focused={selected ? "true" : undefined}
              >
                {!open && (
                  <rect
                    {...r}
                    rx={18}
                    fill={background}
                    stroke={selected ? accent : foreground}
                    strokeOpacity={selected ? 1 : 0.34}
                    strokeWidth={selected ? 4 : 2}
                  />
                )}
                <g
                  data-integrated-art-scale={
                    open ? scale.toFixed(5) : undefined
                  }
                  transform={`translate(${r.x + r.width / 2} ${artY(r)})${open ? ` scale(${scale})` : ""}`}
                >
                  <ActorArtworkGraphic
                    selection={art}
                    size={size}
                    theme={theme}
                  />
                </g>
                {block(
                  {
                    x: r.x + 8,
                    y: r.y + r.height * 0.68,
                    width: r.width - 16,
                    height: r.height * 0.28,
                  },
                  node.label,
                  layout.portrait ? 34 : 32,
                  selected ? accent : foreground,
                  700,
                )}
              </g>
            );
          })}
          {routeActive && (
            <circle
              data-integrated-transfer={`${edge.from}:${edge.to}`}
              cx={point.x}
              cy={point.y}
              r={13}
              fill={accent}
              stroke={background}
              strokeWidth={3}
            />
          )}
          {visibleNote &&
            block(
              {
                x: layout.graph.x + 10,
                y: layout.graph.y + layout.graph.height - 78,
                width: layout.graph.width - 20,
                height: 72,
              },
              note,
              layout.portrait ? 34 : 30,
              foreground,
            )}
        </g>
        {panel && (panel.type === "code" || panel.type === "statement") ? (
          <InstructionalPanel
            panel={panel}
            {...evidence}
            foreground={foreground}
            background={background}
            accent={accent}
            fontFamily={fontFamily}
            lineSlots={slots}
            compactChars={chars}
          />
        ) : null}
        {block(
          { x: 38, y: h - 39, width: w - 76, height: 32 },
          panel?.type === "code"
            ? "Illustrative code · not executed"
            : phase
              ? "Illustrative concept"
              : "Draft preview · measured motion pending",
          22,
          foreground,
        )}
      </svg>
    </div>
  );
}
