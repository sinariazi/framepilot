import { useMemo } from "react";
import {
  CaptionSchema,
  compileExecutionTimeline,
  FormatSchema,
  ThemeSchema,
  type Caption,
  type Theme,
  type VideoFormat,
} from "@framepilot/schemas";
import { captionFrameRange } from "@framepilot/timeline";
import { DiagramObjectGlyph } from "./DiagramObjectGlyph.tsx";
import { themeTokens } from "./layout.ts";

// Private authored execution example. The pseudocode is inert text, never
// evaluated. Frame boundaries and example request IDs are explicit inputs.
export type SynchronousTraceProps = {
  format: VideoFormat;
  theme: Theme;
  durationInFrames: number;
  captions: Caption[];
  title: string;
  actors: { client: string; service: string; dependency: string };
  code: string[];
  receiveLine: number;
  awaitLine: number;
  requests: {
    id: string;
    start: number;
    accepted: number;
    call: number;
    blocked: number;
  }[];
};

export function compileSynchronousTrace(input: SynchronousTraceProps) {
  const format = FormatSchema.parse(input.format);
  const theme = ThemeSchema.parse(input.theme);
  const captions = input.captions.map((cue) => CaptionSchema.parse(cue));
  const integer = (n: number) => Number.isSafeInteger(n) && n >= 0;
  const label = (v: string, max: number) =>
    typeof v === "string" &&
    v.trim().length > 0 &&
    v.length <= max &&
    !/[\r\n]/.test(v);
  if (
    format.width <= format.height ||
    !integer(input.durationInFrames) ||
    input.durationInFrames < 2 ||
    input.durationInFrames > 120 * format.fps ||
    !label(input.title, 64) ||
    ![input.actors.client, input.actors.service, input.actors.dependency].every(
      (v) => label(v, 24),
    ) ||
    !Array.isArray(input.code) ||
    input.code.length < 2 ||
    input.code.length > 6 ||
    !input.code.every((v) => label(v, 36)) ||
    !integer(input.receiveLine) ||
    !integer(input.awaitLine) ||
    input.receiveLine === input.awaitLine ||
    input.receiveLine >= input.code.length ||
    input.awaitLine >= input.code.length ||
    !Array.isArray(input.requests) ||
    input.requests.length < 1 ||
    input.requests.length > 6 ||
    new Set(input.requests.map((r) => r.id)).size !== input.requests.length
  )
    throw new Error("Invalid private execution trace.");
  for (const [i, r] of input.requests.entries()) {
    if (
      !label(r.id, 12) ||
      ![r.start, r.accepted, r.call, r.blocked].every(integer) ||
      !(
        r.start < r.accepted &&
        r.accepted < r.call &&
        r.call < r.blocked &&
        r.blocked < input.durationInFrames
      ) ||
      (i > 0 && r.start <= input.requests[i - 1]!.start)
    )
      throw new Error("Invalid request chronology.");
  }
  for (const [i, cue] of captions.entries()) {
    const range = captionFrameRange(cue, format.fps);
    if (
      range.startFrame + range.durationInFrames > input.durationInFrames ||
      (i > 0 && cue.startMs < captions[i - 1]!.endMs)
    )
      throw new Error("Invalid trace caption timing.");
  }
  // Historical private frame-authored proof adapts to the shared lifecycle
  // compiler. Keep its IDs, timings and presentation intact.
  const requests = input.requests.map((r, i) => ({
    ...r,
    executionId: "request-" + i,
  }));
  const timeline = compileExecutionTimeline(
    {
      actors: [
        { id: "client", label: input.actors.client, kind: "client" },
        { id: "service", label: input.actors.service, kind: "service" },
        {
          id: "dependency",
          label: input.actors.dependency,
          kind: "dependency",
        },
      ],
      routes: [
        { from: "client", to: "service" },
        { from: "service", to: "dependency" },
      ],
      requests: requests.map((r) => ({
        id: r.executionId,
        label: r.id,
        mode: "sync",
        client: "client",
        service: "service",
        target: "dependency",
        queue: null,
      })),
      operations: [],
    },
    requests
      .flatMap((r) => [
        {
          request: r.executionId,
          action: "send",
          operation: null,
          frame: r.start,
          endFrame: r.accepted,
        },
        {
          request: r.executionId,
          action: "accept",
          operation: null,
          frame: r.accepted,
          endFrame: r.call,
        },
        {
          request: r.executionId,
          action: "call",
          operation: null,
          frame: r.call,
          endFrame: r.blocked,
        },
        {
          request: r.executionId,
          action: "wait",
          operation: null,
          frame: r.blocked,
          endFrame: input.durationInFrames,
        },
      ])
      .sort((a, b) => a.frame - b.frame),
    input.durationInFrames,
  );
  function at(frame: number) {
    const current = timeline.at(frame);
    const state = requests.map((r, i) => {
      const item = current.items[i]!;
      const phase =
        item.client === "idle"
          ? "future"
          : item.client === "incoming"
            ? "incoming"
            : item.work;
      // Preserve the accepted proof's historical interpolation exactly.
      const progress =
        phase === "incoming"
          ? (frame - r.start) / (r.accepted - r.start)
          : phase === "calling"
            ? (frame - r.call) / (r.blocked - r.call)
            : 0;
      return {
        id: r.id,
        start: r.start,
        accepted: r.accepted,
        call: r.call,
        blocked: r.blocked,
        phase,
        progress,
      };
    });
    const waiting = current.counts.waiting;
    const active = current.counts.accepted + current.counts.calling + waiting;
    const lines = [
      ...(state.some((r) => r.phase === "incoming" || r.phase === "accepted")
        ? [input.receiveLine]
        : []),
      ...(state.some((r) => r.phase === "calling" || r.phase === "waiting")
        ? [input.awaitLine]
        : []),
    ];
    return { state, waiting, active, lines };
  }
  return {
    format,
    theme,
    captions,
    durationInFrames: input.durationInFrames,
    at,
  };
}

