import { useId } from "react";
import type {
  VideoFormat,
  compileChannelSemanticPlanV1,
} from "@framepilot/schemas";
import { SEMANTIC_COMMUNICATION_KINDS } from "@framepilot/schemas";
import {
  Core,
  ToolBay,
  ContextBay,
  workspaceRoute,
} from "./SystemWorkspace.tsx";
import { CinematicProp } from "./CinematicProp.tsx";
import { ChannelSemanticObject } from "./ChannelSemanticObject.tsx";
import { BrandCaption } from "./BrandComposition.tsx";
import { activeCaption } from "./CaptionLayer.tsx";
import { fitWholeWords } from "./AutomaticStoryVisualV1.tsx";
import { ease, mix } from "./cinematic-motion.ts";
import { subtitleLayout } from "./layout.ts";

type Compiled = ReturnType<typeof compileChannelSemanticPlanV1>;
type SemanticState = ReturnType<Compiled["at"]>;
type Transfer = Pick<SemanticState, "event" | "progress">;
type Point = readonly [number, number];
type Position = { x: number; y: number; scale: number };
type Camera = { x: number; y: number; zoom: number };
type Shot = {
  mode: "overview" | "focus" | "transfer";
  indices: number[];
  camera: Camera;
};

// World coordinates depend only on roster and orientation, never on a cue,
// event direction, camera or playback history.
export function cinematicMechanismLayout(
  composition: Compiled,
  portrait: boolean,
) {
  const count = composition.plan.objects.length;
  const width = portrait ? 720 : 1200;
  const height = portrait ? 960 : 550;
  const positions: Position[] = composition.plan.objects.map((_, i) => {
    if (portrait) {
      const row = Math.floor(i / 2);
      return {
        x: 190 + (i % 2) * 340,
        y: count === 2 ? 445 : 260 + row * 420,
        scale: 0.84,
      };
    }
    return {
      x: (1200 * (i + 0.5)) / count,
      y: 272,
      scale: count === 4 ? 0.7 : count === 3 ? 0.9 : 1.05,
    };
  });
  return { width, height, positions };
}

// Route on a shared world-space corridor, not through intermediate equipment.
// A response on the same connection traverses precisely the reversed path.
export function cinematicMechanismRoute(
  positions: Position[],
  from: number,
  to: number,
  portrait: boolean,
): Point[] {
  if (from === to || !positions[from] || !positions[to])
    throw new Error("Invalid cinematic mechanism connection.");
  if (from > to)
    return cinematicMechanismRoute(positions, to, from, portrait).reverse();
  const a = positions[from]!;
  const b = positions[to]!;
  if (portrait) {
    if (a.y === b.y)
      return [
        [a.x + 145 * a.scale, a.y],
        [b.x - 145 * b.scale, b.y],
      ];
    const signA = a.x <= 360 ? 1 : -1;
    const signB = b.x <= 360 ? 1 : -1;
    const ax = a.x + signA * 145 * a.scale;
    const bx = b.x + signB * 145 * b.scale;
    return [
      [ax, a.y],
      [360, a.y],
      [360, b.y],
      [bx, b.y],
    ];
  }
  if (to === from + 1)
    return [
      [a.x + 145 * a.scale, a.y],
      [b.x - 145 * b.scale, b.y],
    ];
  return [
    [a.x, a.y - 120 * a.scale],
    [a.x, 106],
    [b.x, 106],
    [b.x, b.y - 120 * b.scale],
  ];
}

