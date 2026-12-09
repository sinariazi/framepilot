import type {
  VideoFormat,
  compileChannelSemanticPlanV1,
} from "@framepilot/schemas";
import { SEMANTIC_COMMUNICATION_KINDS } from "@framepilot/schemas";
import { ChannelSemanticObject } from "./ChannelSemanticObject.tsx";
import { BrandCaption } from "./BrandComposition.tsx";
import { activeCaption } from "./CaptionLayer.tsx";
import { fitWholeWords } from "./AutomaticStoryVisualV1.tsx";
import { themeTokens, sceneScale } from "./layout.ts";

type Composition = ReturnType<typeof compileChannelSemanticPlanV1>;
type Point = { x: number; y: number; scale: number };
type Shot = "overview" | "focus" | "transfer";

export function mechanismFrame(
  composition: Composition,
  frame: number,
  portrait: boolean,
) {
  const state = composition.at(frame);
  const count = state.objects.length;
  const phaseIndex = composition.phases.findIndex(
    (phase) => frame >= phase.startFrame && frame < phase.endFrame,
  );
  const phase = composition.phases[phaseIndex];
  const prior = composition.phases[phaseIndex - 1];
  const changed =
    phase?.states.flatMap((value, i) =>
      value !== (prior?.states[i] ?? "neutral") ? [i] : [],
    ) ?? [];
  const active = state.objects.flatMap((object, i) =>
    object.state === "processing" ? [i] : [],
  );
  const focus =
    phaseIndex <= 0
      ? undefined
      : changed.length === 1
        ? changed[0]
        : active.length === 1
          ? active[0]
          : undefined;
  const shot: Shot = state.event
    ? "transfer"
    : focus !== undefined
      ? "focus"
      : "overview";
  const width = portrait ? 720 : 1200;
  const height = portrait ? 1280 : 675;
  const positions: Point[] = [];
  if (state.event) {
    const { from, to } = state.event;
    positions[from] = portrait
      ? { x: 360, y: 310, scale: 0.8 }
      : { x: 280, y: 275, scale: 0.82 };
    positions[to] = portrait
      ? { x: 360, y: 700, scale: 0.8 }
      : { x: 920, y: 275, scale: 0.82 };
    state.objects
      .map((_, i) => i)
      .filter((i) => i !== from && i !== to)
      .forEach((i, order) => {
        positions[i] = {
          x: width * (order === 0 ? 0.32 : 0.68),
          y: height * 0.81,
          scale: 0.38,
        };
      });
  } else if (shot === "focus" && focus !== undefined) {
    positions[focus] = {
      x: width / 2,
      y: height * 0.37,
      scale: portrait ? 1.12 : 1,
    };
    const others = state.objects.map((_, i) => i).filter((i) => i !== focus);
    others.forEach((i, order) => {
      positions[i] = {
        x: (width * (order + 1)) / (others.length + 1),
        y: height * 0.78,
        scale: 0.38,
      };
    });
  } else {
    const columns = portrait || count === 4 ? 2 : count;
    const rows = Math.ceil(count / columns);
    state.objects.forEach((_, i) => {
      const row = Math.floor(i / columns);
      const inRow = Math.min(columns, count - row * columns);
      positions[i] = {
        x: (width * ((i % columns) + 1)) / (inRow + 1),
        y: rows === 1 ? height * 0.45 : height * (0.32 + row * 0.43),
        scale: portrait ? 0.75 : rows === 1 ? 0.78 : 0.52,
      };
    });
  }
  return { state, positions, shot, focus, width, height };
}

// This preview consumes the existing authenticated semantic plan only. The
// derived topology cannot add actors, edges, states or narration events.
export function mechanismTopology(composition: Composition) {
  const endpoints = new Set<string>(SEMANTIC_COMMUNICATION_KINDS);
  const actors = composition.plan.objects.flatMap((object, i) =>
    endpoints.has(object.kind) ? [i] : [],
  );
  if (actors.length < 2)
    throw new Error(
      "Mechanism preview requires two communication participants.",
    );
  const edges = new Map<string, { from: number; to: number }>();
  for (const phase of composition.phases) {
    if (phase.event) {
      const { from, to } = phase.event;
      edges.set(from + ":" + to, { from, to });
    }
  }
  return { actors, edges: [...edges.values()] };
}