// A single teaching workspace: one trace drives the code, request paths,
// occupied work slots and the waiting client. No generated code is executed.
export function SynchronousTrace({
  input,
  frame,
}: {
  input: SynchronousTraceProps;
  frame: number;
}) {
  const trace = useMemo(() => compileSynchronousTrace(input), [input]);
  const { format, theme } = trace;
  const { state, waiting, active, lines } = trace.at(frame);
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const amber = "#F4BE72",
    red = "#F17880",
    muted = "#97A9BB";
  const first = state[0]!;
  const elapsed = Math.max(0, frame - first.start) / format.fps;
  const label = (
    x: number,
    y: number,
    value: string,
    size = 24,
    color = foreground,
    weight = 500,
    anchor: "start" | "middle" | "end" = "start",
  ) => (
    <text
      x={x}
      y={y}
      fill={color}
      fontSize={size}
      fontWeight={weight}
      textAnchor={anchor}
    >
      {value}
    </text>
  );
  const payload = (x: number, y: number, id: string, tone: string) => (
    <g key={id} transform={`translate(${x} ${y})`} data-request-packet={id}>
      <rect
        x="-37"
        y="-13"
        width="74"
        height="26"
        rx="6"
        fill={background}
        stroke={tone}
        strokeWidth="2"
      />
      {label(0, 5, id, 15, tone, 700, "middle")}
    </g>
  );
  const codeY = 220;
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
        aria-label="Illustrative synchronous request execution"
        style={{ width: "100%", height: "100%", display: "block" }}
      >
        {label(60, 47, "SYSTEMS OF TOMORROW", 17, accent, 700)}
        {label(60, 110, input.title, 46, foreground, 700)}
        {label(
          60,
          152,
          "Synchronous request path  /  illustrative execution",
          23,
          muted,
        )}
        <g data-trace-code="true">
          <rect
            x="60"
            y="188"
            width="570"
            height="338"
            rx="14"
            fill="#192B3D"
            stroke="#3B5368"
            strokeWidth="2"
          />
          <path d="M60 244H630" stroke="#3B5368" strokeWidth="2" />
          {[0, 1, 2].map((i) => (
            <circle
              key={i}
              cx={84 + i * 17}
              cy={216}
              r="4"
              fill={muted}
              opacity=".7"
            />
          ))}
          {label(145, 224, "SERVICE  /  PSEUDOCODE", 17, muted, 700)}
          {input.code.map((line, i) => {
            const y = 276 + i * 36;
            const highlighted = lines.includes(i);
            return (
              <g key={i} data-code-line={i} data-line-active={highlighted}>
                {highlighted ? (
                  <>
                    <rect
                      x="64"
                      y={y - 25}
                      width="562"
                      height="34"
                      fill={i === input.awaitLine ? amber : accent}
                      opacity=".15"
                    />
                    <rect
                      x="64"
                      y={y - 25}
                      width="4"
                      height="34"
                      fill={i === input.awaitLine ? amber : accent}
                    />
                  </>
                ) : null}
                {label(80, y, String(i + 1), 17, muted)}
                <text
                  x="114"
                  y={y}
                  fontFamily="Menlo, Consolas, monospace"
                  fontSize="22"
                  fill={
                    highlighted
                      ? i === input.awaitLine
                        ? amber
                        : foreground
                      : muted
                  }
                  xmlSpace="preserve"
                >
                  {line}
                </text>
              </g>
            );
          })}
          {label(
            80,
            codeY + 292,
            waiting > 0
              ? "No return while the dependency call waits"
              : "Each request starts a service operation",
            19,
            waiting > 0 ? amber : muted,
          )}
        </g>
        <g data-trace-client="true">
          {label(770, 218, input.actors.client, 24, foreground, 650, "middle")}
          <rect
            x="660"
            y="246"
            width="220"
            height="292"
            rx="22"
            fill="#192B3D"
            stroke={foreground}
            strokeWidth="2"
          />
          <rect
            x="676"
            y="271"
            width="188"
            height="242"
            rx="9"
            fill={background}
            stroke="#3B5368"
          />
          {label(694, 303, "REQUEST", 16, muted, 700)}
          {label(770, 347, first.id, 28, foreground, 700, "middle")}
          <circle
            cx="770"
            cy="402"
            r="26"
            fill="none"
            stroke="#3B5368"
            strokeWidth="6"
          />
          {frame >= first.start ? (
            <circle
              cx="770"
              cy="402"
              r="26"
              fill="none"
              stroke={amber}
              strokeWidth="6"
              strokeDasharray="51 113"
              strokeLinecap="round"
              transform={`rotate(${elapsed * 190} 770 402)`}
            />
          ) : null}
          {label(
            770,
            470,
            frame >= first.start ? "Waiting for reply" : "Ready",
            19,
            frame >= first.start ? amber : muted,
            600,
            "middle",
          )}
          {label(770, 572, elapsed.toFixed(1) + " s", 28, amber, 700, "middle")}
          {label(770, 603, "illustrative wait", 17, muted, 500, "middle")}
        </g>
        <g data-trace-service="true">
          {label(
            1115,
            218,
            input.actors.service,
            24,
            foreground,
            650,
            "middle",
          )}
          <rect
            x="1000"
            y="246"
            width="230"
            height="292"
            rx="16"
            fill="#192B3D"
            stroke={accent}
            strokeWidth="2"
          />
          {label(1018, 276, "REQUEST WORK", 16, muted, 700)}
          {state.map((r, i) => {
            const occupied = ["accepted", "calling", "waiting"].includes(
              r.phase,
            );
            const y = 290 + i * 37;
            const tone = r.phase === "waiting" ? amber : accent;
            return (
              <g key={r.id} data-work-slot={r.id} data-work-phase={r.phase}>
                <rect
                  x="1016"
                  y={y}
                  width="198"
                  height="31"
                  rx="5"
                  fill={occupied ? tone : background}
                  fillOpacity={occupied ? 0.12 : 0.65}
                  stroke={occupied ? tone : "#3B5368"}
                />
                {occupied ? (
                  <>
                    <circle cx="1031" cy={y + 15} r="4" fill={tone} />
                    {label(1043, y + 21, r.id, 16, tone, 700)}
                    {label(
                      1201,
                      y + 21,
                      r.phase === "waiting" ? "waiting" : "active",
                      15,
                      tone,
                      500,
                      "end",
                    )}
                  </>
                ) : null}
              </g>
            );
          })}
          {label(
            1115,
            581,
            String(active) + " in progress",
            27,
            accent,
            700,
            "middle",
          )}
          {label(
            1115,
            614,
            String(waiting) + " waiting",
            22,
            amber,
            650,
            "middle",
          )}
        </g>
        <g data-trace-dependency="true">
          {label(
            1438,
            218,
            input.actors.dependency,
            23,
            foreground,
            650,
            "middle",
          )}
          <rect
            x="1350"
            y="268"
            width="176"
            height="230"
            rx="15"
            fill="#192B3D"
            stroke={red}
            strokeWidth="2"
          />
          <DiagramObjectGlyph
            kind="server"
            x={1378}
            y={289}
            size={120}
            color={red}
          />
          {label(1438, 444, "Unavailable", 20, red, 700, "middle")}
          {label(1438, 474, "No response", 17, muted, 500, "middle")}
        </g>
        <path d="M880 365H1000" stroke={accent} strokeWidth="3" fill="none" />
        <path
          d="M989 357L1000 365L989 373"
          stroke={accent}
          strokeWidth="3"
          fill="none"
        />
        <path
          d="M1230 365H1325"
          stroke={amber}
          strokeWidth="3"
          strokeDasharray="7 7"
          fill="none"
        />
        <path
          d="M1325 350V380"
          stroke={red}
          strokeWidth="5"
          strokeLinecap="round"
        />
        {state.map((r) =>
          r.phase === "incoming"
            ? payload(887 + 105 * r.progress, 365, r.id, accent)
            : r.phase === "calling"
              ? payload(1238 + 72 * r.progress, 365, r.id, amber)
              : null,
        )}
        <path
          d="M1000 490H944V526H880"
          stroke={muted}
          strokeWidth="2"
          opacity=".55"
          strokeDasharray="5 7"
          fill="none"
        />
        {label(940, 556, "reply pending", 16, muted, 500, "middle")}
        <path d="M60 662H1540" stroke="#3B5368" strokeWidth="2" />
        {label(60, 705, "What is happening", 20, accent, 700)}
        {label(
          60,
          758,
          waiting > 0
            ? "The dependency has not answered. Work remains in progress."
            : "Requests enter the service; each needs the dependency.",
          32,
          foreground,
          650,
        )}
        {label(
          60,
          822,
          "Illustrative requests and elapsed example time — not production telemetry.",
          20,
          muted,
        )}
      </svg>
    </div>
  );
}
