import { useId } from "react";
import {
  ChannelSemanticPlanV1Schema,
  type VideoFormat,
  type compileChannelSemanticPlanV1,
} from "@framepilot/schemas";
import exemplar from "../../../examples/qualification/fp060-authored-story-exemplar.json" with { type: "json" };
import { Core, ToolBay, workspaceRoute } from "./SystemWorkspace.tsx";
import { ServiceRack } from "./CinematicMechanismWorld.tsx";
import { BrandCaption } from "./BrandComposition.tsx";
import { activeCaption } from "./CaptionLayer.tsx";
import { fitWholeWords } from "./AutomaticStoryVisualV1.tsx";
import { subtitleLayout } from "./layout.ts";

type Compiled = ReturnType<typeof compileChannelSemanticPlanV1>;
type Point = readonly [number, number];
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const plan = ChannelSemanticPlanV1Schema.parse(exemplar.plan);

// This is an explicitly authored, source-bound reference, not a generic AI renderer.
export function validateStoryExemplar(composition: Compiled) {
  const identity = exemplar.sourceIdentity;
  const source = composition.source;
  if (
    source.version !== identity.version ||
    source.revisionId !== identity.revisionId ||
    source.sceneId !== identity.sceneId ||
    source.audioAssetId !== identity.audioAssetId ||
    source.audioSha256 !== identity.audioSha256 ||
    source.audioDurationMs !== identity.audioDurationMs ||
    source.fps !== identity.fps ||
    source.durationInFrames !== identity.durationInFrames ||
    source.captions.length !== exemplar.beats.length ||
    source.captions.some((c, i) => {
      const b = exemplar.beats[i]!;
      return (
        c.id !== b.captionId ||
        c.startMs !== b.startMs ||
        c.endMs !== b.endMs ||
        c.text !== b.text
      );
    }) ||
    JSON.stringify(composition.plan) !== JSON.stringify(plan)
  ) {
    throw new Error(
      "Authored story exemplar requires its exact retained source and separate authored plan.",
    );
  }
}

export function storyExemplarFrame(composition: Compiled, frame: number) {
  const phaseIndex = composition.phases.findIndex(
    (p) => frame >= p.startFrame && frame < p.endFrame,
  );
  const index =
    phaseIndex < 0
      ? exemplar.beats.length - 1
      : Math.min(phaseIndex, exemplar.beats.length - 1);
  const beat = exemplar.beats[index]!;
  const progress = clamp(
    ((frame / composition.source.fps) * 1000 - beat.startMs) /
      (beat.endMs - beat.startMs),
  );
  const state = composition.at(frame);
  let transfer: {
    from: number;
    to: number;
    progress: number;
    payload: string;
  } | null = null;
  if (beat.kind === "request" && state.event)
    transfer = {
      from: state.event.from,
      to: state.event.to,
      progress: state.progress,
      payload: "REQUEST",
    };
  if (beat.kind === "return" && state.event)
    transfer = {
      from: state.event.from,
      to: state.event.to,
      progress: state.progress,
      payload: "STATUS",
    };
  if (beat.kind === "fetch") {
    const step = exemplar.fetchSubsteps.find(
      (s) => progress >= s.start && progress <= s.end,
    );
    if (step)
      transfer = {
        from: step.from,
        to: step.to,
        progress: clamp((progress - step.start) / (step.end - step.start)),
        payload: step.payload,
      };
  }
  return { beat, progress, state, transfer };
}

export function storyNetworkLayout(portrait: boolean) {
  const width = portrait ? 720 : 1200;
  const height = portrait ? 960 : 550;
  const positions = portrait
    ? [165, 440, 715].map((y) => ({ x: 315, y, scale: 0.8 }))
    : [210, 600, 990].map((x) => ({ x, y: 242, scale: 0.87 }));
  return { width, height, positions };
}

// Docking rails are drawn as part of the equipment. Every transfer begins
// and ends at the corresponding visible rail socket, not an arbitrary offset.
export function storyNetworkRoute(
  portrait: boolean,
  from: number,
  to: number,
): Point[] {
  const { positions } = storyNetworkLayout(portrait);
  if (!positions[from] || !positions[to] || Math.abs(from - to) !== 1)
    throw new Error("Exemplar supports adjacent network connections only.");
  if (from > to) return storyNetworkRoute(portrait, to, from).reverse();
  const a = positions[from]!,
    b = positions[to]!;
  return portrait
    ? [
        [a.x + 155, a.y + 84],
        [610, a.y + 84],
        [610, b.y + 84],
        [b.x + 155, b.y + 84],
      ]
    : [
        [a.x + 155, a.y + 84],
        [b.x - 155, b.y + 84],
      ];
}

