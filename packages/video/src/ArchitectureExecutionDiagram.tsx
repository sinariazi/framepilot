import { BrandCaption } from "./BrandComposition.tsx";
import { activeCaption } from "./CaptionLayer.tsx";
import type { compileExecutionPreview } from "./ChannelExecutionStage.tsx";
import { DiagramObjectGlyph } from "./DiagramObjectGlyph.tsx";
import { StandardArchitectureArtwork } from "./StandardArchitectureArtwork.tsx";
import { subtitleLayout, themeTokens } from "./layout.ts";
import type { CaptionMode } from "./contracts.ts";

type Preview = ReturnType<typeof compileExecutionPreview>;
type Resolved = Omit<Preview, "profile"> & {
  profile: Pick<Preview["profile"], "theme" | "captions">;
};
type Current = ReturnType<Resolved["compiled"]["at"]>;
type Point = { x: number; y: number };
const glyph = {
  client: "browser",
  service: "server",
  dependency: "server",
  queue: "queue",
  worker: "server",
} as const;

// Presentation only. All positions are computed from the validated topology,
// including hidden participants. No playback history, model coordinates or
// alternative execution state machine.
export function architectureExecutionLayout(resolved: Resolved) {
  const { compiled, format, ordered } = resolved;
  const portrait = format.height > format.width;
  const width = portrait ? 900 : 1600;
  const height = portrait ? 1320 : 900;
  const clients = ordered.filter(
    (id) => compiled.graph.actors.find((a) => a.id === id)?.kind === "client",
  );
  const chain = ordered.filter((id) => !clients.includes(id));
  const store = compiled.graph.cacheAside;
  const halfWidth = store ? (portrait ? 176 : 180) : portrait ? 130 : 122;
  const halfHeight = store ? 120 : 109;
  const points = new Map<string, Point>();
  clients.forEach((id, i) => {
    points.set(
      id,
      portrait
        ? { x: clients.length === 1 ? 450 : 225 + i * 450, y: 242 }
        : { x: 190, y: clients.length === 1 ? 388 : 255 + i * 265 },
    );
  });
  chain.forEach((id, i) => {
    points.set(
      id,
      portrait
        ? { x: 450, y: 502 + i * 260 }
        : { x: 190 + (1220 * (i + 1)) / chain.length, y: 388 },
    );
  });
  if (store) {
    const service = compiled.graph.requests[0]!.service;
    clients.forEach((id, i) =>
      points.set(
        id,
        portrait
          ? { x: clients.length === 1 ? 450 : 225 + i * 450, y: 242 }
          : { x: 220, y: clients.length === 1 ? 390 : 230 + i * 320 },
      ),
    );
    points.set(service, portrait ? { x: 450, y: 535 } : { x: 760, y: 390 });
    points.set(
      store.cache,
      portrait ? { x: 225, y: 850 } : { x: 1320, y: 240 },
    );
    points.set(
      store.database,
      portrait ? { x: 675, y: 850 } : { x: 1320, y: 540 },
    );
  }
  function route(from: string, to: string) {
    const a = points.get(from)!;
    const b = points.get(to)!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    const scale =
      1 / Math.max(Math.abs(dx) / halfWidth, Math.abs(dy) / halfHeight);
    const start = { x: a.x + dx * scale, y: a.y + dy * scale };
    const end = { x: b.x - dx * scale, y: b.y - dy * scale };
    // Offset opposing directions to opposite sides of the same stable lane.
    const reverse = compiled.graph.routes.some(
      (r) => r.from === to && r.to === from,
    );
    const offset = reverse ? 19 : 0;
    const control = {
      x: (start.x + end.x) / 2 - (dy / length) * offset,
      y: (start.y + end.y) / 2 + (dx / length) * offset,
    };
    return {
      start,
      end,
      control,
      path: `M${start.x} ${start.y} Q${control.x} ${control.y} ${end.x} ${end.y}`,
      at(t: number): Point {
        const u = 1 - t;
        return {
          x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
          y: u * u * start.y + 2 * u * t * control.y + t * t * end.y,
        };
      },
    };
  }
  return { portrait, width, height, points, halfWidth, halfHeight, route };
}
function stateColor(state: string, accent: string) {
  if (
    ["acknowledged", "succeeded", "completed", "hit", "filled"].includes(state)
  )
    return "#68D6A3";
  if (["failed", "timed-out"].includes(state)) return "#F17880";
  if (["pending", "waiting", "queued", "miss"].includes(state))
    return "#F4BE72";
  return accent;
}

