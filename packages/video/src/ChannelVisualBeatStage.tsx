import { useId } from "react";
import type {
  ChannelVisualBeatFrame,
  CinematicFrame,
  VideoFormat,
  compileChannelSemanticPlanV1,
} from "@framepilot/schemas";
import { BrandCaption } from "./BrandComposition.tsx";
import { activeCaption } from "./CaptionLayer.tsx";
import { ChannelSemanticObject } from "./ChannelSemanticObject.tsx";
import {
  CinematicMechanismWorld,
  ServiceRack,
} from "./CinematicMechanismWorld.tsx";
import { Core, ContextBay, ToolBay } from "./SystemWorkspace.tsx";
import { fitWholeWords } from "./AutomaticStoryVisualV1.tsx";
import { ease, mix } from "./cinematic-motion.ts";
import { subtitleLayout } from "./layout.ts";
import { ContextualVisualBeatStage } from "./ContextualVisualBeatStage.tsx";
import { CinematicEditorialStage } from "./CinematicEditorialStage.tsx";

type Composition = ReturnType<typeof compileChannelSemanticPlanV1>;
type Props = {
  composition: Composition;
  format: VideoFormat;
  frame: number;
  burnedIn: boolean;
  action: ChannelVisualBeatFrame;
  contextual?: boolean;
  world?: CinematicFrame;
};

// A closed component library shared across scenes, topics and orientations.
// No scene IDs, narration text matching or authored timing in this renderer.
export function ChannelVisualBeatStage(props: Props) {
  const { composition, format, frame, burnedIn, action, contextual, world } =
    props;
  const { beat, directed } = action;
  const fallback =
    beat.kind === "communication" ? (
      <CinematicMechanismWorld
        composition={composition}
        format={format}
        frame={frame}
        burnedIn={burnedIn}
        {...(directed ? { directed } : {})}
      />
    ) : (
      <IllustratedBeat {...props} world={contextual ? world : undefined} />
    );
  return contextual && world ? (
    <ContextualVisualBeatStage {...props} world={world} fallback={fallback} />
  ) : (
    fallback
  );
}