export function cinematicMechanismFrame(
  composition: Compiled,
  frame: number,
  portrait: boolean,
  directed?: Transfer,
) {
  const state = { ...composition.at(frame), ...directed };
  const { width, height, positions } = cinematicMechanismLayout(
    composition,
    portrait,
  );
  const full: Camera = { x: width / 2, y: height / 2, zoom: 1 };
  const phases = composition.phases;
  const active = phases.findIndex(
    (p) => frame >= p.startFrame && frame < p.endFrame,
  );
  function shotAt(index: number): Shot {
    const p = phases[index];
    if (!p) return { mode: "overview", indices: [], camera: full };
    const prior = phases[index - 1];
    const changed = p.states.flatMap((s, i) =>
      s !== (prior?.states[i] ?? "neutral") ? [i] : [],
    );
    const processing = p.states.flatMap((s, i) =>
      s === "processing" ? [i] : [],
    );
    const focus =
      changed.length === 1
        ? changed[0]
        : processing.length === 1
          ? processing[0]
          : undefined;
    const event = index === active ? state.event : p.event;
    const indices = event
      ? [event.from, event.to].sort((a, b) => a - b)
      : index > 0 && focus !== undefined
        ? [focus]
        : [];
    if (!indices.length) return { mode: "overview", indices, camera: full };
    const selected = indices.map((i) => positions[i]!);
    const route = event
      ? cinematicMechanismRoute(positions, event.from, event.to, portrait)
      : [];
    const left =
      Math.min(
        ...selected.map((v) => v.x - 180 * v.scale),
        ...route.map((v) => v[0]),
      ) - 24;
    const right =
      Math.max(
        ...selected.map((v) => v.x + 180 * v.scale),
        ...route.map((v) => v[0]),
      ) + 24;
    const top =
      Math.min(
        ...selected.map((v) => v.y - 150 * v.scale),
        ...route.map((v) => v[1]),
      ) - 24;
    const bottom =
      Math.max(
        ...selected.map((v) => v.y + 105 * v.scale + 52),
        ...route.map((v) => v[1]),
      ) + 24;
    const zoom = Math.max(
      1,
      Math.min(
        indices.length === 1 ? 1.43 : 1.22,
        width / (right - left),
        (height - 82) / (bottom - top),
      ),
    );
    const clamp = (v: number, limit: number) =>
      Math.max(limit / (2 * zoom), Math.min(limit - limit / (2 * zoom), v));
    return {
      mode: event ? "transfer" : "focus",
      indices,
      camera: {
        x: clamp((left + right) / 2, width),
        y: clamp((top + bottom) / 2 - 35 / zoom, height),
        zoom,
      },
    };
  }
  const shot = shotAt(active);
  const previous = shotAt(active - 1);
  // A transfer starts with both endpoints already in shot. Non-transfer
  // reframing is eased on the measured caption clock.
  const blend =
    state.event || active <= 0
      ? 1
      : ease(
          (frame - phases[active]!.startFrame) /
            Math.max(1, composition.source.fps * 0.55),
        );
  const camera = {
    x: mix(previous.camera.x, shot.camera.x, blend),
    y: mix(previous.camera.y, shot.camera.y, blend),
    zoom: mix(previous.camera.zoom, shot.camera.zoom, blend),
  };
  return { state, positions, width, height, shot, camera };
}

// A separately staged service uses a rack silhouette, not the tool bay.
export function ServiceRack({
  accent,
  busy,
  elapsed,
  done,
}: {
  accent: string;
  busy: boolean;
  elapsed: number;
  done: boolean;
}) {
  return (
    <g data-system-unit="external-server">
      <ellipse cx="0" cy="72" rx="112" ry="33" fill="#020710" opacity=".8" />
      <path
        d="M-83 -100L-22 -131 91 -100 28 -69Z"
        fill="#42616D"
        stroke="#688693"
        strokeWidth="2"
      />
      <path
        d="M-83 -100V67L28 96V-69Z"
        fill="#233F50"
        stroke="#517083"
        strokeWidth="2"
      />
      <path
        d="M28 -69L91 -100V66L28 96Z"
        fill="#102535"
        stroke="#517083"
        strokeWidth="2"
      />
      {Array.from({ length: 4 }, (_, i) => {
        const y = -78 + i * 36;
        const lit = done || (busy && Math.floor(elapsed * 4) % 4 === i);
        return (
          <g key={i}>
            <path
              d={`M-71 ${y}L15 ${y + 22}V${y + 47}L-71 ${y + 25}Z`}
              fill="#0C1928"
              stroke="#60818C"
              strokeWidth="2"
            />
            <circle
              cx="-57"
              cy={y + 14}
              r="4"
              fill={lit ? accent : "#547080"}
            />
            <path
              d={`M-42 ${y + 18}l43 11`}
              stroke={accent}
              strokeWidth="3"
              opacity={lit ? 1 : 0.25}
            />
          </g>
        );
      })}
      <path
        d="M43 -59L78 -77M43 -44L78 -62M43 -29L78 -47"
        stroke="#7696A3"
        strokeWidth="2"
        opacity=".6"
      />
    </g>
  );
}

