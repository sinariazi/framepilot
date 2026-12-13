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
import { ease, mix } from "./cinematic-motion.ts";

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
    const index = phases.findIndex((p) => frame < p.startFrame + p.frames);
    const phase = phases[index]!;
    const t = (frame - phase.startFrame) / (phase.frames - 1);
    const count =
      phase.startBacklog + (phase.endBacklog - phase.startBacklog) * t;
    // Focus only during paused explanatory beats. A numerical interval
    // always keeps both flow endpoints visible; return before it starts.
    const overview = { x: 600, y: 310, zoom: 1 };
    const shot = (i: number) => {
      const p = phases[i];
      if (!p || p.rates || p.startBacklog === 0) return overview;
      if (p.focus === "workers") return { x: 696, y: 292, zoom: 1.25 };
      if (p.focus === "database") return { x: 673, y: 325, zoom: 1.14 };
      return { x: 600, y: 276, zoom: 1.42 };
    };
    const local = frame - phase.startFrame;
    const transition = Math.max(
      1,
      Math.min(Math.round(format.fps * 0.65), Math.floor(phase.frames / 3)),
    );
    const from = shot(index - 1);
    const target = shot(index);
    const blend = ease(local / transition);
    const pullBack =
      phases[index + 1]?.rates && !phase.rates
        ? ease((local - (phase.frames - 1 - transition)) / transition)
        : 0;
    const camera = {
      x: phase.rates
        ? overview.x
        : mix(mix(from.x, target.x, blend), overview.x, pullBack),
      y: phase.rates
        ? overview.y
        : mix(mix(from.y, target.y, blend), overview.y, pullBack),
      zoom: phase.rates
        ? 1
        : mix(mix(from.zoom, target.zoom, blend), 1, pullBack),
    };
    const scaling = phases.find(
      (p) => p.focus === "workers" || p.focus === "database",
    );
    const workerReveal = scaling
      ? ease(
          (frame - scaling.startFrame) /
            Math.max(1, Math.min(scaling.frames - 1, format.fps)),
        )
      : 0;
    return {
      phase,
      t,
      count,
      camera,
      workerReveal,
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
  const { phase, t, count, minute, tiles, camera, workerReveal } =
    compiled.at(frame);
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
            const position =
              (((frame / format.fps) * 0.65 * rate) /
                Math.max(1, incoming ?? 0, outgoing ?? 0) +
                offset) %
              1;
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
        viewBox="0 0 1200 620"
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
        <svg
          x="0"
          y="130"
          width="1200"
          height="380"
          viewBox={`${camera.x - 600 / camera.zoom} ${camera.y - 190 / camera.zoom} ${1200 / camera.zoom} ${380 / camera.zoom}`}
          data-queue-camera={camera.zoom}
          overflow="hidden"
        >
          {phase.rates ? metric(144, "ARRIVALS", incoming) : null}
          {phase.rates ? metric(1056, "COMPLETIONS", outgoing) : null}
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
          {/* Keep the original consumer and reveal the additional illustrative
            worker as a separate participant, not a replacement icon. */}
          <g data-queue-workers="true">
            {workerReveal === 0 ? (
              flow(890, 966, outgoing, 306)
            ) : (
              <g data-worker-fanout="true" opacity={0.45 + 0.55 * workerReveal}>
                <path
                  d="M890 306H926V266H966 M926 306V364H966"
                  fill="none"
                  stroke={accent}
                  strokeWidth="3"
                  strokeLinejoin="round"
                />
                <path
                  d="M958 259L966 266L958 273 M958 357L966 364L958 371"
                  fill="none"
                  stroke={accent}
                  strokeWidth="3"
                />
                {phase.focus === "workers" && workerReveal > 0.95
                  ? [266, 364].map((y, index) => {
                      const p =
                        ((frame / format.fps) * 0.75 + index * 0.42) % 1;
                      return (
                        <rect
                          key={y}
                          x={928 + p * 24}
                          y={y - 7}
                          width="14"
                          height="14"
                          rx="3"
                          fill={accent}
                          data-concurrent-example="true"
                        />
                      );
                    })
                  : null}
                {phase.rates && outgoing && outgoing > 0 ? (
                  <rect
                    x={930 + (((frame / format.fps) * 0.7) % 1) * 24}
                    y={
                      (Math.floor((frame / format.fps) * 0.7) % 2 === 0
                        ? 266
                        : 364) - 7
                    }
                    width="14"
                    height="14"
                    rx="3"
                    fill={accent}
                  />
                ) : null}
              </g>
            )}
            <g transform={`translate(966 ${mix(244, 224, workerReveal)})`}>
              <rect
                width="180"
                height={mix(137, 84, workerReveal)}
                rx="14"
                fill={foreground}
                fillOpacity=".035"
                stroke={foreground}
                strokeOpacity=".35"
              />
              <DiagramObjectGlyph
                kind="server"
                x={mix(50, 13, workerReveal)}
                y={10}
                size={mix(80, 57, workerReveal)}
                color={foreground}
              />
              {workerReveal > 0.5
                ? label(119, 48, "Worker A", 17)
                : label(90, 115, "Consumer")}
            </g>
            {workerReveal > 0 ? (
              <g
                data-worker-reveal={workerReveal}
                opacity={workerReveal}
                transform={`translate(${966 + 36 * (1 - workerReveal)} 322)`}
              >
                <rect
                  width="180"
                  height="84"
                  rx="14"
                  fill={foreground}
                  fillOpacity=".035"
                  stroke={accent}
                  strokeOpacity=".7"
                />
                <DiagramObjectGlyph
                  kind="server"
                  x={13}
                  y={10}
                  size={57}
                  color={foreground}
                />
                {label(119, 48, "Worker B", 17)}
              </g>
            ) : null}
          </g>
          {phase.focus === "database" ? (
            <g data-queue-bottleneck="true">
              <path
                d="M1146 266H1170V421H1081 M1056 406V421H1081"
                stroke="#F3C16B"
                strokeWidth="3"
                fill="none"
                strokeDasharray="5 5"
              />
              <DiagramObjectGlyph
                kind="database"
                x={1031}
                y={416}
                size={50}
                color="#F3C16B"
              />
              {label(1056, 488, "Shared database", 16)}
            </g>
          ) : null}
        </svg>
        <g transform="translate(54 512)">
          <text fill={accent} fontSize="15" fontWeight="700">
            {phase.rates ? "ILLUSTRATIVE SIMULATION" : "SIMULATION PAUSED"}
          </text>
          <text y="33" fill={foreground} fontSize="29" fontWeight="650">
            {phase.rates
              ? `${phase.rates.arrivals - phase.rates.completions >= 0 ? "+" : "−"}${Math.abs(phase.rates.arrivals - phase.rates.completions)} jobs / min`
              : phase.focus === "workers"
                ? "Separate jobs, concurrent workers"
                : phase.focus === "database"
                  ? "Shared capacity can limit parallel work"
                  : "Work can wait without blocking a caller"}
          </text>
          <text y="62" fill={foreground} opacity=".72" fontSize="16">
            Simulated elapsed time: {minute.toFixed(1)} min · not production
            telemetry
          </text>
        </g>
      </svg>
      {caption ? <CaptionLayer text={caption.text} format={format} /> : null}
    </div>
  );
}