function IllustratedBeat({
  composition,
  format,
  frame,
  burnedIn,
  action,
  world,
}: Props) {
  const id = useId();
  const { beat, progress, state } = action;
  const { theme, captions } = composition.profile;
  const { background, foreground, accent } = theme;
  const palette = { background, foreground, accent };
  const tech =
    composition.profile.channel.thumbnailStyle === "technical-diagram";
  const portrait = format.height > format.width;
  const w = portrait ? 720 : 1200,
    h = portrait ? 960 : 550;
  const caption = burnedIn
    ? activeCaption(composition.source.captions, frame, format.fps)
    : undefined;
  const stageHeight = burnedIn ? subtitleLayout(format).top : format.height;
  const lift = ease(progress * 2.2);
  const focus = ease((progress - 0.18) * 2.2);
  const asset = (
    i: number,
    x: number,
    y: number,
    scale: number,
    opacity = 1,
  ) => {
    const object = state.objects[i]!;
    const work = object.state === "processing";
    const done = object.state === "completed";
    const elapsed = frame / format.fps;
    return (
      <g
        transform={`translate(${x} ${y}) scale(${scale})`}
        data-visual-beat-asset={object.kind}
        opacity={opacity}
      >
        {object.kind === "ai-agent" ? (
          <Core
            accent={accent}
            awake={work}
            elapsed={elapsed}
            portrait={portrait}
          />
        ) : object.kind === "tool" ? (
          <ToolBay accent={accent} busy={work} done={done} elapsed={elapsed} />
        ) : object.kind === "server" ? (
          <ServiceRack
            accent={accent}
            busy={work}
            done={done}
            elapsed={elapsed}
          />
        ) : object.kind === "memory" || object.kind === "database" ? (
          <ContextBay type={object.kind} />
        ) : (
          <ChannelSemanticObject kind={object.kind} {...palette} />
        )}
      </g>
    );
  };
  const label = (
    value: string,
    x: number,
    y: number,
    maxWidth: number,
    size: number,
    lines = 2,
  ) => {
    // Fit full words and reserve a fixed, component-specific text region.
    const fitted = fitWholeWords(value, maxWidth, size, lines);
    return (
      <g aria-label={value} data-visual-beat-label={value}>
        {fitted.lines.map((line, i) => (
          <text
            key={i}
            x={x}
            y={y + i * (fitted.size + 5)}
            fontSize={fitted.size}
            fill={foreground}
            fontWeight="680"
            textAnchor="middle"
          >
            {line}
          </text>
        ))}
      </g>
    );
  };
  const surface = (x: number, y: number, width: number, active: number) =>
    tech ? (
      <path
        d={`M${x - width / 2} ${y}l${width * 0.25} -49h${width * 0.75}l-${width * 0.25} 49z`}
        fill={accent}
        fillOpacity={0.06 + active * 0.16}
        stroke={accent}
        strokeOpacity={0.2 + active * 0.45}
        strokeWidth="2"
      />
    ) : (
      <ellipse
        cx={x}
        cy={y - 10}
        rx={width / 2}
        ry="31"
        fill={accent}
        fillOpacity={0.09 + active * 0.2}
      />
    );
  const focal = w / 2;
  let artwork;
  switch (beat.kind) {
    case "choice":
      artwork = beat.options.map((object, position) => {
        const x = w * (position === 0 ? 0.27 : 0.73);
        const y = h * (portrait ? (position === 0 ? 0.38 : 0.54) : 0.46);
        const selected = object === beat.selected;
        const emphasis = selected ? focus : 0;
        return (
          <g
            key={object}
            data-beat-option={object}
            data-beat-selected={selected}
          >
            <path
              d={`M${focal} ${h * 0.2}Q${x} ${h * 0.2} ${x} ${y - 112}`}
              stroke={accent}
              strokeWidth={2 + emphasis * 4}
              fill="none"
              strokeOpacity={0.28 + emphasis * 0.62}
            />
            {surface(x, y + 114, portrait ? 269 : 380, emphasis)}
            {asset(
              object,
              x,
              y - 10 * emphasis,
              (portrait ? 0.97 : 1.21) + 0.13 * emphasis,
              selected ? 1 : 1 - focus * 0.28,
            )}
            {label(
              state.objects[object]!.label,
              x,
              y + 144,
              w * 0.41,
              portrait ? 34 : 34,
            )}
          </g>
        );
      });
      break;
    case "goal": {
      const target = {
        x: w * (portrait ? 0.51 : 0.71),
        y: h * (portrait ? 0.58 : 0.49),
      };
      const slip = {
        x: mix(w * (portrait ? 0.39 : 0.22), target.x - 94, lift),
        y: mix(h * 0.31, target.y - 20, lift),
      };
      artwork = (
        <>
          <path
            d={`M${w * 0.22} ${h * 0.31}Q${target.x * 0.8} ${h * 0.29} ${target.x - 94} ${target.y - 20}`}
            fill="none"
            stroke={accent}
            strokeWidth="3"
            strokeDasharray="9 10"
            opacity={0.55}
          />
          {surface(target.x, target.y + 110, portrait ? 350 : 410, lift)}
          {asset(beat.actor, target.x, target.y, 1.32)}
          <g
            transform={`translate(${slip.x} ${slip.y}) rotate(${mix(-12, 0, lift)})`}
            data-beat-goal-slip="true"
          >
            <path
              d="M-46-38H28L46-20V39H-46Z"
              fill={background}
              stroke={accent}
              strokeWidth="5"
            />
            <path
              d="M28-38V-20H46M-28-14H15M-28 1H29M-28 17H20"
              fill="none"
              stroke={foreground}
              strokeWidth="3"
              strokeLinecap="round"
            />
          </g>
          {label(
            beat.assignment,
            w * 0.5,
            portrait ? 774 : 462,
            w * 0.79,
            portrait ? 40 : 37,
          )}
        </>
      );
      break;
    }
    case "operation": {
      const center = h * 0.49;
      const scan = ease(progress);
      artwork = (
        <>
          {surface(focal, center + 144, portrait ? 520 : 750, lift)}
          {beat.action === "assemble" &&
            [-1, 0, 1].map((n) => (
              <path
                key={n}
                d={`M-105 0L0 -47L105 0L0 47Z`}
                transform={`translate(${focal + n * 171 * (1 - lift)} ${center + 62 + n * 53 * (1 - lift)})`}
                fill={accent}
                fillOpacity=".13"
                stroke={accent}
                strokeOpacity=".57"
                strokeWidth="3"
              />
            ))}
          {asset(
            beat.object,
            focal,
            center - 30 * lift,
            portrait ? 1.64 + 0.14 * lift : 1.44 + 0.21 * lift,
          )}
          {beat.action === "inspect" && (
            <g
              transform={`translate(0 ${mix(center - 133, center + 89, scan)})`}
              opacity={0.25 + 0.64 * Math.sin(Math.PI * progress)}
            >
              <path
                d={`M${w * 0.24} 0H${w * 0.76}L${w * 0.71} 22H${w * 0.29}Z`}
                fill={accent}
                fillOpacity=".23"
              />
              <path
                d={`M${w * 0.24} 0H${w * 0.76}`}
                stroke={accent}
                strokeWidth="4"
              />
            </g>
          )}
          {beat.action === "complete" && (
            <ellipse
              cx={focal}
              cy={center + 83}
              rx={159 + 40 * lift}
              ry="23"
              fill="none"
              stroke={accent}
              strokeWidth="4"
              strokeDasharray="900"
              strokeDashoffset={(1 - lift) * 900}
              opacity={0.85}
            />
          )}
          {label(
            state.objects[beat.object]!.label,
            focal,
            center + 209,
            w * 0.8,
            portrait ? 40 : 37,
          )}
        </>
      );
      break;
    }
    case "evidence": {
      const a = {
        x: w * (portrait ? 0.46 : 0.28),
        y: h * (portrait ? 0.29 : 0.45),
      };
      const b = {
        x: w * (portrait ? 0.54 : 0.74),
        y: h * (portrait ? 0.73 : 0.45),
      };
      artwork = (
        <>
          <path
            d={`M${a.x} ${a.y}Q${w * 0.5} ${h * 0.48} ${b.x} ${b.y}`}
            fill="none"
            stroke={accent}
            strokeWidth="2"
            strokeDasharray="5 13"
            opacity=".35"
          />
          <path
            d={`M${portrait ? w * 0.15 : focal} ${portrait ? h * 0.51 : h * 0.17}${portrait ? "h" + w * 0.7 : "v" + h * 0.6}`}
            stroke={foreground}
            strokeWidth="1.5"
            opacity=".24"
          />
          {asset(beat.object, a.x, a.y, portrait ? 1.03 : 1.13)}
          {label(
            beat.observed,
            a.x,
            a.y + 134,
            portrait ? w * 0.73 : w * 0.39,
            portrait ? 33 : 35,
          )}
          <g
            opacity={0.55 + 0.45 * focus}
            transform={`translate(${b.x} ${b.y})`}
          >
            <circle
              r={53 + 21 * focus}
              fill={accent}
              fillOpacity=".08"
              stroke={accent}
              strokeWidth="2"
              strokeDasharray="8 8"
            />
            <path
              d="M-18-15C-20-45 35-45 24-11C20 0 2 2 1 16"
              fill="none"
              stroke={accent}
              strokeWidth="6"
              strokeLinecap="round"
            />
            <circle cy="34" r="4.5" fill={accent} />
          </g>
          {label(
            beat.limitation,
            b.x,
            b.y + 134,
            portrait ? w * 0.73 : w * 0.39,
            portrait ? 33 : 35,
          )}
        </>
      );
      break;
    }
    default:
      throw new Error("Unsupported illustrated visual beat.");
  }
  return (
    <div
      data-visual-beat={beat.kind}
      data-contextual-insert={world?.world}
      style={{
        position: "relative",
        width: format.width,
        height: format.height,
        background,
        overflow: "hidden",
      }}
    >
      {world && (
        <div aria-hidden="true" style={{ position: "absolute", inset: 0 }}>
          <CinematicEditorialStage
            world={world}
            composition={composition}
            format={format}
            frame={frame}
            burnedIn={false}
            hideWorldLabels
          />
        </div>
      )}
      <svg
        viewBox={`0 0 ${w} ${h}`}
        width={format.width}
        height={stageHeight}
        role="img"
        aria-label={composition.plan.title}
        fontFamily="system-ui, sans-serif"
        style={world ? { position: "relative" } : undefined}
      >
        <defs>
          <radialGradient id={id + "-light"} cx=".6" cy=".45" r=".7">
            <stop stopColor={accent} stopOpacity={tech ? 0.29 : 0.24} />
            <stop offset="1" stopColor={background} stopOpacity="0" />
          </radialGradient>
          <pattern
            id={id + "-texture"}
            width={tech ? 42 : 7}
            height={tech ? 28 : 7}
            patternUnits="userSpaceOnUse"
            patternTransform={tech ? "rotate(-18) skewX(26)" : undefined}
          >
            {tech ? (
              <path
                d="M0 28V0H42"
                fill="none"
                stroke={foreground}
                strokeOpacity=".09"
              />
            ) : (
              <circle
                r=".55"
                cx="3"
                cy="3"
                fill={foreground}
                fillOpacity=".16"
              />
            )}
          </pattern>
        </defs>
        <rect
          width={w}
          height={h}
          fill={background}
          fillOpacity={world ? 0.72 : undefined}
        />
        <rect width={w} height={h} fill={`url(#${id}-light)`} />
        {!world && <rect width={w} height={h} fill={`url(#${id}-texture)`} />}
        {!tech && (
          <path
            d={`M0 ${h * 0.81}Q${w * 0.5} ${h * 0.69} ${w} ${h * 0.84}V${h}H0Z`}
            fill={accent}
            fillOpacity=".12"
          />
        )}
        {artwork}
      </svg>
      {caption && (
        <BrandCaption
          text={caption.text}
          format={format}
          theme={theme}
          style={captions}
        />
      )}
    </div>
  );
}
