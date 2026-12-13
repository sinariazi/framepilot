import {
  compileChannelExecutionPlanV1,
  FormatSchema,
  resolveChannelProfileV1,
} from "@framepilot/schemas";
import { BrandCaption } from "./BrandComposition.tsx";
import { activeCaption } from "./CaptionLayer.tsx";
import { DiagramObjectGlyph } from "./DiagramObjectGlyph.tsx";
import { StandardArchitectureArtwork } from "./StandardArchitectureArtwork.tsx";
import { ArchitectureExecutionDiagram } from "./ArchitectureExecutionDiagram.tsx";
import { subtitleLayout, themeTokens } from "./layout.ts";
import type { CaptionMode } from "./contracts.ts";

export function isExecutionPlan(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    value.kind === "channel-execution"
  );
}
const artwork = {
  client: "browser",
  service: "server",
  dependency: "server",
  queue: "queue",
  worker: "server",
} as const;

// Reuse the locked channel profile, measured source and existing preview.
// The compiler supports a wider graph; this first layout explicitly gates
// its supported topology rather than clipping or silently dropping actors.
export function compileExecutionPreview(
  profileInput: unknown,
  reference: unknown,
  source: unknown,
  plan: unknown,
  formatInput: unknown,
  captionMode: CaptionMode,
) {
  const profile = resolveChannelProfileV1(profileInput, reference);
  const compiled = compileChannelExecutionPlanV1(source, plan);
  const format = FormatSchema.parse(formatInput);
  const g = compiled.graph;
  const first = g.requests[0]!;
  const architecture = compiled.plan.composition === "architecture-v1";
  const clients = architecture
    ? [...new Set(g.requests.map((r) => r.client))]
    : [first.client];
  const ordered = [
    ...clients,
    first.service,
    ...(first.queue ? [first.queue] : []),
    ...(g.cacheAside ? [g.cacheAside.cache] : []),
    first.target,
  ];
  const neighbors = (from: string, to: string) =>
    (clients.includes(from) && to === first.service) ||
    (clients.includes(to) && from === first.service) ||
    (g.cacheAside
      ? (from === first.service &&
          [g.cacheAside.cache, g.cacheAside.database].includes(to)) ||
        (to === first.service &&
          [g.cacheAside.cache, g.cacheAside.database].includes(from))
      : !clients.includes(from) &&
        !clients.includes(to) &&
        Math.abs(ordered.indexOf(from) - ordered.indexOf(to)) === 1);
  const allowed = new Set<string>([
    ...profile.channel.visual.allowedAssets,
    ...(profile.channel.visual.editorialPack?.allowedAssets ?? []),
  ]);
  if (
    (!architecture && format.width <= format.height) ||
    clients.length > 2 ||
    format.fps !== compiled.source.fps ||
    (captionMode !== "sidecar" && captionMode !== "burned-in") ||
    (captionMode === "burned-in" &&
      compiled.source.captions.some((c) => c.text.length > 120)) ||
    g.actors.length !== ordered.length ||
    g.operations.length < 1 ||
    g.operations.length > 8 ||
    g.requests.length > 4 ||
    g.requests.some(
      (r) =>
        (!architecture && r.client !== first.client) ||
        r.service !== first.service ||
        r.target !== first.target ||
        r.queue !== first.queue ||
        r.mode !== first.mode,
    ) ||
    g.actors.some(
      (a) =>
        !ordered.includes(a.id) ||
        !allowed.has(
          a.id === g.cacheAside?.database ? "database" : artwork[a.kind],
        ),
    ) ||
    g.routes.some((r) => !neighbors(r.from, r.to))
  )
    throw new Error(
      "Unsupported execution preview topology, assets, format or caption mode.",
    );
  return { profile, compiled, format, ordered };
}

type Resolved = ReturnType<typeof compileExecutionPreview>;
const amber = "#F4BE72",
  green = "#68D6A3",
  red = "#F17880",
  muted = "#97A9BB";
