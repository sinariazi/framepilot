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
import { fitText, subtitleLayout, themeTokens } from "./layout.ts";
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
    // Shot selection depends only on explicit semantic inputs, never
    // scene IDs, narration matching or an invented system outcome.
    const shot = phase.rates
      ? "rates"
      : phase.focus === "workers"
        ? "workers"
        : phase.focus === "database"
          ? "dependency"
          : phase.startBacklog > 0
            ? "backlog"
            : "overview";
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
      shot,
      workerReveal,
      minute: phase.startMinute + (phase.rates?.minutes ?? 0) * t,
      tiles: Array.from({ length: 12 }, (_, i) =>
        Math.max(0, Math.min(1, count / input.jobsPerTile - i)),
      ),
    };
  }
  return { format, theme, captions, durationInFrames, at };
}

// Each shot has its own safe composition. Object identity and simulated
// contents persist through the cuts, but a close-up is not a cropped dashboard.
export function QueueMechanism({
  input,
  frame,
}: {
  input: QueueMechanismProps;
  frame: number;
}) {
  const compiled = useMemo(() => compileQueueMechanism(input), [input]);
  const { format, theme, captions } = compiled;
  const { phase, t, count, minute, tiles, shot, workerReveal } =
    compiled.at(frame);
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const amber = "#F3C16B";
  const delta = phase.rates
    ? phase.rates.arrivals - phase.rates.completions
    : 0;
  const color = delta > 0 ? amber : accent;
  const caption = activeCaption(captions, frame, format.fps);
  const reveal = ease(t * Math.max(2, phase.frames / format.fps));
  const number = (n: number) => Math.round(n).toLocaleString("en-US");
  const text = (
    x: number,
    y: number,
    value: string,
    size = 26,
    fill = foreground,
    weight = 600,
    anchor: "start" | "middle" | "end" = "middle",
  ) => (
    <text
      x={x}
      y={y}
      fontSize={size}
      fill={fill}
      fontWeight={weight}
      textAnchor={anchor}
    >
      {value}
    </text>
  );
  const actor = (
    kind: "browser" | "server" | "database",
    x: number,
    y: number,
    size: number,
    label: string,
    opacity = 1,
  ) => (
    <g
      transform={`translate(${x} ${y})`}
      opacity={opacity}
      data-queue-actor={label}
    >
      <rect
        x={-size * 0.72}
        y={-size * 0.72}
        width={size * 1.44}
        height={size * 1.44}
        rx={size * 0.18}
        fill={foreground}
        fillOpacity=".045"
        stroke={foreground}
        strokeOpacity=".22"
        strokeWidth="2"
      />
      <DiagramObjectGlyph
        kind={kind}
        x={-size / 2}
        y={-size / 2}
        size={size}
        color={foreground}
      />
      {text(0, size * 0.72 + 33, label, 23)}
    </g>
  );
  const arrow = (points: [number, number][], tone = accent, opacity = 1) => {
    const end = points[points.length - 1]!;
    const prior = points[points.length - 2]!;
    const angle =
      (Math.atan2(end[1] - prior[1], end[0] - prior[0]) * 180) / Math.PI;
    return (
      <g opacity={opacity}>
        <polyline
          points={points.map(([x, y]) => `${x},${y}`).join(" ")}
          fill="none"
          stroke={tone}
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M-12 -9L0 0L-12 9"
          transform={`translate(${end[0]} ${end[1]}) rotate(${angle})`}
          fill="none"
          stroke={tone}
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    );
  };
  const packet = (x: number, y: number, key: number, tone = accent) => (
    <g key={key} transform={`translate(${x} ${y})`}>
      <rect x="-15" y="-10" width="30" height="20" rx="4" fill={tone} />
      <path d="M-8 -3H8M-8 3H4" stroke={background} strokeWidth="2" />
    </g>
  );
  const flow = (
    x1: number,
    x2: number,
    y: number,
    rate: number,
    maxRate: number,
  ) => (
    <g>
      {arrow(
        [
          [x1, y],
          [x2, y],
        ],
        accent,
        rate > 0 ? 1 : 0.35,
      )}
      {rate > 0
        ? [0, 0.5].map((offset, i) =>
            packet(
              mix(
                x1 + 16,
                x2 - 16,
                (((frame / format.fps) * 0.65 * rate) / Math.max(1, maxRate) +
                  offset) %
                  1,
              ),
              y,
              i,
            ),
          )
        : null}
    </g>
  );
  const queue = (
    x: number,
    y: number,
    w: number,
    h: number,
    detailed = true,
  ) => {
    const gap = w * 0.018;
    const tileW = (w * 0.9 - gap * 5) / 6;
    const tileH = (h * 0.6 - gap) / 2;
    return (
      <g
        transform={`translate(${x} ${y})`}
        data-queue-backlog={Math.round(count)}
      >
        <rect
          width={w}
          height={h}
          rx={18}
          fill={foreground}
          fillOpacity=".035"
          stroke={color}
          strokeWidth="3"
        />
        {text(
          w * 0.05,
          h * 0.17,
          "QUEUE",
          detailed ? 21 : 18,
          foreground,
          700,
          "start",
        )}
        {text(
          w * 0.95,
          h * 0.17,
          number(count) + " waiting",
          detailed ? 24 : 18,
          color,
          700,
          "end",
        )}
        {tiles.map((fraction, i) => {
          const tx = w * 0.05 + (i % 6) * (tileW + gap);
          const ty = h * 0.25 + Math.floor(i / 6) * (tileH + gap);
          return (
            <g key={i} data-queue-tile={i} data-tile-fill={fraction}>
              <rect
                x={tx}
                y={ty}
                width={tileW}
                height={tileH}
                rx="6"
                fill={foreground}
                fillOpacity=".045"
                stroke={foreground}
                strokeOpacity=".13"
              />
              {fraction > 0 ? (
                <rect
                  x={tx + 2}
                  y={ty + 2}
                  width={(tileW - 4) * fraction}
                  height={tileH - 4}
                  rx="4"
                  fill={color}
                />
              ) : null}
              {fraction >= 0.9 ? (
                <path
                  d={`M${tx + tileW * 0.22} ${ty + tileH * 0.35}h${tileW * 0.56}m${-tileW * 0.56} ${tileH * 0.22}h${tileW * 0.37}`}
                  fill="none"
                  stroke={background}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              ) : null}
            </g>
          );
        })}
      </g>
    );
  };
  const rateShot = () => {
    const rates = phase.rates!;
    const maxRate = Math.max(rates.arrivals, rates.completions, 1);
    const outgoing = workerReveal > 0;
    return (
      <>
        {text(265, 150, number(rates.arrivals), 64, accent, 750)}
        {text(265, 183, "arriving / min", 22)}
        {text(448, 150, "−", 48, foreground)}
        {text(600, 150, number(rates.completions), 64, accent, 750)}
        {text(600, 183, "completed / min", 22)}
        {text(760, 150, "=", 48)}
        {text(
          940,
          150,
          (delta >= 0 ? "+" : "−") + number(Math.abs(delta)),
          64,
          color,
          750,
        )}
        {text(940, 183, "backlog / min", 22)}
        <g transform="translate(0 10)">
          {actor("browser", 120, 330, 100, "Producer")}
          {flow(199, 300, 330, rates.arrivals, maxRate)}
          {queue(300, 225, 560, 210)}
          {outgoing ? (
            <g data-worker-fanout="true">
              {arrow([
                [860, 330],
                [925, 330],
                [925, 260],
                [995, 260],
              ])}
              {arrow([
                [925, 330],
                [925, 400],
                [995, 400],
              ])}
              {actor("server", 1040, 260, 54, "Worker A")}
              {actor("server", 1040, 400, 54, "Worker B", workerReveal)}
              {rates.completions > 0
                ? packet(
                    mix(943, 979, ((frame / format.fps) * 0.65) % 1),
                    Math.floor(frame / format.fps) % 2 === 0 ? 260 : 400,
                    0,
                  )
                : null}
            </g>
          ) : (
            <>
              {flow(860, 1000, 330, rates.completions, maxRate)}
              {actor("server", 1080, 330, 100, "Consumer")}
            </>
          )}
        </g>
      </>
    );
  };
  const overviewShot = () => (
    <>
      {actor("browser", 150, 275, 138, "Producer")}
      {arrow([
        [250, 275],
        [358, 275],
      ])}
      {queue(358, 160, 484, 230)}
      {arrow([
        [842, 275],
        [950, 275],
      ])}
      {actor("server", 1050, 275, 138, "Consumer")}
      {text(600, 451, "Temporary differences become waiting work", 32)}
    </>
  );
  const backlogShot = () => (
    <>
      {text(300, 229, number(count), 106, color, 750)}
      {text(300, 277, "jobs still waiting", 32)}
      {text(300, 329, "The work has not disappeared.", 23)}
      {queue(570, 126, 570, 300)}
      {text(855, 465, "Delayed work stays in the queue", 26)}
    </>
  );
  const workersShot = () => (
    <>
      {queue(64, 156, 436, 258)}
      {arrow([
        [500, 285],
        [655, 285],
        [655, 175],
        [852, 175],
      ])}
      {workerReveal > 0 ? (
        <g data-worker-fanout="true" opacity={workerReveal}>
          {arrow([
            [655, 285],
            [655, 365],
            [852, 365],
          ])}
          {actor("server", 930, 365, 96, "Worker B", workerReveal)}
        </g>
      ) : null}
      {actor("server", 930, 175, 96, "Worker A")}
      {workerReveal > 0.85
        ? [175, 365].map((y, i) =>
            packet(
              mix(670, 836, ((frame / format.fps) * 0.7 + i * 0.42) % 1),
              y,
              i,
            ),
          )
        : null}
      {text(282, 454, "Waiting work is conserved", 24)}
      {text(750, 506, "Separate messages · concurrent processing", 30)}
    </>
  );
  const dependencyShot = () => (
    <>
      {queue(44, 186, 360, 198, false)}
      <g data-worker-fanout="true">
        {arrow([
          [404, 285],
          [464, 285],
          [464, 175],
          [508, 175],
        ])}
        {arrow([
          [464, 285],
          [464, 385],
          [508, 385],
        ])}
        {actor("server", 590, 175, 102, "Worker A")}
        {actor("server", 590, 385, 102, "Worker B", workerReveal)}
      </g>
      <g data-queue-bottleneck="true">
        {arrow(
          [
            [664, 175],
            [785, 175],
            [785, 285],
            [870, 285],
          ],
          amber,
        )}
        {arrow(
          [
            [664, 385],
            [785, 385],
            [785, 285],
          ],
          amber,
        )}
        <circle
          cx="785"
          cy="285"
          r={12 + 5 * Math.sin(Math.PI * reveal)}
          fill={amber}
        />
        {actor("database", 1010, 285, 170, "Shared database")}
        {text(1010, 474, "Constrained capacity", 24, amber, 700)}
      </g>
      {text(600, 506, "More workers can compete for the same resource", 29)}
    </>
  );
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
        viewBox="0 0 1200 550"
        role="img"
        aria-label="Illustrative queue throughput and backlog"
        data-queue-shot={shot}
        style={{
          width: "100%",
          height: subtitleLayout(format).top,
          display: "block",
        }}
      >
        {text(48, 27, "SYSTEMS OF TOMORROW", 14, accent, 700, "start")}
        {text(
          48,
          83,
          phase.title,
          fitText(phase.title, 1104, 48, 40),
          foreground,
          750,
          "start",
        )}
        {shot === "rates"
          ? rateShot()
          : shot === "overview"
            ? overviewShot()
            : shot === "backlog"
              ? backlogShot()
              : shot === "workers"
                ? workersShot()
                : dependencyShot()}
        {shot === "workers" || shot === "dependency"
          ? null
          : text(
              600,
              516,
              shot === "rates"
                ? `Illustrative time: ${minute.toFixed(1)} min  ·  full tile = ${input.jobsPerTile} jobs`
                : `Illustrative example  ·  full tile = ${input.jobsPerTile} jobs`,
              20,
              foreground,
              500,
            )}
        {shot === "workers" || shot === "dependency"
          ? text(
              600,
              540,
              `SIMULATION PAUSED · full tile = ${input.jobsPerTile} jobs`,
              16,
              foreground,
              500,
            )
          : null}
        {shot === "backlog"
          ? text(600, 540, "SIMULATION PAUSED", 15, accent, 650)
          : null}
      </svg>
      {caption ? <CaptionLayer text={caption.text} format={format} /> : null}
    </div>
  );
}