export function MechanismWorld({
  composition,
  format,
  frame,
  burnedIn,
}: {
  composition: Composition;
  format: VideoFormat;
  frame: number;
  burnedIn: boolean;
}) {
  mechanismTopology(composition);
  const portrait = format.height > format.width;
  const { state, positions, shot, width, height } = mechanismFrame(
    composition,
    frame,
    portrait,
  );
  const theme = composition.profile.theme;
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const caption = burnedIn
    ? activeCaption(composition.source.captions, frame, format.fps)
    : undefined;
  const event = state.event;
  const label = (
    value: string,
    x: number,
    y: number,
    available: number,
    size: number,
    color = foreground,
  ) => {
    const fitted = fitWholeWords(value, available, size, 2);
    return fitted.lines.map((line, i) => (
      <text
        key={i}
        x={x}
        y={y + i * (fitted.size + 4)}
        textAnchor="middle"
        fill={color}
        fontSize={fitted.size}
        fontWeight="650"
      >
        {line}
      </text>
    ));
  };
  const transfer = event
    ? (() => {
        const a = positions[event.from]!;
        const b = positions[event.to]!;
        const distance = Math.hypot(b.x - a.x, b.y - a.y);
        const dx = (b.x - a.x) / distance;
        const dy = (b.y - a.y) / distance;
        const start = {
          x: a.x + dx * 112 * a.scale,
          y: a.y + dy * 112 * a.scale,
        };
        const end = {
          x: b.x - dx * 112 * b.scale,
          y: b.y - dy * 112 * b.scale,
        };
        const lost = event.kind === "lost" && state.progress >= 0.5;
        const progress =
          event.kind === "lost"
            ? Math.min(0.5, state.progress)
            : state.progress;
        const x = start.x + (end.x - start.x) * progress;
        const y = start.y + (end.y - start.y) * progress;
        return (
          <g
            data-mechanism-transfer={event.from + ":" + event.to}
            data-event-kind={event.kind}
          >
            <path
              d={`M${start.x} ${start.y} L${end.x} ${end.y}`}
              fill="none"
              stroke={accent}
              strokeWidth="5"
              strokeDasharray={
                event.kind === "expected" || lost ? "12 8" : undefined
              }
              opacity=".7"
            />
            <path
              d={`M${end.x - dx * 22 - dy * 10} ${end.y - dy * 22 + dx * 10} L${end.x} ${end.y} L${end.x - dx * 22 + dy * 10} ${end.y - dy * 22 - dx * 10}`}
              fill="none"
              stroke={accent}
              strokeWidth="5"
            />
            {event.kind !== "expected" && !lost && (
              <g
                data-mechanism-packet="true"
                transform={`translate(${x} ${y})`}
              >
                <circle
                  r="19"
                  fill={background}
                  stroke={accent}
                  strokeWidth="4"
                />
                <rect
                  x="-8"
                  y="-6"
                  width="16"
                  height="12"
                  rx="2"
                  fill={accent}
                />
              </g>
            )}
            {lost && (
              <g
                data-mechanism-loss="true"
                transform={`translate(${x} ${y})`}
                stroke={foreground}
                strokeWidth="5"
              >
                <circle r="19" fill={background} />
                <path d="M-8 -8 L8 8 M8 -8 L-8 8" />
              </g>
            )}
            {label(
              event.label,
              portrait ? width * 0.76 : width / 2,
              portrait ? height * 0.39 : 219,
              portrait ? 220 : 320,
              portrait ? 26 : 28,
              accent,
            )}
          </g>
        );
      })()
    : null;
  return (
    <div
      data-mechanism-world="v1"
      data-mechanism-shot={shot}
      style={{
        position: "relative",
        width: format.width,
        height: format.height,
        background,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          transform: `scale(${sceneScale(format, burnedIn)})`,
          transformOrigin: "top center",
        }}
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          height="100%"
          fontFamily={fontFamily}
          role="img"
          aria-label={composition.plan.title}
        >
          <rect width={width} height={height} fill={background} />
          <ellipse
            cx={width / 2}
            cy={height * 0.48}
            rx={width * 0.46}
            ry={height * 0.39}
            fill={accent}
            opacity=".035"
          />
          {label(
            state.annotation ?? composition.plan.title,
            width / 2,
            portrait ? 95 : 65,
            width * 0.83,
            portrait ? 42 : 38,
          )}
          {transfer}
          {state.objects.map((object, i) => {
            const p = positions[i]!;
            const isProcessing = object.state === "processing";
            const color = [
              "uncertain",
              "waiting",
              "timed-out",
              "failed",
            ].includes(object.state)
              ? "#F2BC83"
              : accent;
            return (
              <g
                key={object.id}
                data-mechanism-actor={object.id}
                data-mechanism-state={object.state}
                transform={`translate(${p.x} ${p.y})`}
              >
                <ellipse
                  cy={91 * p.scale}
                  rx={124 * p.scale}
                  ry={30 * p.scale}
                  fill={color}
                  opacity=".09"
                />
                <g transform={`scale(${p.scale})`}>
                  {isProcessing && (
                    <ellipse
                      cy="91"
                      rx={132 + 8 * Math.sin((frame / format.fps) * 5)}
                      ry="32"
                      fill="none"
                      stroke={color}
                      strokeWidth="3"
                      opacity=".8"
                    />
                  )}
                  <ChannelSemanticObject
                    kind={object.kind}
                    background={background}
                    foreground={foreground}
                    accent={accent}
                  />
                </g>
                {label(
                  object.label,
                  0,
                  133 * p.scale + 15,
                  Math.min(width * 0.29, 270),
                  p.scale < 0.5 ? 21 : 29,
                )}
                {object.state !== "neutral" &&
                  label(
                    object.state.replaceAll("-", " "),
                    0,
                    133 * p.scale + (p.scale < 0.5 ? 64 : 82),
                    210,
                    19,
                    color,
                  )}
              </g>
            );
          })}
        </svg>
      </div>
      {caption && (
        <BrandCaption
          text={caption.text}
          format={format}
          theme={theme}
          style={composition.profile.captions}
        />
      )}
    </div>
  );
}