function tone(state: string, accent: string) {
  if (["acknowledged", "succeeded", "completed"].includes(state)) return green;
  if (["failed", "timed-out"].includes(state)) return red;
  if (["pending", "waiting", "queued"].includes(state)) return amber;
  return accent;
}
export function ChannelExecutionStage({
  resolved,
  frame,
  captionMode,
}: {
  resolved: Resolved;
  frame: number;
  captionMode: CaptionMode;
}) {
  const { profile, compiled, format, ordered } = resolved;
  const current = compiled.at(frame);
  if (compiled.plan.composition === "architecture-v1")
    return (
      <ArchitectureExecutionDiagram
        resolved={resolved}
        frame={frame}
        captionMode={captionMode}
        current={current}
      />
    );
  const progressive = compiled.plan.introductions !== undefined;
  const visible = new Set(current.visibleActors);
  const focused = new Set([
    ...current.transfers.flatMap((t) => [t.from, t.to]),
    ...compiled.graph.operations
      .filter((op) => current.activeOperations.includes(op.id))
      .map((op) => op.actor),
  ]);
  const { background, foreground, accent, fontFamily } = themeTokens(
    profile.theme,
  );
  const g = compiled.graph;
  const actors = ordered.map((id) => g.actors.find((a) => a.id === id)!);
  const cell = 980 / actors.length;
  const boxWidth = Math.min(245, cell - 55);
  const center = (id: string) => 575 + cell * (ordered.indexOf(id) + 0.5);
  const label = (
    x: number,
    y: number,
    value: string,
    size: number,
    color = foreground,
    anchor: "start" | "middle" | "end" = "start",
    maxWidth = 1000,
    mono = false,
  ) => {
    // Conservative single-line fit; no overflow or browser measurements.
    const fitted = Math.min(
      size,
      maxWidth / Math.max(1, value.length) / (mono ? 0.64 : 0.68),
    );
    return (
      <text
        x={x}
        y={y}
        fill={color}
        fontSize={fitted}
        textAnchor={anchor}
        fontWeight="600"
        fontFamily={mono ? "Menlo, Consolas, monospace" : fontFamily}
        xmlSpace={mono ? "preserve" : undefined}
      >
        {value}
      </text>
    );
  };
  const endpoints = (from: string, to: string) => {
    const a = center(from),
      b = center(to);
    const reverse = a > b;
    const sign = reverse ? -1 : 1;
    return {
      x1: a + (sign * boxWidth) / 2,
      x2: b - (sign * boxWidth) / 2,
      y: reverse ? 470 : 370,
      sign,
    };
  };
  const cue =
    captionMode === "burned-in"
      ? activeCaption(compiled.source.captions, frame, format.fps)
      : undefined;
  const count = current.counts;
  const pending =
    count.accepted +
    count.calling +
    count.waiting +
    count.queued +
    count.running;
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
        viewBox="0 0 1600 900"
        role="img"
        aria-label={compiled.plan.title}
        style={{
          width: "100%",
          height:
            captionMode === "burned-in" ? subtitleLayout(format).top : "100%",
          display: "block",
        }}
      >
        {label(55, 47, profile.theme.name.toUpperCase(), 18, accent)}
        {label(55, 110, compiled.plan.title, 46, foreground, "start", 1480)}
        {label(
          55,
          150,
          "Illustrative execution  /  synchronized state",
          24,
          muted,
        )}
        <g data-trace-code="true">
          <rect
            x="55"
            y="185"
            width="495"
            height="570"
            rx="14"
            fill="#192B3D"
            stroke="#3B5368"
            strokeWidth="2"
          />
          {label(80, 224, "APPLICATION PSEUDOCODE", 19, muted)}
          {g.operations.map((op, i) => {
            if (!visible.has(op.actor)) return null;
            const y = 260 + i * 58;
            const active = current.activeOperations.includes(op.id);
            const owner = g.actors.find((a) => a.id === op.actor)!;
            return (
              <g
                key={op.id}
                data-execution-operation={op.id}
                data-line-active={active}
              >
                {active ? (
                  <>
                    <rect
                      x="65"
                      y={y - 10}
                      width="475"
                      height="54"
                      rx="4"
                      fill={accent}
                      fillOpacity=".12"
                    />
                    <rect
                      x="65"
                      y={y - 10}
                      width="4"
                      height="54"
                      fill={accent}
                    />
                  </>
                ) : null}
                {label(
                  80,
                  y + 8,
                  owner.label.toUpperCase(),
                  14,
                  muted,
                  "start",
                  445,
                )}
                {label(
                  80,
                  y + 34,
                  op.text,
                  23,
                  active ? accent : foreground,
                  "start",
                  440,
                  true,
                )}
              </g>
            );
          })}
        </g>
        {g.routes.map((route) => {
          if (!visible.has(route.from) || !visible.has(route.to)) return null;
          const { x1, x2, y, sign } = endpoints(route.from, route.to);
          const active = current.transfers.some(
            (t) => t.from === route.from && t.to === route.to,
          );
          return (
            <g key={route.from + ":" + route.to} opacity={active ? 1 : 0.4}>
              <path
                d={`M${x1} ${y}H${x2}`}
                stroke={accent}
                strokeWidth="3"
                fill="none"
              />
              <path
                d={`M${x2 - 9 * sign} ${y - 7}L${x2} ${y}L${x2 - 9 * sign} ${y + 7}`}
                fill="none"
                stroke={accent}
                strokeWidth="3"
              />
            </g>
          );
        })}
        {actors.map((a) => {
          if (!visible.has(a.id)) return null;
          const x = center(a.id);
          const standard = compiled.artwork?.nodes.find(
            (n) => n.nodeId === a.id,
          );
          const emphasized = progressive && focused.has(a.id);
          // The request's client lifecycle is separate from its participant ID.
          const items = current.items.filter((r) =>
            a.kind === "client"
              ? r.clientActor === a.id && r.client !== "idle"
              : a.kind === "service"
                ? r.service === a.id &&
                  [
                    "accepted",
                    "calling",
                    "waiting",
                    "completed",
                    "failed",
                  ].includes(r.work) &&
                  (r.mode === "sync" || r.work === "accepted")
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
          const subtitle =
            a.kind === "client"
              ? "Request status"
              : a.kind === "queue"
                ? "Queued work"
                : a.kind === "worker"
                  ? "Background work"
                  : a.kind === "dependency"
                    ? "Dependency work"
                    : "Service work";
          return (
            <g key={a.id} data-execution-actor={a.id}>
              {label(x, 228, a.label, 25, foreground, "middle", boxWidth + 20)}
              <rect
                x={x - boxWidth / 2}
                y="250"
                width={boxWidth}
                height="365"
                rx="15"
                fill="#192B3D"
                stroke={emphasized ? accent : "#456077"}
                strokeWidth={emphasized ? 3 : 2}
              />
              {standard ? (
                <g
                  transform={`translate(${x} 308)`}
                  data-architecture-artwork={standard.assetId}
                >
                  <StandardArchitectureArtwork
                    assetId={standard.assetId}
                    kind={artwork[a.kind]}
                    size={94}
                  />
                </g>
              ) : (
                <DiagramObjectGlyph
                  kind={artwork[a.kind]}
                  x={x - 43}
                  y={264}
                  size={86}
                  color={foreground}
                />
              )}
              {label(x, 364, subtitle, 19, muted, "middle", boxWidth - 18)}
              {items.map((r, i) => {
                const state = a.kind === "client" ? r.client : r.work;
                const y = 380 + i * (progressive ? 52 : 27);
                return (
                  <g
                    key={r.id}
                    data-execution-item={r.id}
                    data-execution-state={state}
                  >
                    <rect
                      x={x - boxWidth / 2 + 8}
                      y={y}
                      width={boxWidth - 16}
                      height={progressive ? 46 : 24}
                      rx="4"
                      fill={tone(state, accent)}
                      fillOpacity=".12"
                    />
                    {progressive ? (
                      <>
                        {label(
                          x - boxWidth / 2 + 15,
                          y + 18,
                          r.label,
                          19,
                          foreground,
                          "start",
                          boxWidth - 30,
                        )}
                        {label(
                          x - boxWidth / 2 + 15,
                          y + 38,
                          state.replaceAll("-", " "),
                          19,
                          tone(state, accent),
                          "start",
                          boxWidth - 30,
                        )}
                      </>
                    ) : (
                      <>
                        {label(
                          x - boxWidth / 2 + 15,
                          y + 17,
                          r.label,
                          16,
                          foreground,
                          "start",
                          (boxWidth - 28) * 0.45,
                        )}
                        {label(
                          x + boxWidth / 2 - 15,
                          y + 17,
                          state.replaceAll("-", " "),
                          16,
                          tone(state, accent),
                          "end",
                          (boxWidth - 28) * 0.53,
                        )}
                      </>
                    )}
                  </g>
                );
              })}
              {items.length === 0
                ? label(
                    x,
                    413,
                    progressive
                      ? a.kind === "queue"
                        ? "No available work"
                        : a.kind === "client"
                          ? "Ready"
                          : "No active work"
                      : "No work yet",
                    19,
                    muted,
                    "middle",
                    boxWidth - 16,
                  )
                : null}
              {label(
                x,
                651,
                String(items.length) +
                  " item" +
                  (items.length === 1 ? "" : "s"),
                25,
                accent,
                "middle",
                boxWidth,
              )}
            </g>
          );
        })}
        {current.transfers.map((t, i) => {
          const { x1, x2, y } = endpoints(t.from, t.to);
          const x = x1 + (x2 - x1) * t.progress;
          const control =
            progressive && t.action === "request-work"
              ? "POLL"
              : progressive && t.action === "acknowledge"
                ? "ACK"
                : progressive && t.action === "reply"
                  ? "REPLY"
                  : progressive && t.action === "fail-request"
                    ? "FAIL"
                    : null;
          const transferColor =
            control === "FAIL"
              ? red
              : control === "ACK" || control === "REPLY"
                ? green
                : accent;
          return (
            <g
              key={t.request + ":" + t.action + ":" + i}
              data-execution-transfer={t.action}
            >
              {control ? (
                <>
                  <rect
                    x={x - 23}
                    y={y - 10}
                    width="46"
                    height="20"
                    rx="5"
                    fill={background}
                    stroke={transferColor}
                    strokeWidth="2"
                  />
                  {label(
                    x,
                    y + 4,
                    control,
                    12,
                    transferColor,
                    "middle",
                    42,
                    true,
                  )}
                </>
              ) : (
                <>
                  <rect
                    x={x - 14}
                    y={y - 10}
                    width="28"
                    height="20"
                    rx="5"
                    fill={accent}
                    stroke={background}
                    strokeWidth="2"
                  />
                  <path
                    d={`M${x - 7} ${y - 3}h14m-14 6h9`}
                    stroke={background}
                    strokeWidth="2"
                  />
                </>
              )}
            </g>
          );
        })}
        {label(
          590,
          714,
          "Acknowledged: " +
            count.acknowledged +
            "    •    Work pending: " +
            pending +
            "    •    Work completed: " +
            count.completed,
          28,
          foreground,
          "start",
          950,
        )}
        {current.items
          .filter((r) => r.sentFrame !== null)
          .slice(0, 4)
          .map((r, i) => (
            <g key={r.id}>
              {label(
                590 + (i % 2) * 480,
                770 + Math.floor(i / 2) * 34,
                r.label +
                  "  " +
                  (r.elapsedFrames / format.fps).toFixed(1) +
                  " s  ·  " +
                  r.client,
                22,
                tone(r.client, accent),
                "start",
                450,
              )}
            </g>
          ))}
        {label(
          55,
          858,
          "Illustrative requests and elapsed example time — not production telemetry.",
          20,
          muted,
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
