import { useMemo } from "react";
import {
  CaptionSchema,
  FormatSchema,
  ThemeSchema,
  type Caption,
  type Theme,
  type VideoFormat,
} from "@framepilot/schemas";
import { activeCaption, CaptionLayer } from "./CaptionLayer.tsx";
import { DiagramObjectGlyph } from "./DiagramObjectGlyph.tsx";
import { subtitleLayout, themeTokens } from "./layout.ts";
import { ease } from "./cinematic-motion.ts";

// Authored illustrative inputs, never measured production telemetry.
export type QueuePhase = {
  frames: number;
  title: string;
  focus: "queue" | "workers" | "database";
  rates: { arrivals: number; completions: number; minutes: number } | null;
};
export type QueueMechanismProps = {
  format: VideoFormat;
  theme: Theme;
  captions: Caption[];
  initialBacklog: number;
  jobsPerTile: number;
  phases: QueuePhase[];
};

export function compileQueueMechanism(input: QueueMechanismProps) {
  const format = FormatSchema.parse(input.format);
  const theme = ThemeSchema.parse(input.theme);
  const captions = input.captions.map((cue) => CaptionSchema.parse(cue));
  const integer = (n: number) => Number.isSafeInteger(n) && n >= 0;
  if (
    format.width <= format.height ||
    !integer(input.initialBacklog) ||
    !integer(input.jobsPerTile) ||
    input.jobsPerTile === 0 ||
    !Array.isArray(input.phases) ||
    input.phases.length < 1 ||
    input.phases.length > 12
  )
    throw new Error("Invalid private queue review inputs.");
  const capacity = input.jobsPerTile * 12;
  if (!Number.isSafeInteger(capacity) || input.initialBacklog > capacity)
    throw new Error("Illustrative backlog exceeds tile scale.");
  let cursor = 0;
  let backlog = input.initialBacklog;
  let minutes = 0;
  const phases = input.phases.map((phase) => {
    if (
      !integer(phase.frames) ||
      phase.frames < 2 ||
      typeof phase.title !== "string" ||
      !phase.title.trim() ||
      phase.title.length > 48 ||
      !["queue", "workers", "database"].includes(phase.focus)
    )
      throw new Error("Invalid queue phase.");
    const rates = phase.rates;
    if (
      rates !== null &&
      (!rates ||
        !integer(rates.arrivals) ||
        !integer(rates.completions) ||
        !integer(rates.minutes) ||
        rates.minutes < 1 ||
        rates.minutes > 60)
    )
      throw new Error("Invalid illustrative throughput.");
    const end =
      backlog +
      (rates ? (rates.arrivals - rates.completions) * rates.minutes : 0);
    if (!integer(end) || end > capacity)
      throw new Error(
        "Illustrative flow exceeds available work or tile scale.",
      );
    const result = {
      ...phase,
      rates: rates ? { ...rates } : null,
      startFrame: cursor,
      startBacklog: backlog,
      endBacklog: end,
      startMinute: minutes,
    };
    cursor += phase.frames;
    backlog = end;
    minutes += rates?.minutes ?? 0;
    return result;
  });
  const durationInFrames = cursor;
  if (
    durationInFrames > 120 * format.fps ||
    new Set(captions.map((cue) => cue.id)).size !== captions.length ||
    captions.some(
      (cue, i) =>
        cue.endMs > (durationInFrames * 1000) / format.fps ||
        (i > 0 && cue.startMs < captions[i - 1]!.endMs),
    )
  )
    throw new Error("Invalid queue review timeline or caption ranges.");
  function at(frame: number) {
    if (!integer(frame) || frame >= durationInFrames)
      throw new Error("Invalid queue review frame.");
    const phase = phases.find((p) => frame < p.startFrame + p.frames)!;
    const t = (frame - phase.startFrame) / (phase.frames - 1);
    const count =
      phase.startBacklog + (phase.endBacklog - phase.startBacklog) * t;
    return {
      phase,
      t,
      count,
      minute: phase.startMinute + (phase.rates?.minutes ?? 0) * t,
      tiles: Array.from({ length: 12 }, (_, i) =>
        Math.max(0, Math.min(1, count / input.jobsPerTile - i)),
      ),
    };
  }
  return { format, theme, captions, durationInFrames, at };
}

