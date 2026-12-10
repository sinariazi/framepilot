import { useId } from "react";
import {
  cinematicSystemRole,
  type compileChannelSemanticPlanV1,
} from "@framepilot/schemas";
import { CinematicProp } from "./CinematicProp.tsx";
import { EquipmentHall } from "./CinematicScenery.tsx";
import type { WorldFrame } from "./CinematicEditorialStage.tsx";
import { ease, mix } from "./cinematic-motion.ts";
import { fitWholeWords } from "./AutomaticStoryVisualV1.tsx";
import type { StateDirectedWorkspaceShot } from "./state-directed-workspace.ts";

type Frame = WorldFrame<"system-workspace-v1" | "system-workspace-v2">;
type State = ReturnType<ReturnType<typeof compileChannelSemanticPlanV1>["at"]>;
type Point = readonly [number, number];

export function workspaceRoute(ports: readonly Point[], progress: number) {
  const lengths = ports
    .slice(1)
    .map(([x, y], i) => Math.hypot(x - ports[i]![0], y - ports[i]![1]));
  let distance = lengths.reduce((sum, length) => sum + length, 0) * progress;
  for (const [i, length] of lengths.entries()) {
    if (distance <= length || i === lengths.length - 1) {
      const [x, y] = ports[i]!,
        [toX, toY] = ports[i + 1]!;
      return {
        x: mix(x, toX, distance / length),
        y: mix(y, toY, distance / length),
        angle: (Math.atan2(toY - y, toX - x) * 180) / Math.PI,
      };
    }
    distance -= length;
  }
  throw new Error("Unusable workspace path.");
}

export function Core({
  accent,
  awake,
  elapsed,
  portrait,
}: {
  accent: string;
  awake: boolean;
  elapsed: number;
  portrait: boolean;
}) {
  return (
    <g data-system-unit="controller">
      <ellipse cx="9" cy="55" rx="178" ry="53" fill="#020710" opacity=".8" />
      <path
        d="M-148 6L23-66l150 60L1 67z"
        fill="#183045"
        stroke="#30495d"
        strokeWidth="2"
      />
      <path
        d="M-148 6v19L1 88V67zm149 61v21l172-72V-6z"
        fill="#0c1a2c"
        stroke="#314b60"
        strokeWidth="1.5"
      />
      <path
        d="M-123-7L11-64l126 51L1 45z"
        fill="#244357"
        stroke="#547b86"
        strokeWidth="2"
      />
      <path
        d="M-123-7v14L1 60V45zm124 52v15L137 3v-16z"
        fill="#11253a"
        stroke="#324758"
        strokeWidth="2"
      />
      <path
        d="M-101-4l98-42 106 40L3 36z"
        fill="#0e2232"
        stroke="#286577"
        strokeWidth="1.5"
      />
      {Array.from({ length: 7 }, (_, i) => {
        const x = -106 + i * 17;
        const lit = awake && Math.floor(elapsed * 4) % 7 === i;
        return (
          <g key={i} stroke={accent} fill="none" strokeOpacity={lit ? 1 : 0.32}>
            <path
              d={`M${x} -6l40-18 17 6m${24 - i * 5} ${51 - i * 2}l39-17 20 8`}
              strokeWidth={lit ? 3.2 : 1.6}
            />
            <circle
              cx={x}
              cy="-6"
              r={lit ? 4 : 2}
              fill={accent}
              stroke="none"
            />
          </g>
        );
      })}
      <path
        d="M-64-30l64-31 70 31L3 0z"
        fill="#233e56"
        stroke={accent}
        strokeOpacity=".8"
        strokeWidth="2"
      />
      <path
        d="M-64-30v14L3 15V0zM3 0v15l67-32v-13"
        fill="#142739"
        stroke={accent}
        strokeOpacity=".3"
        strokeWidth="2"
      />
      <path
        d="M-40-31l41-19 45 19L4-12z"
        fill={accent}
        opacity={awake ? 0.72 : 0.34}
      />
      <path
        d="M-17-31l17-8 21 8-17 9z"
        fill="#deeee5"
        opacity={awake ? 0.96 : 0.56}
      />
      <path
        d="M-116 26l98 41m64 0l82-36"
        fill="none"
        stroke="#56758b"
        strokeWidth="1.5"
      />
      <circle
        cx="142"
        cy="5"
        r="7"
        fill="#112638"
        stroke={accent}
        strokeWidth="2.5"
      />
      <circle
        cx="0"
        cy="81"
        r="7"
        fill="#112638"
        stroke={accent}
        strokeWidth="2.5"
        opacity={portrait ? 1 : 0.47}
      />
    </g>
  );
}