export function ArchitectureExecutionDiagram({
  resolved,
  current,
  frame,
  captionMode,
}: {
  resolved: Resolved;
  current: Current;
  frame: number;
  captionMode: CaptionMode;
}) {
  const { profile, compiled, format } = resolved;
  const { background, foreground, accent, fontFamily } = themeTokens(
    profile.theme,
  );
  const layout = architectureExecutionLayout(resolved);
  const { width, height, portrait, points, halfWidth } = layout;
  const visible = new Set(current.visibleActors);
  const active = new Set(current.activeOperations);
  const focused = new Set([
    ...current.transfers.flatMap((t) => [t.from, t.to]),
    ...compiled.graph.operations
      .filter((op) => active.has(op.id))
      .map((op) => op.actor),
  ]);
  const cue =
    captionMode === "burned-in"
      ? activeCaption(compiled.source.captions, frame, format.fps)
      : undefined;
  const text = (
    x: number,
    y: number,
    value: string,
    size: number,
    color = foreground,
    anchor: "start" | "middle" = "middle",
    maxWidth = 240,
    mono = false,
  ) => (
    <text
      x={x}
      y={y}
      fill={color}
      fontSize={Math.min(
        size,
        maxWidth / Math.max(1, value.length) / (mono ? 0.64 : 0.68),
      )}
      textAnchor={anchor}
      fontWeight="600"
      fontFamily={mono ? "Menlo, Consolas, monospace" : fontFamily}
    >
      {value}
    </text>
  );
  const code = compiled.graph.operations.filter(
    (op) => active.has(op.id) && visible.has(op.actor),
  );
  const codeY = portrait ? 1145 : 710;
  const codeColumn = code.length === 1 ? width - 100 : (width - 100) / 2;
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background,
        color: foreground,
        fontFamily,
      }}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={compiled.plan.title}
        data-execution-composition="architecture-v1"
        style={{
          width: "100%",
          height:
            captionMode === "burned-in" ? subtitleLayout(format).top : "100%",
          display: "block",
        }}
      >
        {text(
          50,
          42,
          profile.theme.name.toUpperCase(),
          18,
          accent,
          "start",
          width - 100,
        )}
        {text(
          50,
          92,
          compiled.plan.title,
          44,
          foreground,
          "start",
          width - 100,
        )}
        {compiled.graph.routes.map((r) => {
          if (!visible.has(r.from) || !visible.has(r.to)) return null;
          const lane = layout.route(r.from, r.to);
          const moving = current.transfers.some(
            (t) => t.from === r.from && t.to === r.to,
          );
          const color = moving ? accent : "#648198";
          const angle =
            (Math.atan2(
              lane.end.y - lane.control.y,
              lane.end.x - lane.control.x,
            ) *
              180) /
            Math.PI;
          return (
            <g
              key={r.from + ":" + r.to}
              data-execution-route={r.from + ":" + r.to}
            >
              <path
                d={lane.path}
                stroke={color}
                strokeWidth={moving ? 5 : 2}
                fill="none"
                strokeOpacity={moving ? 1 : 0.55}
              />
              <path
                d="M-10 -6 L0 0 L-10 6"
                transform={`translate(${lane.end.x} ${lane.end.y}) rotate(${angle})`}
                stroke={color}
                strokeWidth="2.5"
                fill="none"
              />
            </g>
          );
        })}
        {compiled.graph.actors.map((a) => {
          if (!visible.has(a.id)) return null;
          const p = points.get(a.id)!;
          const standard = compiled.artwork?.nodes.find(
            (n) => n.nodeId === a.id,
          );
          const items = current.items.filter((r) =>
            a.kind === "client"
              ? r.clientActor === a.id && r.client !== "idle"
              : a.kind === "service"
                ? r.service === a.id &&
                  (r.mode === "sync"
                    ? [
                        "accepted",
                        "calling",
                        "waiting",
                        "completed",
                        "failed",
                      ].includes(r.work)
                    : r.work === "accepted")
                : a.kind === "queue"
                  ? r.queue === a.id && r.work === "queued"
                  : a.kind === "worker"
                    ? r.target === a.id &&
                      ["running", "completed", "failed"].includes(r.work)
                    : r.target === a.id &&
                      ["calling", "waiting", "completed", "failed"].includes(
                        r.work,
                      ),
          );
          const isQueue = a.kind === "queue";
          const isCache = current.dataStore?.cache === a.id;
          const isDatabase = current.dataStore?.database === a.id;
          const records =
            current.dataStore?.records.filter(
              (r) =>
                isDatabase ||
                (isCache && current.dataStore!.cachedKeys.includes(r.key)),
            ) ?? [];
          const isStore = isCache || isDatabase;
          const iconKind = isDatabase ? "database" : glyph[a.kind];
          const iconSize = current.dataStore ? 108 : 88;
          const slotWidth = halfWidth - 14;
          return (
            <g
              key={a.id}
              transform={`translate(${p.x} ${p.y})`}
              data-execution-actor={a.id}
              data-execution-position={p.x + ":" + p.y}
            >
              {text(
                0,
                current.dataStore ? -107 : -89,
                isQueue
                  ? a.label + " · " + items.length + " available"
                  : a.label,
                current.dataStore ? 34 : 30,
                foreground,
                "middle",
                halfWidth * 2,
              )}
              {focused.has(a.id) ? (
                <circle
                  cy="-38"
                  r={current.dataStore ? 64 : 55}
                  stroke={accent}
                  strokeWidth="2"
                  fill={accent}
                  fillOpacity=".08"
                />
              ) : null}
              {standard ? (
                <g
                  transform="translate(0 -38)"
                  data-architecture-artwork={standard.assetId}
                >
                  <StandardArchitectureArtwork
                    assetId={standard.assetId}
                    kind={iconKind}
                    size={iconSize}
                  />
                </g>
              ) : (
                <DiagramObjectGlyph
                  kind={iconKind}
                  x={-iconSize / 2}
                  y={-38 - iconSize / 2}
                  size={iconSize}
                  color={foreground}
                />
              )}
              {isQueue ? (
                <g
                  data-execution-queue-contents={a.id}
                  data-queue-occupancy={items.length}
                >
                  <rect
                    x={-halfWidth + 3}
                    y="14"
                    width={2 * halfWidth - 6}
                    height="87"
                    rx="8"
                    fill={accent}
                    fillOpacity=".04"
                    stroke={accent}
                    strokeOpacity=".65"
                    strokeWidth="2"
                  />
                  {[0, 1, 2, 3].map((i) => (
                    <rect
                      key={i}
                      x={-halfWidth + 9 + (i % 2) * halfWidth}
                      y={20 + Math.floor(i / 2) * 39}
                      width={slotWidth}
                      height="34"
                      rx="4"
                      fill="none"
                      stroke="#648198"
                      strokeOpacity=".5"
                      strokeDasharray="4 4"
                    />
                  ))}
                </g>
              ) : null}
              {isStore ? (
                <g
                  data-execution-store={isCache ? "cache" : "database"}
                  data-record-count={records.length}
                >
                  <rect
                    x={-halfWidth + 3}
                    y="25"
                    width={2 * halfWidth - 6}
                    height="88"
                    rx="8"
                    fill={accent}
                    fillOpacity=".06"
                    stroke={accent}
                    strokeOpacity=".7"
                    strokeWidth="2"
                  />
                  {records.map((record, i) => {
                    const x = -halfWidth + 9 + (i % 2) * halfWidth;
                    const y = 30 + Math.floor(i / 2) * 40;
                    return (
                      <g key={record.key} data-execution-record={record.key}>
                        <rect
                          x={x}
                          y={y}
                          width={slotWidth}
                          height="36"
                          rx="4"
                          fill={background}
                          stroke={accent}
                        />
                        {text(
                          x + slotWidth / 2,
                          y + 14,
                          record.key,
                          20,
                          foreground,
                          "middle",
                          slotWidth - 8,
                        )}
                        {text(
                          x + slotWidth / 2,
                          y + 28,
                          record.value,
                          19,
                          accent,
                          "middle",
                          slotWidth - 8,
                        )}
                      </g>
                    );
                  })}
                  {records.length === 0
                    ? text(
                        0,
                        62,
                        "Empty cache",
                        25,
                        "#97A9BB",
                        "middle",
                        halfWidth * 2 - 20,
                      )
                    : null}
                </g>
              ) : null}
              {!isStore
                ? items.map((r, i) => {
                    const state =
                      a.kind === "client" ? r.client : (r.cacheStep ?? r.work);
                    const x = -halfWidth + 9 + (i % 2) * halfWidth;
                    const y =
                      (current.dataStore ? 30 : 20) + Math.floor(i / 2) * 39;
                    const color = stateColor(state, accent);
                    return (
                      <g
                        key={r.id}
                        data-execution-item={r.id}
                        data-execution-state={state}
                      >
                        <rect
                          x={x}
                          y={y}
                          width={slotWidth}
                          height="34"
                          rx="4"
                          fill={background}
                          stroke={color}
                          strokeWidth="1.5"
                        />
                        {text(
                          x + slotWidth / 2,
                          y + 13,
                          r.label,
                          18,
                          foreground,
                          "middle",
                          slotWidth - 6,
                        )}
                        {text(
                          x + slotWidth / 2,
                          y + 27,
                          state.replaceAll("-", " "),
                          17,
                          color,
                          "middle",
                          slotWidth - 6,
                        )}
                      </g>
                    );
                  })
                : null}
              {items.length === 0 && !isQueue && !isStore
                ? text(
                    0,
                    42,
                    a.kind === "client" ? "Ready" : "No active work",
                    18,
                    "#97A9BB",
                  )
                : null}
            </g>
          );
        })}
        {current.transfers.map((t, i) => {
          const p = layout.route(t.from, t.to).at(t.progress);
          const control =
            t.action === "cache-lookup"
              ? "GET"
              : t.action === "cache-hit"
                ? "HIT"
                : t.action === "cache-miss"
                  ? "MISS"
                  : t.action === "database-result"
                    ? "DATA"
                    : t.action === "cache-fill"
                      ? "SET"
                      : t.action === "acknowledge"
                        ? "ACK"
                        : t.action === "request-work"
                          ? "POLL"
                          : t.action === "reply"
                            ? "REPLY"
                            : t.action === "fail-request"
                              ? "FAIL"
                              : null;
          const color =
            control === "FAIL"
              ? "#F17880"
              : control === "ACK" || control === "REPLY"
                ? "#68D6A3"
                : accent;
          return (
            <g
              key={t.request + ":" + t.action + ":" + i}
              transform={`translate(${p.x} ${p.y})`}
              data-execution-transfer={t.action}
            >
              <rect
                x={control ? -24 : -13}
                y="-10"
                width={control ? 48 : 26}
                height="20"
                rx="4"
                stroke={color}
                strokeWidth="2"
                fill={background}
              />
              {control ? (
                text(0, 4, control, 12, color, "middle", 44, true)
              ) : (
                <path d="M-7 -3 h14 m-14 6 h9" stroke={color} strokeWidth="2" />
              )}
            </g>
          );
        })}
        {code.length > 0 ? (
          <g data-trace-code="true">
            {text(50, codeY, "ACTIVE PSEUDOCODE", 17, "#97A9BB", "start")}
            {code.map((op, i) => {
              const x = 50 + (i % 2) * codeColumn;
              const y = codeY + 27 + Math.floor(i / 2) * 30;
              return (
                <g
                  key={op.id}
                  data-execution-operation={op.id}
                  data-line-active="true"
                >
                  <path
                    d={`M${x} ${y - 14} v18`}
                    stroke={accent}
                    strokeWidth="3"
                  />
                  {text(
                    x + 10,
                    y,
                    op.text,
                    25,
                    foreground,
                    "start",
                    codeColumn - 24,
                    true,
                  )}
                </g>
              );
            })}
          </g>
        ) : null}
        {text(
          50,
          height - 20,
          "Illustrative execution — not production telemetry.",
          17,
          "#97A9BB",
          "start",
          width - 100,
        )}
      </svg>
      {cue ? (
        <BrandCaption
          text={cue.text}
          format={format}
          theme={profile.theme}
          style={profile.captions}
        />
      ) : null}
    </div>
  );
}
