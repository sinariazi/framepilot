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
  const halfHeight = store ? (portrait ? 132 : 148) : 109;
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
          ? { x: clients.length === 1 ? 450 : 225 + i * 450, y: 265 }
          : { x: 220, y: clients.length === 1 ? 410 : 240 + i * 320 },
      ),
    );
    points.set(service, portrait ? { x: 450, y: 580 } : { x: 760, y: 410 });
    points.set(
      store.cache,
      portrait ? { x: 225, y: 915 } : { x: 1320, y: 250 },
    );
    points.set(
      store.database,
      portrait ? { x: 675, y: 915 } : { x: 1320, y: 570 },
    );
  }
  function route(from: string, to: string) {
    const a = points.get(from)!;
    const b = points.get(to)!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    // Clip two parallel, direction-specific lanes to the actual visible
    // participant rectangle. Opposing directions have separate ports, not
    // arrowheads stacked at the same invisible bounding-box endpoint.
    const reverse = compiled.graph.routes.some(
      (r) => r.from === to && r.to === from,
    );
    const offset = reverse ? 14 : 0;
    const normal = { x: (-dy / length) * offset, y: (dx / length) * offset };
    const boundary = (p: Point, vx: number, vy: number) => {
      const tx =
        vx === 0 ? Infinity : (Math.sign(vx) * halfWidth - normal.x) / vx;
      const ty =
        vy === 0 ? Infinity : (Math.sign(vy) * halfHeight - normal.y) / vy;
      const distance = Math.min(tx, ty);
      return {
        x: p.x + normal.x + vx * distance,
        y: p.y + normal.y + vy * distance,
      };
    };
    const start = boundary(a, dx, dy);
    const end = boundary(b, -dx, -dy);
    const control = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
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
// Labels describe the compiled action in progress, not an outcome that
// has already occurred. State badges still come exclusively from current.
const actionLabel: Record<
  Resolved["compiled"]["events"][number]["action"],
  string
> = {
  send: "Send request",
  accept: "Accept request",
  call: "Call dependency",
  wait: "Wait for result",
  enqueue: "Enqueue message",
  acknowledge: "Return acknowledgement",
  "request-work": "Request work",
  "start-work": "Deliver work",
  process: "Process work",
  complete: "Complete work",
  reply: "Return response",
  "fail-work": "Work failure",
  "fail-request": "Return failure",
  timeout: "Request timeout",
  "cache-lookup": "Check cache",
  "cache-hit": "Cache hit response",
  "cache-miss": "Cache miss response",
  "database-result": "Return database record",
  "cache-fill": "Populate cache",
};
const stateLabel: Record<string, string> = {
  "database-returned": "Data received",
  "database-read": "Reading DB",
  "timed-out": "Timed out",
  "not-started": "Not started",
};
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
  const { width, height, portrait, points, halfWidth, halfHeight } = layout;
  const visible = new Set(current.visibleActors);
  const active = new Set(current.activeOperations);
  const phaseEvents = compiled.events.filter(
    (e) => frame >= e.frame && frame < e.endFrame,
  );
  const focused = new Set([
    ...current.transfers.flatMap((t) => [t.from, t.to]),
    ...compiled.graph.operations
      .filter((op) => active.has(op.id))
      .map((op) => op.actor),
    ...phaseEvents.flatMap((e) => {
      const request = compiled.graph.requests.find((r) => r.id === e.request)!;
      if (e.action === "accept") return [request.service];
      if (e.action === "timeout") return [request.client];
      if (e.action === "wait") return [request.service];
      if (
        e.action === "process" ||
        e.action === "complete" ||
        e.action === "fail-work"
      )
        return [request.mode === "async" ? request.target : request.service];
      return [];
    }),
  ]);
  const phaseText = [
    ...new Set(
      phaseEvents.map((e) => {
        const request = compiled.graph.requests.find(
          (r) => r.id === e.request,
        )!;
        const label =
          e.action === "call" && current.dataStore
            ? "Read database"
            : actionLabel[e.action];
        return request.label + " · " + label;
      }),
    ),
  ].join("   /   ");
  const phaseColor = phaseEvents.some((e) =>
    ["fail-work", "fail-request", "timeout"].includes(e.action),
  )
    ? "#F17880"
    : phaseEvents.some((e) => e.action === "cache-miss")
      ? "#F4BE72"
      : phaseEvents.some((e) => e.action === "cache-hit")
        ? "#68D6A3"
        : accent;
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
  const panelTop = portrait ? (current.dataStore ? 1108 : 1150) : 740;
  const codeY = panelTop + 49;
  const columns =
    code.length <= 1 ? 1 : code.length <= 4 ? 2 : portrait ? 3 : 4;
  const codeColumn = (width - 136) / columns;
  const rowGap = Math.max(
    16,
    Math.min(
      28,
      (height - 48 - codeY - 20) /
        Math.max(1, Math.ceil(code.length / columns) - 1),
    ),
  );
  const operationSize = Math.min(26, Math.max(16, rowGap - 2));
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
          const transfer = current.transfers.find(
            (t) => t.from === r.from && t.to === r.to,
          );
          const color = moving
            ? transfer?.action === "cache-hit"
              ? "#68D6A3"
              : transfer?.action === "cache-miss"
                ? "#F4BE72"
                : transfer?.action === "fail-request"
                  ? "#F17880"
                  : accent
            : "#97A9BB";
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
                strokeWidth={moving ? 5.5 : 2.6}
                fill="none"
                strokeOpacity={moving ? 1 : 0.62}
                strokeLinecap="round"
              />
              <path
                d="M-13 -8 L0 0 L-13 8 Z"
                transform={`translate(${lane.end.x} ${lane.end.y}) rotate(${angle})`}
                stroke={color}
                strokeWidth="1.5"
                fill={color}
                opacity={moving ? 1 : 0.72}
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
          const iconSize = current.dataStore ? (portrait ? 112 : 120) : 94;
          const iconY = current.dataStore ? -20 : -33;
          const slotWidth = halfWidth - 14;
          const emphasis = focused.has(a.id);
          const role = isCache
            ? "CACHE STORAGE"
            : isDatabase
              ? "PRIMARY STORE"
              : a.kind === "client"
                ? "REQUESTER"
                : a.kind === "service"
                  ? "APPLICATION"
                  : a.kind.toUpperCase();
          const roleColor = isCache
            ? "#68D6A3"
            : isDatabase
              ? "#82C8F6"
              : accent;
          return (
            <g
              key={a.id}
              transform={`translate(${p.x} ${p.y})`}
              data-execution-actor={a.id}
              data-execution-position={p.x + ":" + p.y}
              data-execution-focus={emphasis ? "active" : "idle"}
              data-execution-role={
                isCache ? "cache" : isDatabase ? "database" : a.kind
              }
            >
              <rect
                data-execution-participant-boundary="true"
                x={-halfWidth}
                y={-halfHeight}
                width={2 * halfWidth}
                height={2 * halfHeight}
                rx="16"
                fill={emphasis ? phaseColor : foreground}
                fillOpacity={emphasis ? 0.11 : 0.045}
                stroke={emphasis ? phaseColor : "#648198"}
                strokeWidth={emphasis ? 3.5 : 1.6}
                strokeOpacity={emphasis ? 1 : 0.75}
              />
              {text(
                0,
                current.dataStore ? -108 : -83,
                isQueue
                  ? a.label + " · " + items.length + " available"
                  : a.label,
                current.dataStore ? 34 : 29,
                foreground,
                "middle",
                halfWidth * 2 - 18,
              )}
              {current.dataStore
                ? text(
                    0,
                    -85,
                    role,
                    18,
                    roleColor,
                    "middle",
                    halfWidth * 2 - 20,
                  )
                : null}
              {standard ? (
                <g
                  transform={`translate(0 ${iconY})`}
                  opacity={focused.size > 0 && !emphasis ? 0.78 : 1}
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
                  y={iconY - iconSize / 2}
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
                    y="47"
                    width={2 * halfWidth - 6}
                    height="80"
                    rx="8"
                    fill={roleColor}
                    fillOpacity=".06"
                    stroke={roleColor}
                    strokeOpacity=".7"
                    strokeWidth="2"
                  />
                  {records.map((record, i) => {
                    const recordWidth =
                      records.length === 1 ? 2 * halfWidth - 24 : slotWidth;
                    const x =
                      records.length === 1
                        ? -halfWidth + 12
                        : -halfWidth + 9 + (i % 2) * halfWidth;
                    const y = 51 + Math.floor(i / 2) * 36;
                    return (
                      <g key={record.key} data-execution-record={record.key}>
                        <rect
                          x={x}
                          y={y}
                          width={recordWidth}
                          height={records.length === 1 ? 70 : 34}
                          rx="6"
                          fill={background}
                          stroke={roleColor}
                          strokeWidth="1.5"
                        />
                        {text(
                          x + recordWidth / 2,
                          y + (records.length === 1 ? 29 : 14),
                          record.key,
                          records.length === 1 ? 26 : 20,
                          foreground,
                          "middle",
                          recordWidth - 12,
                        )}
                        {text(
                          x + recordWidth / 2,
                          y + (records.length === 1 ? 53 : 28),
                          record.value,
                          records.length === 1 ? 22 : 17,
                          roleColor,
                          "middle",
                          recordWidth - 12,
                        )}
                      </g>
                    );
                  })}
                  {records.length === 0
                    ? text(
                        0,
                        96,
                        "Empty cache",
                        29,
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
                    const itemWidth =
                      !isQueue && items.length === 1
                        ? 2 * halfWidth - 24
                        : slotWidth;
                    const x =
                      !isQueue && items.length === 1
                        ? -halfWidth + 12
                        : -halfWidth + 9 + (i % 2) * halfWidth;
                    const y =
                      (current.dataStore ? 47 : 20) +
                      Math.floor(i / 2) * (current.dataStore ? 40 : 39);
                    const itemHeight = current.dataStore ? 38 : 34;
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
                          width={itemWidth}
                          height={itemHeight}
                          rx="6"
                          fill={background}
                          stroke={color}
                          strokeWidth="2"
                        />
                        {text(
                          x + itemWidth / 2,
                          y + 15,
                          r.label,
                          20,
                          foreground,
                          "middle",
                          itemWidth - 8,
                        )}
                        {text(
                          x + itemWidth / 2,
                          y + itemHeight - 5,
                          stateLabel[state] ?? state.replaceAll("-", " "),
                          20,
                          color,
                          "middle",
                          itemWidth - 8,
                        )}
                      </g>
                    );
                  })
                : null}
              {items.length === 0 && !isQueue && !isStore
                ? text(
                    0,
                    current.dataStore ? 80 : 47,
                    a.kind === "client" ? "Ready" : "No active work",
                    22,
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
                              : t.action === "send"
                                ? "REQ"
                                : t.action === "call"
                                  ? "CALL"
                                  : t.action === "enqueue"
                                    ? "PUT"
                                    : t.action === "start-work"
                                      ? "WORK"
                                      : null;
          const color =
            control === "FAIL"
              ? "#F17880"
              : control === "MISS"
                ? "#F4BE72"
                : control === "ACK" || control === "REPLY" || control === "HIT"
                  ? "#68D6A3"
                  : accent;
          return (
            <g
              key={t.request + ":" + t.action + ":" + i}
              transform={`translate(${p.x} ${p.y})`}
              data-execution-transfer={t.action}
            >
              <rect
                x={control ? -40 : -18}
                y="-16"
                width={control ? 80 : 36}
                height="32"
                rx="8"
                stroke={color}
                strokeWidth="2.5"
                fill={background}
              />
              {control ? (
                text(0, 6, control, 19, color, "middle", 72, true)
              ) : (
                <path d="M-7 -3 h14 m-14 6 h9" stroke={color} strokeWidth="2" />
              )}
            </g>
          );
        })}
        <g data-execution-phase={phaseEvents.map((e) => e.action).join(",")}>
          <rect
            x="50"
            y={panelTop}
            width={width - 100}
            height={height - panelTop - 42}
            rx="14"
            fill={phaseColor}
            fillOpacity=".055"
            stroke={phaseColor}
            strokeOpacity=".48"
          />
          {text(
            68,
            panelTop + 30,
            phaseText || "Execution state",
            30,
            phaseColor,
            "start",
            width - 136,
          )}
        </g>
        {code.length > 0 ? (
          <g data-trace-code="true">
            {text(
              68,
              codeY,
              "ACTIVE OPERATIONS",
              15,
              "#97A9BB",
              "start",
              width - 136,
            )}
            {code.map((op, i) => {
              const x = 68 + (i % columns) * codeColumn;
              const y = codeY + 20 + Math.floor(i / columns) * rowGap;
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
                    operationSize,
                    foreground,
                    "start",
                    codeColumn - 24,
                    false,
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