export function ToolBay({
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
    <g data-system-unit="tool">
      <ellipse cx="-5" cy="40" rx="121" ry="46" fill="#020609" opacity=".7" />
      <path
        d="M-99-6l156-23 42 46L-52 60z"
        fill="#254353"
        stroke="#385d69"
        strokeWidth="2"
      />
      <path
        d="M-99-6v15l47 65V60zm47 66v14l151-45V17z"
        fill="#0b1c2a"
        stroke="#264253"
        strokeWidth="2"
      />
      {[-113, -78, -43].map((y, i) => {
        const lit = done || (busy && Math.floor(elapsed * 3) % 3 === i);
        return (
          <g key={y} transform={`translate(0 ${y})`}>
            <path
              d="M-85 0l129-27 47 20-130 30z"
              fill="#42616d"
              stroke="#587581"
              strokeWidth="2"
            />
            <path
              d="M91-7v35l-130 31V23z"
              fill="#152b3c"
              stroke="#41606c"
              strokeWidth="2"
            />
            <path
              d="M-85 0v34l46 25V23z"
              fill="#244352"
              stroke="#476774"
              strokeWidth="2"
            />
            <circle cx="-67" cy="20" r="3.5" fill={lit ? accent : "#548090"} />
            <path
              d="M-18 32l82-19m-80 28l69-16"
              stroke={lit ? accent : "#587688"}
              strokeWidth={lit ? 3.3 : 2}
              opacity={lit ? 0.94 : 0.65}
              strokeLinecap="round"
            />
          </g>
        );
      })}
      <circle
        cx="-88"
        cy="22"
        r="7"
        fill="#0f2432"
        stroke={accent}
        strokeWidth="2.5"
      />
    </g>
  );
}

export function ContextBay({ type }: { type: "memory" | "database" }) {
  return (
    <g data-system-unit={type}>
      <path
        d="M-78 3L6-34l75 28L-4 32zM-78 3v14l74 30V32l85-38v15L-4 47"
        fill="#1b3544"
        stroke="#4b6778"
        strokeWidth="2"
      />
      {[-28, -10, 8].map((y) =>
        type === "memory" ? (
          <path
            key={y}
            d={`M-42 ${y}l58-24 47 18-56 24z`}
            fill="#2c6e6e"
            stroke="#6dacac"
            strokeWidth="2"
          />
        ) : (
          <ellipse
            key={y}
            cy={y}
            rx="37"
            ry="14"
            fill="#244d60"
            stroke="#6d9fac"
            strokeWidth="2"
          />
        ),
      )}
    </g>
  );
}

