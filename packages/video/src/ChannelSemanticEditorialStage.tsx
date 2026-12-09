import type {
  compileChannelSemanticChoreographyV1,
  compileChannelSemanticPlanV1,
  VideoFormat,
} from "@framepilot/schemas";
import { ExpressiveIllustratedAssetV1 } from "./ExpressiveIllustratedAssetV1.tsx";
import { fitWholeWords } from "./AutomaticStoryVisualV1.tsx";
import { BrandCaption } from "./BrandComposition.tsx";
import { activeCaption } from "./CaptionLayer.tsx";
import { subtitleLayout, themeTokens } from "./layout.ts";

type Composition = ReturnType<typeof compileChannelSemanticPlanV1>;
type Motion = ReturnType<
  ReturnType<typeof compileChannelSemanticChoreographyV1>["at"]
>;

type Placement = { x: number; y: number; scale: number; labelWidth: number };

// Separate opt-in presentation. Hard cuts are intentional: a detail shot
// reallocates space instead of magnifying the previous card composition.
export function ChannelSemanticEditorialStage({
  composition,
  motion,
  format,
  frame,
  burnedIn,
}: {
  composition: Composition;
  motion: Motion;
  format: VideoFormat;
  frame: number;
  burnedIn: boolean;
}) {
  const current = composition.at(frame);
  const theme = composition.profile.theme;
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const palette = { background, foreground, accent };
  const portrait = format.height > format.width;
  const width = portrait ? 675 : 1200;
  const stageHeight = burnedIn ? subtitleLayout(format).top : format.height;
  const height = (width * stageHeight) / format.width;
  const phase = composition.phases[motion.captionIndex];
  const active = phase !== undefined && frame < phase.activeEndFrame;
  const event = current.event;
  const count = current.objects.length;
  const focus = motion.focus;
  const shot = motion.shot;
  const eventShot = shot === "event" && event !== null;
  const detailShot = shot === "focus" && focus !== null;
  const recap = shot === "recap";
  const objects = current.objects;
  const caption = burnedIn
    ? activeCaption(composition.source.captions, frame, format.fps)
    : undefined;

  function placement(i: number): Placement {
    if (detailShot) {
      if (i === focus)
        return {
          x: width * (portrait ? 0.5 : 0.32),
          y: height * (portrait ? 0.28 : 0.37),
          scale: portrait ? 0.94 : 0.88,
          labelWidth: width * 0.5,
        };
      const others = objects.map((_, n) => n).filter((n) => n !== focus);
      const n = others.indexOf(i);
      if (portrait)
        return {
          x: width * ((n + 0.5) / others.length),
          y: height * 0.54,
          scale: Math.min(0.42, 1.4 / others.length),
          labelWidth: (width * 0.85) / others.length,
        };
      return {
        x: width * (0.59 + ((n + 0.5) * 0.38) / others.length),
        y: height * 0.38,
        scale: Math.min(0.55, 1.25 / others.length),
        labelWidth: (width * 0.35) / others.length,
      };
    }
    if (eventShot) {
      const first = Math.min(event.from, event.to);
      const second = Math.max(event.from, event.to);
      if (i === first || i === second)
        return {
          x: width * (i === first ? 0.22 : 0.78),
          y: height * (portrait ? 0.29 : 0.34),
          scale: portrait ? 0.78 : 0.76,
          labelWidth: width * 0.35,
        };
      const others = objects
        .map((_, n) => n)
        .filter((n) => n !== first && n !== second);
      return {
        x:
          width *
          (portrait
            ? (others.indexOf(i) + 0.5) / others.length
            : 0.36 + ((others.indexOf(i) + 0.5) * 0.28) / others.length),
        y: height * (portrait ? 0.54 : 0.36),
        scale: portrait ? 0.43 : 0.34,
        labelWidth: (width * (portrait ? 0.85 : 0.25)) / others.length,
      };
    }
    const columns = portrait ? 2 : count;
    const row = Math.floor(i / columns);
    const inRow = Math.min(columns, count - row * columns);
    return {
      x: width * (((i % columns) + 0.5 + (columns - inRow) / 2) / columns),
      y: height * (portrait ? 0.25 + row * 0.25 : recap ? 0.42 : 0.35),
      scale: portrait ? 0.7 : Math.min(0.75, 2.5 / count),
      labelWidth: (width * 0.85) / columns,
    };
  }

  function label(
    value: string,
    x: number,
    y: number,
    availableWidth: number,
    size: number,
    maxLines = 1,
    color = foreground,
  ) {
    const fitted = fitWholeWords(value, availableWidth, size, maxLines);
    return fitted.lines.map((line, i) => (
      <text
        key={i}
        x={x}
        y={y + i * (fitted.size + 5)}
        textAnchor="middle"
        fontSize={fitted.size}
        fontWeight={700}
        fill={color}
      >
        {line}
      </text>
    ));
  }

  const reverse = event !== null && event.from > event.to;
  const left = width * 0.12;
  const right = width * 0.88;
  const from = reverse ? right : left;
  const to = reverse ? left : right;
  const laneY = height * 0.72;
  const lost = event?.kind === "lost" && current.progress >= 0.5;
  const packet =
    from +
    (to - from) * Math.min(event?.kind === "lost" ? 0.5 : 1, current.progress);
  const arrowBack = reverse ? 14 : -14;
  const title =
    recap && current.annotation ? current.annotation : composition.plan.title;

  return (
    <div
      data-semantic-editorial="1"
      data-editorial-shot={shot}
      style={{
        position: "relative",
        width: format.width,
        height: format.height,
        overflow: "hidden",
        backgroundColor: background,
      }}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: format.width,
          height: stageHeight,
          fontFamily,
        }}
        role="img"
        aria-label={composition.plan.title}
      >
        <rect width={width} height={height} fill={background} />
        {label(title, width / 2, height * 0.09, width * 0.86, 36, 2)}
        {objects.map((object, i) => {
          const p = placement(i);
          const clock = motion.clocks[i];
          // Presentation-only pulse: it never changes the authored state or
          // synthesizes a transfer. Waiting-clock animation runs in parallel.
          const pulsing =
            active &&
            ["waiting", "recovering", "processing"].includes(object.state) &&
            object.kind !== "clock";
          const pulse = pulsing
            ? 0.5 + 0.5 * Math.sin((frame / format.fps) * Math.PI * 2)
            : 0;
          const primary = detailShot && i === focus;
          const state = object.state.replaceAll("-", " ");
          return (
            <g
              key={object.id}
              data-editorial-object={object.id}
              data-semantic-state={object.state}
              data-editorial-scale={p.scale}
            >
              {(primary || pulsing) && (
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={(120 + 8 * pulse) * p.scale}
                  fill={accent}
                  fillOpacity={0.05 + 0.025 * pulse}
                  stroke={accent}
                  strokeOpacity={primary ? 0.65 : 0.2 + 0.4 * pulse}
                  strokeWidth={3}
                  data-editorial-pulse={pulsing ? pulse : undefined}
                />
              )}
              <g transform={`translate(${p.x} ${p.y}) scale(${p.scale})`}>
                {clock !== null && clock !== undefined ? (
                  <g data-semantic-clock-progress={clock}>
                    <circle
                      r={94}
                      fill={background}
                      stroke={accent}
                      strokeWidth={5}
                    />
                    <circle
                      r={102}
                      fill="none"
                      stroke={accent}
                      strokeWidth={5}
                      strokeDasharray={`${clock * 2 * Math.PI * 102} ${2 * Math.PI * 102}`}
                      transform="rotate(-90)"
                    />
                    {Array.from({ length: 12 }, (_, n) => (
                      <path
                        key={n}
                        d="M0 -88 V-77"
                        transform={`rotate(${n * 30})`}
                        stroke={foreground}
                        strokeWidth={3}
                      />
                    ))}
                    <path
                      d="M0 0 V-70"
                      transform={`rotate(${clock * 360})`}
                      stroke={accent}
                      strokeWidth={7}
                      strokeLinecap="round"
                    />
                    <circle r={7} fill={foreground} />
                  </g>
                ) : (
                  <ExpressiveIllustratedAssetV1
                    {...palette}
                    kind={object.kind}
                  />
                )}
              </g>
              {label(
                object.label,
                p.x,
                p.y + 120 * p.scale + 20,
                p.labelWidth,
                primary ? 30 : 23,
              )}
              {object.state !== "neutral" &&
                label(
                  state,
                  p.x,
                  p.y + 120 * p.scale + 45,
                  p.labelWidth,
                  22,
                  1,
                  accent,
                )}
            </g>
          );
        })}
        {event && (
          <g
            data-semantic-event={event.kind}
            data-semantic-direction={
              reverse ? "right-to-left" : "left-to-right"
            }
          >
            {label(
              objects[reverse ? event.to : event.from]!.label +
                (reverse ? " ← " : " → ") +
                objects[reverse ? event.from : event.to]!.label,
              width / 2,
              laneY - 22,
              width * 0.8,
              27,
            )}
            <path
              d={`M${from} ${laneY} H${to} m${arrowBack} -10 l${-arrowBack} 10 ${arrowBack} 10`}
              fill="none"
              stroke={accent}
              strokeWidth={4}
              strokeDasharray={
                event.kind === "expected" || lost ? "9 7" : undefined
              }
            />
            {event.kind !== "expected" && !lost && (
              <circle
                data-semantic-packet="true"
                cx={packet}
                cy={laneY}
                r={13}
                fill={accent}
                stroke={foreground}
              />
            )}
            {lost && (
              <g
                data-semantic-loss="true"
                transform={`translate(${width / 2} ${laneY})`}
                stroke={foreground}
                strokeWidth={4}
              >
                <circle r={20} fill={background} />
                <path d="M-9 -9 L9 9 M9 -9 L-9 9" />
              </g>
            )}
            {label(
              event.label +
                " · " +
                (event.kind === "expected"
                  ? "expected"
                  : lost
                    ? "lost"
                    : current.progress === 1
                      ? "delivered"
                      : "in transit"),
              width / 2,
              laneY + 36,
              width * 0.85,
              25,
              1,
              accent,
            )}
          </g>
        )}
        {current.annotation && !recap && (
          <g data-semantic-annotation={current.annotation}>
            {label(
              current.annotation,
              width / 2,
              height * 0.88,
              width * 0.86,
              30,
              2,
            )}
          </g>
        )}
        {motion.captionIndex >= 0 && (
          <g data-editorial-progress={motion.captionIndex}>
            <rect
              x={width * 0.1}
              y={height * 0.96}
              width={width * 0.8}
              height={4}
              rx={2}
              fill={foreground}
              opacity={0.15}
            />
            <rect
              x={width * 0.1}
              y={height * 0.96}
              width={
                (width * 0.8 * (motion.captionIndex + 1)) / motion.captionCount
              }
              height={4}
              rx={2}
              fill={accent}
            />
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