// Persistent world: only explicit rate intervals change backlog. Discussion
// phases pause the mathematical clock; scaling is not a measured improvement.
export function QueueMechanism({
  input,
  frame,
}: {
  input: QueueMechanismProps;
  frame: number;
}) {
  const compiled = useMemo(() => compileQueueMechanism(input), [input]);
  const { format, theme, captions } = compiled;
  const { phase, t, count, minute, tiles } = compiled.at(frame);
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const incoming = phase.rates?.arrivals;
  const outgoing = phase.rates?.completions;
  const color = phase.endBacklog > phase.startBacklog ? "#F3C16B" : accent;
  const focus = ease(t * 3);
  const caption = activeCaption(captions, frame, format.fps);
  const flow = (
    x1: number,
    x2: number,
    rate: number | undefined,
    y: number,
  ) => (
    <g>
      <path
        d={`M${x1} ${y}H${x2}`}
        stroke={accent}
        strokeWidth="3"
        opacity={rate === undefined ? 0.3 : 0.8}
      />
      <path
        d={`M${x2 - 9} ${y - 7}L${x2} ${y}L${x2 - 9} ${y + 7}`}
        fill="none"
        stroke={accent}
        strokeWidth="3"
      />
      {rate !== undefined && rate > 0
        ? [0, 0.5].map((offset) => {
            // Symbolic flow markers, not one marker per job.
            const position = ((frame / format.fps) * 0.65 + offset) % 1;
            return (
              <rect
                key={offset}
                x={x1 + (x2 - x1 - 14) * position}
                y={y - 6}
                width="14"
                height="12"
                rx="3"
                fill={accent}
              />
            );
          })
        : null}
    </g>
  );
  const metric = (x: number, label: string, value: number | undefined) => (
    <g textAnchor="middle">
      <text x={x} y="160" fill={foreground} fontSize="18" opacity=".8">
        {label}
      </text>
      <text x={x} y="198" fill={accent} fontSize="34" fontWeight="700">
        {value === undefined ? "—" : value.toLocaleString("en-US")}
      </text>
      <text x={x} y="219" fill={foreground} fontSize="13" opacity=".7">
        jobs / min
      </text>
    </g>
  );
  const label = (x: number, y: number, text: string, size = 20) => (
    <text x={x} y={y} textAnchor="middle" fill={foreground} fontSize={size}>
      {text}
    </text>
  );

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background,
        fontFamily,
        color: foreground,
      }}
    >
      <svg
        viewBox="0 0 1200 550"
        role="img"
        aria-label="Illustrative queue throughput and backlog"
        style={{
          width: "100%",
          height: subtitleLayout(format).top,
          display: "block",
        }}
      >
        <g fill={foreground}>
          <text x="54" y="46" fontSize="16" letterSpacing="3" fill={accent}>
            SYSTEMS OF TOMORROW / MECHANISMS
          </text>
          <text x="54" y="100" fontSize="40" fontWeight="700">
            {phase.title}
          </text>
        </g>
        <path d="M54 120H1146" stroke={foreground} opacity=".14" />
        {metric(144, "ARRIVALS", incoming)}
        {metric(1056, "COMPLETIONS", outgoing)}
        <g data-queue-producer="true">
          <rect
            x="54"
            y="244"
            width="180"
            height="137"
            rx="16"
            fill={foreground}
            fillOpacity=".035"
            stroke={foreground}
            strokeOpacity=".22"
          />
          <DiagramObjectGlyph
            kind="browser"
            x={104}
            y={254}
            size={80}
            color={foreground}
          />
          {label(144, 359, "Producer")}
        </g>
        {flow(234, 310, incoming, 306)}
        <g data-queue-backlog={Math.round(count)}>
          <rect
            x="310"
            y="146"
            width="580"
            height="260"
            rx="22"
            fill={foreground}
            fillOpacity=".05"
            stroke={color}
            strokeWidth={phase.focus === "queue" ? 2 + focus : 1.5}
            strokeOpacity=".82"
          />
          <text
            x="342"
            y="182"
            fontSize="16"
            fontWeight="700"
            fill={foreground}
          >
            MESSAGE QUEUE
          </text>
          <text x="858" y="182" fontSize="18" textAnchor="end" fill={color}>
            {Math.round(count).toLocaleString("en-US")} jobs waiting
          </text>
          {tiles.map((fraction, i) => {
            const x = 340 + (i % 6) * 87;
            const y = 206 + Math.floor(i / 6) * 76;
            return (
              <g key={i} data-queue-tile={i} data-tile-fill={fraction}>
                <rect
                  x={x}
                  y={y}
                  width="72"
                  height="60"
                  rx="7"
                  stroke={foreground}
                  strokeOpacity=".17"
                  fill="none"
                />
                {fraction > 0 ? (
                  <rect
                    x={x + 3}
                    y={y + 3}
                    width={66 * fraction}
                    height="54"
                    rx="5"
                    fill={color}
                    opacity=".92"
                  />
                ) : null}
                {fraction >= 0.75 ? (
                  <path
                    d={`M${x + 15} ${y + 19}h35m-35 11h29m-29 11h22`}
                    stroke={background}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                ) : null}
              </g>
            );
          })}
          <text x="342" y="382" fontSize="16" fill={foreground} opacity=".75">
            Each full tile = {input.jobsPerTile} jobs · illustrative scale
          </text>
        </g>
        {flow(890, 966, outgoing, 306)}
        <g data-queue-workers="true">
          <rect
            x="966"
            y="244"
            width="180"
            height="137"
            rx="16"
            fill={foreground}
            fillOpacity=".035"
            stroke={
              phase.focus === "workers" || phase.focus === "database"
                ? accent
                : foreground
            }
            strokeOpacity={
              phase.focus === "workers" || phase.focus === "database"
                ? 0.65 + 0.35 * focus
                : 0.22
            }
            strokeWidth="2"
          />
          {phase.focus === "workers" || phase.focus === "database" ? (
            <>
              <DiagramObjectGlyph
                kind="server"
                x={983}
                y={258}
                size={63}
                color={foreground}
              />
              <DiagramObjectGlyph
                kind="server"
                x={1064}
                y={258}
                size={63}
                color={foreground}
              />
            </>
          ) : (
            <DiagramObjectGlyph
              kind="server"
              x={1016}
              y={254}
              size={80}
              color={foreground}
            />
          )}
          {label(1056, 359, "Consumers")}
        </g>
        {phase.focus === "database" ? (
          <g data-queue-bottleneck="true">
            <path
              d="M1056 381V416"
              stroke="#F3C16B"
              strokeWidth="3"
              strokeDasharray="5 5"
            />
            <DiagramObjectGlyph
              kind="database"
              x={1031}
              y={418}
              size={50}
              color="#F3C16B"
            />
            {label(1056, 488, "Shared database", 16)}
          </g>
        ) : null}
        <g transform="translate(54 432)">
          <text fill={accent} fontSize="15" fontWeight="700">
            {phase.rates ? "ILLUSTRATIVE SIMULATION" : "SIMULATION PAUSED"}
          </text>
          <text y="36" fill={foreground} fontSize="27" fontWeight="650">
            {phase.rates
              ? `${phase.rates.arrivals - phase.rates.completions >= 0 ? "+" : "−"}${Math.abs(phase.rates.arrivals - phase.rates.completions)} jobs / min`
              : phase.focus === "workers"
                ? "Scale consumers, not assumptions"
                : phase.focus === "database"
                  ? "Capacity depends on the bottleneck"
                  : "Work can wait without blocking a caller"}
          </text>
          <text y="65" fill={foreground} opacity=".64" fontSize="16">
            Simulated elapsed time: {minute.toFixed(1)} min · not production
            telemetry
          </text>
        </g>
      </svg>
      {caption ? <CaptionLayer text={caption.text} format={format} /> : null}
    </div>
  );
}