export function CinematicMechanismWorld({
  composition,
  format,
  frame,
  burnedIn,
  directed,
}: {
  composition: Compiled;
  format: VideoFormat;
  frame: number;
  burnedIn: boolean;
  directed?: Transfer;
}) {
  const id = useId();
  const portrait = format.height > format.width;
  const { state, positions, width, height, shot, camera } =
    cinematicMechanismFrame(composition, frame, portrait, directed);
  const theme = composition.profile.theme;
  const accent = theme.accent;
  const caption = burnedIn
    ? activeCaption(composition.source.captions, frame, format.fps)
    : undefined;
  const event = state.event;
  const elapsed = frame / format.fps;
  const communication = new Set<string>(SEMANTIC_COMMUNICATION_KINDS);
  const heading = event
    ? event.label.replaceAll("_", " ")
    : (state.annotation ??
      (frame < format.fps * 3 ? composition.plan.title : null));
  const label = (
    value: string,
    x: number,
    y: number,
    available: number,
    size: number,
    color = theme.foreground,
    maxLines = 1,
  ) => {
    const fitted = fitWholeWords(value, available, size, maxLines);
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
  const stageHeight = burnedIn ? subtitleLayout(format).top : format.height;
  const transfer = event
    ? (() => {
        const route = cinematicMechanismRoute(
          positions,
          event.from,
          event.to,
          portrait,
        );
        const path = route
          .map(([x, y], i) => (i ? "L" : "M") + x + " " + y)
          .join(" ");
        const lost = event.kind === "lost" && state.progress >= 0.5;
        const point = workspaceRoute(
          route,
          event.kind === "lost"
            ? Math.min(0.5, state.progress)
            : state.progress,
        );
        const tip = workspaceRoute(route, 0.88);
        const color = event.kind === "delivered" ? accent : "#F2BC83";
        return (
          <g
            data-cinematic-mechanism-transfer={event.from + ":" + event.to}
            data-event-kind={event.kind}
          >
            <path
              d={path}
              fill="none"
              stroke="#050D19"
              strokeWidth="15"
              strokeLinejoin="round"
            />
            <path
              d={path}
              fill="none"
              stroke={color}
              strokeWidth="4"
              strokeLinejoin="round"
              strokeDasharray={
                event.kind === "expected" || lost ? "9 7" : undefined
              }
            />
            <path
              d="M-9 -7L0 0L-9 7"
              fill="none"
              stroke={color}
              strokeWidth="3"
              transform={`translate(${tip.x} ${tip.y}) rotate(${tip.angle})`}
            />
            {event.kind !== "expected" && !lost && (
              <g
                data-cinematic-mechanism-packet="true"
                transform={`translate(${point.x} ${point.y})`}
              >
                <rect
                  x="-18"
                  y="-13"
                  width="36"
                  height="26"
                  rx="5"
                  fill={color}
                  stroke={theme.foreground}
                  strokeWidth="2"
                />
                <path
                  d="M-9 -5H9M-9 2H5M-9 8H1"
                  stroke="#101E30"
                  strokeWidth="2"
                />
              </g>
            )}
            {lost && (
              <g
                data-cinematic-mechanism-loss="true"
                transform={`translate(${point.x} ${point.y})`}
                stroke={color}
                strokeWidth="4"
              >
                <circle r="19" fill="#101E30" />
                <path d="M-8 -8L8 8M8 -8L-8 8" />
              </g>
            )}
          </g>
        );
      })()
    : null;
  return (
    <div
      data-cinematic-mechanism="v1"
      data-cinematic-mechanism-shot={shot.mode}
      style={{
        position: "relative",
        width: format.width,
        height: format.height,
        background: theme.background,
        overflow: "hidden",
      }}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width={format.width}
        height={stageHeight}
        role="img"
        aria-label={composition.plan.title}
        fontFamily="system-ui, sans-serif"
      >
        <defs>
          <radialGradient id={id + "-space"} cx=".5" cy=".45" r=".75">
            <stop stopColor="#20394A" />
            <stop offset="1" stopColor="#080F1D" />
          </radialGradient>
          <pattern
            id={id + "-floor"}
            patternUnits="userSpaceOnUse"
            width="56"
            height="32"
            patternTransform="rotate(-19) skewX(27)"
          >
            <path
              d="M0 32V0H56"
              fill="none"
              stroke="#8CB1BB"
              strokeWidth="1"
              opacity=".22"
            />
            <circle r="1.5" fill="#7494A7" opacity=".35" />
          </pattern>
        </defs>
        <rect width={width} height={height} fill={`url(#${id}-space)`} />
        <g
          data-cinematic-mechanism-camera="true"
          transform={`translate(${width / 2} ${height / 2}) scale(${camera.zoom}) translate(${-camera.x} ${-camera.y})`}
        >
          <rect
            x={-width}
            y={height * 0.16}
            width={width * 3}
            height={height * 2}
            fill={`url(#${id}-floor)`}
          />
          <path
            d={`M-100 ${height * 0.85}L${width} ${height * 0.38}M0 ${height * 1.05}L${width + 100} ${height * 0.58}`}
            fill="none"
            stroke="#6D98A6"
            strokeWidth="2"
            opacity=".22"
          />
          {transfer}
          {state.objects.map((object, i) => {
            const p = positions[i]!;
            const processing = object.state === "processing";
            const done = object.state === "completed";
            const color = [
              "uncertain",
              "waiting",
              "failed",
              "timed-out",
            ].includes(object.state)
              ? "#F2BC83"
              : done
                ? "#91D6AD"
                : accent;
            const emphasized = !shot.indices.length || shot.indices.includes(i);
            return (
              <g
                key={object.id}
                data-cinematic-mechanism-actor={object.id}
                data-cinematic-mechanism-state={object.state}
                transform={`translate(${p.x} ${p.y})`}
                opacity={emphasized ? 1 : 0.48}
              >
                <g transform={`scale(${p.scale})`}>
                  {object.kind === "ai-agent" ? (
                    <Core
                      accent={color}
                      awake={processing}
                      elapsed={elapsed}
                      portrait={portrait}
                    />
                  ) : object.kind === "memory" || object.kind === "database" ? (
                    <ContextBay type={object.kind} />
                  ) : object.kind === "gateway" ||
                    object.kind === "queue" ||
                    object.kind === "sensor" ? (
                    <CinematicProp
                      kind={object.kind}
                      background={theme.background}
                      foreground={theme.foreground}
                      accent={color}
                    />
                  ) : object.kind === "server" ? (
                    <ServiceRack
                      accent={color}
                      busy={processing}
                      elapsed={elapsed}
                      done={done}
                    />
                  ) : communication.has(object.kind) ? (
                    <ToolBay
                      accent={color}
                      busy={processing}
                      elapsed={elapsed}
                      done={done}
                    />
                  ) : (
                    <ChannelSemanticObject
                      kind={object.kind}
                      background={theme.background}
                      foreground={theme.foreground}
                      accent={color}
                    />
                  )}
                </g>
                {label(
                  object.label,
                  0,
                  105 * p.scale + 19,
                  portrait ? 290 : width / positions.length - 24,
                  28,
                )}
                {object.state !== "neutral" &&
                  label(
                    object.state.replaceAll("-", " ").toUpperCase(),
                    0,
                    105 * p.scale + 47,
                    portrait ? 290 : width / positions.length - 24,
                    19,
                    color,
                  )}
              </g>
            );
          })}
        </g>
        {heading && (
          <g>
            <rect width={width} height={80} fill="#101E30" opacity=".91" />
            {label(
              heading,
              width / 2,
              32,
              width * 0.86,
              30,
              theme.foreground,
              2,
            )}
          </g>
        )}
      </svg>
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