export function SystemWorkspace({
  shot,
  portrait,
  accent,
  title,
  state,
  direction,
  inspection,
  hideWorldLabels,
}: {
  shot: Frame;
  portrait: boolean;
  accent: string;
  title: string;
  state: State;
  direction?: StateDirectedWorkspaceShot;
  inspection?: { subject: "controller" | "tool"; progress: number };
  hideWorldLabels?: boolean;
}) {
  const id = useId();
  const paint = (name: string) => `url(#${id}-${name})`;
  const width = portrait ? 720 : 1152,
    height = portrait ? 1280 : 648;
  const midX = width / 2,
    midY = height * (portrait ? 0.38 : direction ? 0.43 : 0.51);
  const system: Point = portrait ? [298, 425] : [435, 351];
  const tool: Point = portrait ? [435, 751] : [879, 357];
  const cameras = {
    workspace: { x: midX, y: midY, zoom: 1 },
    controller: { x: system[0], y: system[1], zoom: portrait ? 1.28 : 1.42 },
    tool: { x: tool[0], y: tool[1] - 33, zoom: portrait ? 1.22 : 1.39 },
    exchange: {
      x: midX + (portrait ? -9 : 38),
      y: midY + (portrait ? 30 : 8),
      zoom: portrait ? 1.04 : 1.08,
    },
  };
  const directedCameras = {
    workspace: {
      x: portrait ? midX : (system[0] + tool[0]) / 2,
      y: portrait ? 560 : 335,
      zoom: portrait ? 1.02 : 1.15,
    },
    controller: {
      x: system[0],
      y: system[1] - 3,
      zoom: portrait ? 1.58 : 1.65,
    },
    tool: { x: tool[0], y: tool[1] - 25, zoom: portrait ? 1.52 : 1.52 },
    exchange: {
      x: portrait ? midX : (system[0] + tool[0]) / 2,
      y: portrait ? 560 : 335,
      zoom: portrait ? 1.04 : 1.18,
    },
  };
  const fromCamera =
    direction?.from ?? shot.previous?.camera ?? shot.shot.camera;
  const toCamera = direction?.to ?? shot.shot.camera;
  const cameraSet = direction ? directedCameras : cameras;
  const from = cameraSet[fromCamera];
  const to = cameraSet[toCamera];
  const t =
    direction?.mix ??
    (shot.world === "system-workspace-v2" &&
    state.event &&
    (shot.previous?.camera === "controller" || shot.previous?.camera === "tool")
      ? 1
      : ease(shot.progress(0.75)));
  const camera = {
    x: mix(from.x, to.x, t),
    y: mix(from.y, to.y, t),
    scale: mix(from.zoom, to.zoom, t) + (direction?.drift ?? 0),
  };
  const controller = state.objects.find(
    ({ kind }) => cinematicSystemRole(kind) === "processor",
  )!;
  const service = state.objects.find(
    ({ kind }) => cinematicSystemRole(kind) === "endpoint",
  )!;
  const additional = state.objects.filter(
    ({ kind }) => kind === "memory" || kind === "database",
  );
  const event = state.event;
  const returning = event
    ? state.objects[event.from]!.id === service.id
    : false;
  const start: Point = portrait
    ? [system[0], system[1] + 81]
    : [system[0] + 142, system[1] + 5];
  const end: Point = [tool[0] - 88, tool[1] + 22];
  const ports: Point[] = portrait
    ? [
        start,
        [start[0], 588],
        [end[0] - 48, 627],
        [end[0] - 48, end[1] - 17],
        end,
      ]
    : [start, [start[0] + 55, start[1] + 6], [end[0] - 43, end[1] - 6], end];
  const route = ports
    .map(([x, y], i) => `${i === 0 ? "M" : "L"}${x} ${y}`)
    .join(" ");
  const travelPorts = returning ? [...ports].reverse() : ports;
  const lost = event?.kind === "lost" && state.progress >= 0.5;
  const point = workspaceRoute(
    travelPorts,
    event?.kind === "lost" ? Math.min(0.5, state.progress) : state.progress,
  );
  const arrow = workspaceRoute(travelPorts, 0.82);
  const signalColor = returning ? "#f2bc83" : accent;
  const intake = ease(shot.progress(2));
  const origin: Point = portrait ? [171, 201] : [115, 324];
  const intakePort: Point = [system[0] - 111, system[1] - 8];
  const intakeRoute: Point[] = [
    origin,
    [origin[0] + 63, origin[1] - 8],
    [intakePort[0] - 37, intakePort[1] + 13],
    intakePort,
  ];
  const request = workspaceRoute(intakeRoute, intake);
  const showTitle =
    !shot.previous &&
    !shot.shot.intake &&
    !event &&
    (!direction || shot.elapsed < 2.25);
  const displayTitle = fitWholeWords(
    title,
    width * 0.81,
    portrait ? 57 : 48,
    2,
  );
  const callout = direction
    ? (state.annotation ?? event?.label.replaceAll("_", " "))
    : (event?.label ?? state.annotation);
  const displayCallout = callout
    ? fitWholeWords(callout, width * 0.81, portrait ? 31 : 27, 2)
    : null;
  const opacity = (unit: "controller" | "tool") => {
    const show = (camera: Frame["shot"]["camera"]) =>
      (camera === "controller" || camera === "tool") && camera !== unit
        ? 0.22
        : 1;
    return mix(show(fromCamera), show(toCamera), t);
  };
  const label = (name: string, y: number) => {
    const maxWidth = portrait ? 248 : 230;
    const size = Math.max(
      17,
      Math.min(
        portrait ? (direction ? 32 : 29) : direction ? 28 : 23,
        maxWidth / (name.length * 0.62),
      ),
    );
    const compact = size * name.length * 0.62 > maxWidth;
    return (
      <text
        y={y}
        fill="#e3ebeb"
        textAnchor="middle"
        fontSize={size}
        textLength={compact ? maxWidth : undefined}
        lengthAdjust={compact ? "spacingAndGlyphs" : undefined}
        fontWeight="650"
        fontFamily="system-ui"
      >
        {name}
      </text>
    );
  };
  const marks = "0,0 11,5 0,10 3,5";
  const stateColor = (value: State["objects"][number]["state"]) => {
    if (value === "uncertain" || value === "timed-out" || value === "waiting")
      return "#f2bc83";
    if (value === "failed") return "#f08c88";
    if (value === "completed") return "#91d6ad";
    return accent;
  };
  function activity(
    object: State["objects"][number],
    radius: number,
    y: number,
  ) {
    if (!direction) return null;
    const processing = object.state === "processing";
    const uncertain =
      object.state === "uncertain" ||
      object.state === "failed" ||
      object.state === "timed-out";
    const color = stateColor(object.state);
    const pulse = processing ? 0.5 + 0.5 * Math.sin(shot.elapsed * 5) : 0;
    return (
      <g data-workspace-activity={object.state} fill="none" stroke={color}>
        <ellipse
          cx="0"
          cy={y}
          rx={radius}
          ry={radius * 0.31}
          strokeWidth={processing ? 3 : uncertain ? 3 : 1.5}
          strokeDasharray={uncertain ? "6 5" : undefined}
          opacity={processing ? 0.4 + 0.45 * pulse : uncertain ? 0.82 : 0.22}
        />
        {processing && (
          <ellipse
            cx="0"
            cy={y}
            rx={radius + 8 + 12 * pulse}
            ry={(radius + 8 + 12 * pulse) * 0.31}
            opacity={0.45 * (1 - pulse)}
            strokeWidth="2"
          />
        )}
      </g>
    );
  }
  function status(object: State["objects"][number], y: number) {
    if (!direction || object.state === "neutral") return null;
    const color = stateColor(object.state);
    const text = object.state.replaceAll("-", " ").toUpperCase();
    const w = Math.max(76, text.length * 9 + 28);
    return (
      <g data-workspace-state={object.state} transform={`translate(0 ${y})`}>
        <rect
          x={-w / 2}
          y="-11"
          width={w}
          height="23"
          rx="11"
          fill="#101e30"
          stroke={color}
          strokeOpacity=".8"
        />
        <circle cx={-w / 2 + 11} cy="0" r="3" fill={color} />
        <text
          x="5"
          y="5"
          fontFamily="system-ui"
          textAnchor="middle"
          fill={color}
          fontWeight="650"
          fontSize="13"
        >
          {text}
        </text>
      </g>
    );
  }
  function scan(subject: "controller" | "tool") {
    if (inspection?.subject !== subject) return null;
    const span = subject === "controller" ? 127 : 92;
    const progress = ease(inspection.progress);
    return (
      <g
        data-workspace-scan={subject}
        transform={`translate(0 ${mix(-92, 48, progress)})`}
        opacity={0.22 + 0.7 * Math.sin(Math.PI * progress)}
      >
        <path
          d={`M${-span} 0H${span}l-9 12H${9 - span}Z`}
          fill={accent}
          fillOpacity=".29"
        />
        <path d={`M${-span} 0H${span}`} stroke={accent} strokeWidth="2" />
      </g>
    );
  }

  return (
    <svg
      width="100%"
      height="100%"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Layered system workspace"
      data-workspace-direction={direction ? toCamera : undefined}
    >
      <defs>
        <radialGradient id={`${id}-space`} cx=".53" cy=".49" r=".72">
          <stop stopColor="#182f43" />
          <stop offset=".68" stopColor="#0d1b2c" />
          <stop offset="1" stopColor="#070d1a" />
        </radialGradient>
        <linearGradient id={`${id}-hatch`} x2="0" y2="1">
          <stop stopColor="#7797a7" stopOpacity=".17" />
          <stop offset="1" stopColor="#7797a7" stopOpacity="0" />
        </linearGradient>
        <pattern
          id={`${id}-grid`}
          patternUnits="userSpaceOnUse"
          width="56"
          height="32"
          patternTransform="rotate(-19) skewX(27)"
        >
          <path
            d="M0 32V0H56"
            fill="none"
            stroke="#8cb1bb"
            strokeWidth="1"
            opacity=".17"
          />
          <circle r="1.7" fill="#7494a7" opacity=".34" />
        </pattern>
      </defs>
      <rect width={width} height={height} fill={paint("space")} />
      {shot.world === "system-workspace-v2" &&
        shot.backdrop === "equipment-hall-v1" && (
          <EquipmentHall width={width} height={height} accent={accent} />
        )}
      <g
        transform={`translate(${midX} ${midY}) scale(${camera.scale}) translate(${-camera.x} ${-camera.y})`}
      >
        <rect
          x={-width}
          y={height * 0.2}
          width={width * 3}
          height={height}
          fill={paint("grid")}
        />
        <path
          d={`M-100 ${height * 0.74}l${width} ${-height * 0.35} ${width * 0.53} ${height * 0.27} -${width} ${height * 0.35}z`}
          fill={paint("hatch")}
          opacity=".38"
        />
        <path
          d={`M-42 ${height * 0.76}L${width - 72} ${height * 0.43} M${width * 0.28} ${height * 0.87}L${width * 1.16} ${height * 0.58}`}
          fill="none"
          stroke="#70a9b5"
          opacity=".23"
          strokeWidth="1.5"
        />
        <path
          d={route}
          fill="none"
          stroke="#070f1c"
          strokeWidth="17"
          strokeLinejoin="round"
        />
        <path
          d={route}
          fill="none"
          stroke={event ? signalColor : "#3e7887"}
          strokeWidth={event ? 4 : 2.5}
          strokeLinejoin="round"
          strokeOpacity={event ? 0.9 : 0.66}
          strokeDasharray={
            event?.kind === "expected" || lost ? "8 7" : undefined
          }
        />
        <path
          d={route}
          fill="none"
          stroke="#79a1b5"
          strokeWidth="1.3"
          strokeLinejoin="round"
          transform="translate(0 6)"
          opacity=".34"
        />
        {shot.shot.intake && (
          <g data-workspace-intake="true">
            <path
              d={intakeRoute
                .map(([x, y], i) => `${i === 0 ? "M" : "L"}${x} ${y}`)
                .join(" ")}
              fill="none"
              stroke="#b89971"
              strokeDasharray="4 5"
              strokeWidth="1.8"
            />
            <g
              transform={`translate(${request.x} ${request.y})`}
              opacity={1 - 0.5 * intake}
            >
              <rect
                x="-20"
                y="-17"
                width="40"
                height="34"
                rx="5"
                fill="#eac58b"
              />
              <path
                d="M-10-9H8m-18 8H12m-22 8H4"
                stroke="#6b4c39"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </g>
          </g>
        )}
        {additional.map((object, i) => (
          <g
            key={object.kind}
            transform={`translate(${portrait ? 517 - i * 320 : 588 + i * 148} ${portrait ? 390 : 226})`}
            opacity={
              direction ? (toCamera === "workspace" ? 0.85 : 0.22) : undefined
            }
          >
            <ContextBay
              type={object.kind === "database" ? "database" : "memory"}
            />
            <text
              textAnchor="middle"
              y="75"
              fill="#bcbfba"
              fontSize="18"
              fontFamily="system-ui"
            >
              {object.label}
            </text>
          </g>
        ))}
        <g
          transform={`translate(${system[0]} ${system[1]})`}
          opacity={opacity("controller")}
        >
          {activity(controller, 185, 54)}
          {controller.kind === "gateway" ? (
            <g data-system-unit="gateway">
              <g transform="scale(1.18)">
                <CinematicProp
                  kind="gateway"
                  background="#142739"
                  foreground="#dbe4e6"
                  accent={accent}
                />
              </g>
              <path
                d={portrait ? "M0 64V81" : "M108 5H142"}
                stroke={accent}
                strokeWidth="4"
              />
              <circle
                cx={portrait ? 0 : 142}
                cy={portrait ? 81 : 5}
                r="7"
                fill="#142739"
                stroke={accent}
                strokeWidth="3"
              />
            </g>
          ) : (
            <Core
              accent={accent}
              awake={controller.state === "processing"}
              elapsed={shot.elapsed}
              portrait={portrait}
            />
          )}
          {scan("controller")}
          {!hideWorldLabels && opacity("controller") > 0.78 && (
            <>
              {label(controller.label, portrait ? -111 : direction ? 111 : 127)}
              {status(controller, portrait ? -86 : 136)}
            </>
          )}
        </g>
        <g
          transform={`translate(${tool[0]} ${tool[1]})`}
          opacity={opacity("tool")}
        >
          {activity(service, 130, 44)}
          {service.kind === "queue" || service.kind === "sensor" ? (
            <g data-system-unit={service.kind}>
              <CinematicProp
                kind={service.kind}
                background="#142739"
                foreground="#dbe4e6"
                accent={accent}
              />
              <circle
                cx="-88"
                cy="22"
                r="7"
                fill="#142739"
                stroke={accent}
                strokeWidth="3"
              />
            </g>
          ) : (
            <ToolBay
              accent={accent}
              busy={service.state === "processing"}
              elapsed={shot.elapsed}
              done={service.state === "completed"}
            />
          )}
          {scan("tool")}
          {!hideWorldLabels && opacity("tool") > 0.78 && (
            <>
              {label(service.label, direction ? 97 : 111)}
              {status(service, 122)}
            </>
          )}
        </g>
        {event && (
          <g data-system-transfer={`${event.from}:${event.to}`}>
            <polygon
              points={marks}
              fill={signalColor}
              transform={`translate(${arrow.x} ${arrow.y}) rotate(${arrow.angle}) translate(-5 -5)`}
            />
            {event.kind !== "expected" && !lost && (
              <g
                transform={`translate(${point.x} ${point.y}) rotate(${point.angle})${direction ? " scale(1.65)" : ""}`}
              >
                <rect
                  x="-22"
                  y="-13"
                  width="44"
                  height="26"
                  rx="8"
                  fill={signalColor}
                  opacity=".17"
                />
                <rect
                  x="-13"
                  y="-8"
                  width="26"
                  height="16"
                  rx="5"
                  fill={signalColor}
                  stroke="#f3f6e8"
                  strokeWidth="1.4"
                />
                <path
                  d="M-6 0h9"
                  stroke="#163044"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </g>
            )}
            {lost && (
              <g
                transform={`translate(${point.x} ${point.y})`}
                stroke="#f0bd90"
                strokeWidth="2.8"
              >
                <circle r="15" fill="#182739" />
                <path d="M-5-5l10 10M5-5l-10 10" />
              </g>
            )}
          </g>
        )}
      </g>
      {!hideWorldLabels && (
        <g fontFamily="system-ui">
          {showTitle && (
            <g
              opacity={
                direction
                  ? 1
                  : Math.max(0, 1 - ease((shot.elapsed - 4.7) / 1.3))
              }
            >
              <path
                d={`M${width * 0.076} ${height * 0.09}h39`}
                stroke={accent}
                strokeWidth="4"
              />
              {displayTitle.lines.map((line, i) => (
                <text
                  key={i}
                  x={width * 0.075}
                  y={height * 0.09 + (i + 1) * (displayTitle.size + 5)}
                  fill="#f3f2e8"
                  fontSize={displayTitle.size}
                  fontWeight="720"
                >
                  {line}
                </text>
              ))}
            </g>
          )}
          {displayCallout && !showTitle && (
            <g
              data-system-callout="upper"
              transform={`translate(${width * 0.076} ${height * 0.135})`}
            >
              <path
                d={`M0-12v${displayCallout.lines.length * (displayCallout.size + 5)}`}
                stroke={event ? signalColor : accent}
                strokeWidth="3"
              />
              {displayCallout.lines.map((line, i) => (
                <text
                  key={i}
                  x="16"
                  y={9 + i * (displayCallout.size + 5)}
                  fontSize={displayCallout.size}
                  fontWeight="600"
                  fill="#dbe4e6"
                >
                  {line}
                </text>
              ))}
            </g>
          )}
        </g>
      )}
    </svg>
  );
}
