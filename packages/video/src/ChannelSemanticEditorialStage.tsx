import type {
  compileChannelSemanticChoreographyV1,
  compileChannelSemanticPlanV1,
  VideoFormat,
  EditorialLayoutSelection,
} from "@framepilot/schemas";
import { ExpressiveIllustratedAssetV1 } from "./ExpressiveIllustratedAssetV1.tsx";
import { EditorialDeskCharacter } from "./EditorialDeskCharacter.tsx";
import { fitWholeWords } from "./AutomaticStoryVisualV1.tsx";
import { BrandCaption } from "./BrandComposition.tsx";
import { activeCaption } from "./CaptionLayer.tsx";
import { subtitleLayout, themeTokens } from "./layout.ts";
import {
  editorialObjectBounds,
  editorialTracePoint,
  fitEditorialPlacement,
  layoutEditorialObjects,
  layoutEditorialRelationship,
  type EditorialPlacement,
} from "./editorial-composition-layout.ts";

type Composition = ReturnType<typeof compileChannelSemanticPlanV1>;
type Motion = ReturnType<
  ReturnType<typeof compileChannelSemanticChoreographyV1>["at"]
>;

// Separate opt-in presentation. Hard cuts are intentional: a detail shot
// reallocates space instead of magnifying the previous card composition.
export function ChannelSemanticEditorialStage({
  composition,
  motion,
  format,
  frame,
  burnedIn,
  layout = null,
}: {
  composition: Composition;
  motion: Motion;
  format: VideoFormat;
  frame: number;
  burnedIn: boolean;
  layout?: EditorialLayoutSelection | null;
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
  const detailShot = shot === "focus" && focus !== null;
  const recap = shot === "recap";
  const objects = current.objects;
  const caption = burnedIn
    ? activeCaption(composition.source.captions, frame, format.fps)
    : undefined;

  function placement(i: number): EditorialPlacement {
    // Keep transfer participants on stable, distinct anchors across cuts.
    // Allocate the middle (landscape) or a separate row (portrait) to
    // observers and detail subjects rather than moving the transfer rail.
    if (event) {
      const first = Math.min(event.from, event.to);
      const second = Math.max(event.from, event.to);
      const participant = i === first || i === second;
      const focusParticipant = focus === first || focus === second;
      const observerFocus = detailShot && !focusParticipant;
      const primary = detailShot && i === focus;
      if (participant)
        return {
          x: width * (i === first ? 0.2 : 0.8),
          y: height * (portrait ? (observerFocus ? 0.49 : 0.24) : 0.28),
          scale: primary
            ? portrait
              ? 0.94
              : 0.88
            : observerFocus
              ? 0.48
              : portrait
                ? 0.72
                : 0.68,
          labelWidth: width * (portrait ? 0.35 : 0.27),
        };
      const others = objects
        .map((_, n) => n)
        .filter((n) => n !== first && n !== second);
      const n = others.indexOf(i);
      return {
        x:
          width *
          (others.length === 1
            ? 0.5
            : portrait
              ? n === 0
                ? 0.35
                : 0.65
              : n === 0
                ? 0.42
                : 0.58),
        y: height * (portrait ? (observerFocus ? 0.22 : 0.51) : 0.28),
        scale: primary ? (portrait ? 0.94 : 0.88) : 0.4,
        labelWidth: width * (portrait ? 0.28 : 0.15),
      };
    }
    return freePlacements[i]!;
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
  const laneY = height * 0.75;
  const title =
    recap && current.annotation ? current.annotation : composition.plan.title;
  const fittedTitle = fitWholeWords(title, width * 0.86, 36, 2);
  const titleBottom =
    height * 0.09 +
    (fittedTitle.lines.length - 1) * (fittedTitle.size + 5) +
    fittedTitle.size * 0.3;
  const contentTop = titleBottom + 8;
  const contentBottom = event ? laneY - 44 : height * 0.82;
  const region = {
    x: 0,
    y: contentTop,
    width,
    height: contentBottom - contentTop,
  };
  const relationship = layout
    ? layoutEditorialRelationship({ region, portrait, selection: layout })
    : null;
  const freePlacements = event
    ? []
    : (relationship?.placements ??
      layoutEditorialObjects({
        region,
        count,
        portrait,
        focus: detailShot ? focus : null,
      }));
  const placements = objects.map((_, i) =>
    event ? fitEditorialPlacement(placement(i), region) : placement(i),
  );
  const cueProgress = phase
    ? Math.max(
        0,
        Math.min(
          1,
          (frame - phase.startFrame) /
            Math.max(1, phase.activeEndFrame - phase.startFrame - 1),
        ),
      )
    : 0;
  const trace =
    layout?.trace && active && relationship?.connectors.length
      ? editorialTracePoint(relationship.connectors, cueProgress)
      : null;
  const from = event ? placements[event.from]!.x : 0;
  const to = event ? placements[event.to]!.x : 0;
  const lost = event?.kind === "lost" && current.progress >= 0.5;
  const packet =
    from +
    (to - from) * Math.min(event?.kind === "lost" ? 0.5 : 1, current.progress);
  const arrowBack = reverse ? 14 : -14;

  return (
    <div
      data-semantic-editorial="1"
      data-editorial-shot={shot}
      data-editorial-layout={layout?.layout}
      data-editorial-title-bottom={titleBottom}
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
        {layout?.layout === "comparison" &&
          relationship?.cells.map((cell, i) => (
            <rect
              key={i}
              data-editorial-comparison-panel={i}
              x={cell.x}
              y={cell.y}
              width={cell.width}
              height={cell.height}
              rx={16}
              fill={accent}
              fillOpacity={0.04}
              stroke={accent}
              strokeOpacity={0.4}
              strokeWidth={2}
            />
          ))}
        {relationship?.group && (
          <g data-editorial-context={layout?.layout}>
            <rect
              x={relationship.group.x + 2}
              y={relationship.group.y + 2}
              width={relationship.group.width - 4}
              height={relationship.group.height - 4}
              rx={20}
              fill={accent}
              fillOpacity={
                layout?.layout === "internal-mechanism" ? 0.08 : 0.035
              }
              stroke={accent}
              strokeOpacity={0.45}
              strokeWidth={2}
              strokeDasharray={
                layout?.layout === "internal-mechanism" ? "8 5" : undefined
              }
            />
            {layout?.layout === "character-story" && relationship.lead && (
              <path
                d={`M${relationship.lead.x + 16} ${relationship.lead.y + relationship.lead.height - 4} H${relationship.lead.x + relationship.lead.width - 16}`}
                fill="none"
                stroke={accent}
                strokeOpacity={0.45}
                strokeWidth={3}
              />
            )}
          </g>
        )}
        {relationship?.connectors.map(({ from, to, x1, y1, x2, y2 }) => {
          const length = Math.hypot(x2 - x1, y2 - y1);
          const ux = (x2 - x1) / length;
          const uy = (y2 - y1) / length;
          const head = Math.min(12, length / 3);
          const hx = x2 - ux * head,
            hy = y2 - uy * head;
          return (
            <path
              key={from + "-" + to}
              data-editorial-relationship={from + ":" + to}
              d={`M${x1} ${y1} L${x2} ${y2} M${hx - (uy * head) / 2} ${hy + (ux * head) / 2} L${x2} ${y2} L${hx + (uy * head) / 2} ${hy - (ux * head) / 2}`}
              stroke={accent}
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          );
        })}
        {trace && (
          <circle
            data-editorial-trace={trace.index}
            cx={trace.x}
            cy={trace.y}
            r={trace.radius}
            fill={foreground}
          />
        )}
        {objects.map((object, i) => {
          const p = placements[i]!;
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
          const primary =
            (detailShot && i === focus) ||
            ((layout?.layout === "internal-mechanism" ||
              layout?.layout === "character-story") &&
              i === layout.order[0]);
          const state = object.state.replaceAll("-", " ");
          const personAppearance =
            object.kind === "person"
              ? layout?.layout === "character-story" && i === layout.order[0]
                ? layout.appearance
                : layout?.personAppearance
              : undefined;
          return (
            <g
              key={object.id}
              data-editorial-object={object.id}
              data-semantic-state={object.state}
              data-editorial-scale={p.scale}
              data-editorial-anchor-x={p.x}
              data-editorial-anchor-y={layout?.stablePair ? p.y : undefined}
              data-editorial-object-top={editorialObjectBounds(p).y}
              data-editorial-label-bottom={p.y + 120 * p.scale + 45}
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
                ) : layout?.deskAction && personAppearance ? (
                  <EditorialDeskCharacter
                    {...palette}
                    appearance={personAppearance}
                    action={layout.deskAction}
                    progress={cueProgress}
                  />
                ) : (
                  <ExpressiveIllustratedAssetV1
                    {...palette}
                    kind={object.kind}
                    {...(personAppearance
                      ? { appearance: personAppearance }
                      : {})}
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
            data-editorial-lane-from={from}
            data-editorial-lane-to={to}
            data-editorial-lane-label-y={laneY - 22}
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
            {(!portrait ||
              count < 4 ||
              (detailShot && focus !== event.from && focus !== event.to)) &&
              [event.from, event.to].map((i) => {
                const p = placements[i]!;
                return (
                  <path
                    key={i}
                    data-editorial-endpoint={i}
                    d={`M${p.x} ${p.y + 120 * p.scale + 57} V${laneY}`}
                    fill="none"
                    stroke={accent}
                    strokeOpacity={0.45}
                    strokeWidth={2}
                    strokeDasharray="4 5"
                  />
                );
              })}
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
                transform={`translate(${(from + to) / 2} ${laneY})`}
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