export function StoryExemplar({
  composition,
  format,
  frame,
  burnedIn,
}: {
  composition: Compiled;
  format: VideoFormat;
  frame: number;
  burnedIn: boolean;
}) {
  validateStoryExemplar(composition);
  const id = useId();
  const portrait = format.height > format.width;
  const { width, height, positions } = storyNetworkLayout(portrait);
  const { beat, progress, state, transfer } = storyExemplarFrame(
    composition,
    frame,
  );
  const theme = composition.profile.theme;
  const accent = theme.accent,
    ink = theme.foreground,
    amber = "#F2BC83",
    green = "#91D6AD";
  const elapsed = frame / format.fps;
  const caption = burnedIn
    ? activeCaption(composition.source.captions, frame, format.fps)
    : undefined;
  const stageHeight = burnedIn ? subtitleLayout(format).top : format.height;
  const text = (
    value: string,
    x: number,
    y: number,
    maxWidth: number,
    size = 30,
    color = ink,
    lines = 1,
  ) => {
    const fitted = fitWholeWords(value, maxWidth, size, lines);
    return fitted.lines.map((line, i) => (
      <text
        key={i}
        x={x}
        y={y + i * (fitted.size + 5)}
        fill={color}
        fontSize={fitted.size}
        fontWeight="650"
        textAnchor="middle"
      >
        {line}
      </text>
    ));
  };
  const card = (
    x: number,
    y: number,
    w: number,
    h: number,
    color = accent,
    emphasis = true,
  ) => (
    <rect
      x={x - w / 2}
      y={y - h / 2}
      width={w}
      height={h}
      rx="15"
      fill="#152C40"
      stroke={color}
      strokeWidth={emphasis ? 3 : 1.5}
      opacity={emphasis ? 1 : 0.72}
    />
  );
  const doc = (x: number, y: number, color = accent) => (
    <g transform={`translate(${x} ${y})`}>
      <path
        d="M-34 -43H18L34 -27V43H-34Z"
        fill="#294A5C"
        stroke={color}
        strokeWidth="3"
      />
      <path
        d="M18 -43V-27H34M-21 -12H20M-21 1H12M-21 14H20"
        fill="none"
        stroke={color}
        strokeWidth="3"
        strokeLinecap="round"
      />
    </g>
  );
  const arrow = (a: Point, b: Point, color = accent) => {
    const angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    return (
      <g stroke={color} strokeWidth="4" fill="none">
        <path d={`M${a[0]} ${a[1]}L${b[0]} ${b[1]}`} />
        <path
          d="M-12 -8L0 0L-12 8"
          transform={`translate(${b[0]} ${b[1]}) rotate(${angle})`}
        />
      </g>
    );
  };
  const check = (x: number, y: number, color = green) => (
    <g
      transform={`translate(${x} ${y})`}
      stroke={color}
      fill="none"
      strokeWidth="6"
      strokeLinecap="round"
    >
      <circle r="26" strokeWidth="3" />
      <path d="M-12 0L-3 10L13 -12" />
    </g>
  );
  const artwork = (index: number, busy: boolean) =>
    index === 0 ? (
      <Core
        accent={accent}
        awake={busy}
        elapsed={elapsed}
        portrait={portrait}
      />
    ) : index === 1 ? (
      <ToolBay accent={accent} busy={busy} elapsed={elapsed} done={false} />
    ) : (
      <ServiceRack accent={accent} busy={busy} elapsed={elapsed} done={false} />
    );

  function choice() {
    const decision = beat.kind === "decision";
    const selected = progress >= (decision ? 0.32 : 0.48);
    const origin = portrait ? [360, 195] : [255, 277];
    const slots = portrait
      ? [450, 625, 800].map((y) => [360, y])
      : [155, 275, 395].map((y) => [855, y]);
    const labels = ["Check status", "Inspect logs", "Wait"];
    return (
      <g data-story-insert={beat.kind}>
        <g transform={`translate(${origin[0]} ${origin[1]}) scale(1.05)`}>
          {artwork(0, true)}
        </g>
        {text(
          decision ? "Controller" : "Agent",
          origin[0]!,
          origin[1]! + 121,
          260,
          32,
        )}
        {slots.map(([x, y], i) => {
          const active = selected && i === 0;
          const sx = portrait ? 95 : 445;
          const sy = portrait ? 350 : origin[1]!;
          return (
            <g key={i} opacity={selected && !active ? 0.52 : 1}>
              {portrait ? (
                <path
                  d={`M360 325H95V${y}H140`}
                  stroke={active ? green : "#55768A"}
                  fill="none"
                  strokeWidth={active ? 4 : 2}
                />
              ) : (
                <path
                  d={`M${sx} ${sy}H540V${y}H665`}
                  stroke={active ? green : "#55768A"}
                  fill="none"
                  strokeWidth={active ? 4 : 2}
                />
              )}
              {card(
                x!,
                y!,
                portrait ? 440 : 380,
                100,
                active ? green : accent,
                active,
              )}
              {text(labels[i]!, x!, y! + 10, 290, 34, active ? green : ink)}
              {active && check(x! + (portrait ? 184 : 151), y!, green)}
            </g>
          );
        })}
      </g>
    );
  }
  function operation() {
    const centers: Point[] = portrait
      ? [
          [360, 185],
          [360, 465],
          [360, 745],
        ]
      : [
          [215, 260],
          [600, 260],
          [985, 260],
        ];
    const [a, b, c] = centers as [Point, Point, Point];
    const arrived = progress >= 0.65;
    return (
      <g data-story-insert="operation">
        {arrow(
          portrait ? [a[0], a[1] + 94] : [a[0] + 135, a[1]],
          portrait ? [b[0], b[1] - 120] : [b[0] - 140, b[1]],
        )}
        {arrow(
          portrait ? [b[0], b[1] + 112] : [b[0] + 140, b[1]],
          portrait ? [c[0], c[1] - 94] : [c[0] - 135, c[1]],
          arrived ? green : "#55768A",
        )}
        {card(a[0], a[1], 260, 180)}
        {doc(a[0], a[1] - 16)}
        {text("Input", a[0], a[1] + 67, 220, 32)}
        <g transform={`translate(${b[0]} ${b[1]}) scale(1.25)`}>
          {artwork(1, true)}
        </g>
        {text("Operation", b[0], b[1] + 112, 270, 32)}
        {card(c[0], c[1], 260, 180, arrived ? green : accent)}
        {arrived ? check(c[0], c[1] - 16) : doc(c[0], c[1] - 16, "#55768A")}
        {text("Output", c[0], c[1] + 67, 220, 32, arrived ? green : ink)}
      </g>
    );
  }
  function goal() {
    const a: Point = portrait ? [360, 235] : [235, 270];
    const b: Point = portrait ? [360, 650] : [855, 270];
    const moving = clamp(progress * 2);
    const q: Point = portrait
      ? [360, 365 + moving * 150]
      : [415 + moving * 200, 270];
    return (
      <g data-story-insert="goal">
        {card(a[0], a[1], portrait ? 480 : 385, 220)}
        {doc(a[0], a[1] - 40)}
        {text(
          "Is the service available?",
          a[0],
          a[1] + 58,
          portrait ? 420 : 340,
          32,
          ink,
          2,
        )}
        {arrow(
          portrait ? [360, 345] : [430, 270],
          portrait ? [360, 525] : [650, 270],
        )}
        <g transform={`translate(${q[0]} ${q[1]}) scale(.55)`}>{doc(0, 0)}</g>
        <g transform={`translate(${b[0]} ${b[1]}) scale(1.3)`}>
          {artwork(0, true)}
        </g>
        {text("Goal assigned", b[0], b[1] + 145, 350, 34)}
      </g>
    );
  }
  function network() {
    return (
      <g data-story-insert="network">
        {[0, 1].map((i) => {
          const route = storyNetworkRoute(portrait, i, i + 1);
          const d = route
            .map(([x, y], j) => (j ? "L" : "M") + x + " " + y)
            .join(" ");
          return (
            <path
              key={i}
              d={d}
              fill="none"
              stroke="#416274"
              strokeWidth="5"
              strokeLinejoin="round"
            />
          );
        })}
        {positions.map((p, i) => {
          const o = state.objects[i]!;
          const engaged = transfer
            ? transfer.from === i || transfer.to === i
            : beat.kind === "fetch" && i === 2;
          return (
            <g
              key={o.id}
              data-story-actor={o.id}
              transform={`translate(${p.x} ${p.y})`}
            >
              <g transform={`scale(${p.scale})`}>{artwork(i, engaged)}</g>
              <rect
                x="-155"
                y="75"
                width="310"
                height="18"
                rx="8"
                fill="#263F52"
                stroke={engaged ? accent : "#668291"}
                strokeWidth="2"
              />
              {(portrait ? [155] : [-155, 155]).map((x) => (
                <circle
                  key={x}
                  cx={x}
                  cy="84"
                  r="8"
                  fill="#0B1C2A"
                  stroke={engaged ? accent : "#668291"}
                  strokeWidth="3"
                />
              ))}
              {text(
                o.label,
                portrait ? -130 : 0,
                portrait ? 119 : 132,
                portrait ? 320 : 355,
                32,
              )}
              {engaged &&
                text(
                  i === 2 && beat.kind === "fetch"
                    ? "QUERY / STATUS"
                    : o.state.toUpperCase(),
                  portrait ? -130 : 0,
                  portrait ? 148 : 161,
                  portrait ? 310 : 330,
                  22,
                  accent,
                )}
            </g>
          );
        })}
        {transfer &&
          (() => {
            const route = storyNetworkRoute(
              portrait,
              transfer.from,
              transfer.to,
            );
            const d = route
              .map(([x, y], i) => (i ? "L" : "M") + x + " " + y)
              .join(" ");
            const point = workspaceRoute(route, transfer.progress);
            const tip = workspaceRoute(route, 0.84);
            const color = transfer.payload === "STATUS" ? green : accent;
            return (
              <g
                data-story-transfer={transfer.from + ":" + transfer.to}
                data-story-payload={transfer.payload}
              >
                <path
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth="5"
                  strokeLinejoin="round"
                />
                <path
                  d="M-11 -7L0 0L-11 7"
                  fill="none"
                  stroke={color}
                  strokeWidth="4"
                  transform={`translate(${tip.x} ${tip.y}) rotate(${tip.angle})`}
                />
                <g transform={`translate(${point.x} ${point.y})`}>
                  <rect
                    x="-40"
                    y="-17"
                    width="80"
                    height="34"
                    rx="6"
                    fill={color}
                    stroke="#0B1928"
                    strokeWidth="2"
                  />
                  <text
                    y="6"
                    textAnchor="middle"
                    fill="#0B1928"
                    fontSize="16"
                    fontWeight="700"
                  >
                    {transfer.payload}
                  </text>
                </g>
              </g>
            );
          })()}
        {beat.kind === "fetch" &&
          !transfer &&
          check(positions[2]!.x, positions[2]!.y - 115)}
        {beat.kind === "return" &&
          progress > 0.72 &&
          text(
            exemplar.illustrativeStatus.value + " · example",
            portrait ? 360 : 600,
            portrait ? 925 : 485,
            600,
            29,
            green,
          )}
      </g>
    );
  }
  function conclusion() {
    const a: Point = portrait ? [360, 245] : [320, 270],
      b: Point = portrait ? [360, 715] : [880, 270];
    const w = portrait ? 540 : 460;
    return (
      <g data-story-insert="conclusion">
        {card(a[0], a[1], w, 245, green)}
        {text("Observed data", a[0], a[1] - 72, w - 40, 34, green)}
        {check(a[0], a[1] - 9)}
        {text(
          exemplar.illustrativeStatus.value,
          a[0],
          a[1] + 58,
          w - 40,
          48,
          green,
        )}
        {text(
          exemplar.illustrativeStatus.qualifier,
          a[0],
          a[1] + 95,
          w - 40,
          25,
        )}
        {text("≠", width / 2, height / 2 + 12, 120, 70, amber)}
        {card(b[0], b[1], w, 245, amber)}
        {text(
          "Guaranteed availability?",
          b[0],
          b[1] - 65,
          w - 42,
          34,
          amber,
          2,
        )}
        <text
          x={b[0]}
          y={b[1] + 48}
          fill={amber}
          fontSize="100"
          fontWeight="700"
          textAnchor="middle"
        >
          ?
        </text>
        {text("More evidence needed", b[0], b[1] + 92, w - 40, 28)}
      </g>
    );
  }
  return (
    <div
      data-story-exemplar="v1"
      data-story-beat={beat.kind}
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
        aria-label={beat.title}
        fontFamily="system-ui, sans-serif"
      >
        <defs>
          <radialGradient id={id + "-bg"} cx=".5" cy=".45" r=".75">
            <stop stopColor="#20394A" />
            <stop offset="1" stopColor="#080F1D" />
          </radialGradient>
          <pattern
            id={id + "-grid"}
            patternUnits="userSpaceOnUse"
            width="56"
            height="32"
            patternTransform="rotate(-19) skewX(27)"
          >
            <path d="M0 32V0H56" fill="none" stroke="#8CB1BB" opacity=".16" />
          </pattern>
        </defs>
        <rect width={width} height={height} fill={`url(#${id}-bg)`} />
        <rect
          y={84}
          width={width}
          height={height - 84}
          fill={`url(#${id}-grid)`}
          opacity={beat.kind === "conclusion" ? 0.2 : 0.8}
        />
        {beat.kind === "choice" || beat.kind === "decision"
          ? choice()
          : beat.kind === "operation"
            ? operation()
            : beat.kind === "goal"
              ? goal()
              : beat.kind === "conclusion"
                ? conclusion()
                : network()}
        <rect width={width} height={80} fill="#101E30" opacity=".96" />
        {text(beat.title, width / 2, 49, width - 70, portrait ? 37 : 40)}
        {Array.from({ length: 8 }, (_, i) => (
          <rect
            key={i}
            x={width / 2 - 72 + i * 18}
            y={67}
            width="12"
            height="4"
            rx="2"
            fill={i === exemplar.beats.indexOf(beat) ? accent : "#416274"}
          />
        ))}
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
