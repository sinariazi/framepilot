import {
  compileChannelSemanticChoreographyV1,
  compileChannelEditorialLayoutV1,
  compileChannelSemanticPlanV1,
  FormatSchema,
} from "@framepilot/schemas";
import { ChannelSemanticEditorialStage } from "./ChannelSemanticEditorialStage.tsx";
import {
  ChannelExecutionStage,
  compileExecutionPreview,
  isExecutionPlan,
} from "./ChannelExecutionStage.tsx";
import { CinematicEditorialStage } from "./CinematicEditorialStage.tsx";
import { ChannelVisualBeatStage } from "./ChannelVisualBeatStage.tsx";
import { ChannelSemanticObject } from "./ChannelSemanticObject.tsx";
import { fitWholeWords } from "./AutomaticStoryVisualV1.tsx";
import { BrandCaption } from "./BrandComposition.tsx";
import { activeCaption } from "./CaptionLayer.tsx";
import type { CaptionMode } from "./contracts.ts";
import { sceneScale, themeTokens } from "./layout.ts";
import { stateDirectedWorkspaceShot } from "./state-directed-workspace.ts";

// Preview only. Explicit persistent states and directional event semantics
// remain separate from the qualified legacy V2 artifact and export routes.
export function ChannelSemanticVisualFrame({
  profile,
  reference,
  source,
  plan,
  format: formatInput,
  frame,
  captionMode,
  choreography,
  presentation,
  layoutTrack,
  stateDirectedPreview,
}: {
  profile: unknown;
  reference: unknown;
  source: unknown;
  plan: unknown;
  format: unknown;
  frame: number;
  captionMode: CaptionMode;
  choreography?: unknown;
  presentation?: unknown;
  layoutTrack?: unknown;
  stateDirectedPreview?: boolean;
}) {
  if (isExecutionPlan(plan)) {
    if (
      choreography !== undefined ||
      presentation !== undefined ||
      layoutTrack !== undefined ||
      stateDirectedPreview
    )
      throw new Error(
        "Execution plans own their measured motion; legacy presentation options are incompatible.",
      );
    return (
      <ChannelExecutionStage
        resolved={compileExecutionPreview(
          profile,
          reference,
          source,
          plan,
          formatInput,
          captionMode,
        )}
        frame={frame}
        captionMode={captionMode}
      />
    );
  }
  const compiled = compileChannelSemanticPlanV1(
    profile,
    reference,
    source,
    plan,
  );
  const format = FormatSchema.parse(formatInput);
  if (format.fps !== compiled.source.fps)
    throw new Error("Semantic composition frame rate mismatch.");
  if (captionMode !== "burned-in" && captionMode !== "sidecar")
    throw new Error("Invalid channel caption mode.");
  const burnedIn = captionMode === "burned-in";
  if (burnedIn && compiled.source.captions.some((cue) => cue.text.length > 120))
    throw new Error("Burned-in caption exceeds 120 characters.");
  const current = compiled.at(frame);
  const compiledMotion =
    choreography === undefined
      ? null
      : compileChannelSemanticChoreographyV1(compiled, choreography);
  const motion = compiledMotion?.at(frame) ?? null;
  if (
    layoutTrack !== undefined &&
    (presentation !== "editorial-v1" || !compiledMotion)
  )
    throw new Error(
      "Editorial layout track requires editorial presentation and choreography.",
    );
  const compiledLayout =
    layoutTrack !== undefined && compiledMotion
      ? compileChannelEditorialLayoutV1(compiled, compiledMotion, layoutTrack)
      : null;
  if (
    stateDirectedPreview &&
    compiledLayout?.cinematic?.track.world !== "system-workspace-v2"
  )
    throw new Error("State-directed preview requires system-workspace-v2.");
  if (presentation !== undefined) {
    if (presentation !== "editorial-v1" || !motion)
      throw new Error("Editorial presentation requires valid choreography.");
    const beat = compiledLayout?.visualBeats?.at(frame);
    if (beat && beat.beat.kind !== "establish")
      return (
        <ChannelVisualBeatStage
          action={beat}
          composition={compiled}
          format={format}
          frame={frame}
          burnedIn={burnedIn}
          contextual={compiledLayout?.visualBeats?.track.version === 2}
          world={compiledLayout?.cinematic?.at(frame)}
        />
      );
    if (compiledLayout?.cinematic)
      return (
        <CinematicEditorialStage
          world={compiledLayout.cinematic.at(frame)}
          composition={compiled}
          format={format}
          frame={frame}
          burnedIn={burnedIn}
          direction={
            stateDirectedPreview
              ? stateDirectedWorkspaceShot(
                  compiled,
                  compiledLayout.cinematic,
                  frame,
                )
              : undefined
          }
        />
      );
    return (
      <ChannelSemanticEditorialStage
        composition={compiled}
        motion={motion}
        format={format}
        frame={frame}
        burnedIn={burnedIn}
        layout={compiledLayout?.at(frame) ?? null}
      />
    );
  }
  const theme = compiled.profile.theme;
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const palette = { background, foreground, accent };
  const portrait = format.height > format.width;
  const width = portrait ? 675 : 1200;
  const height = portrait ? 1200 : 675;
  const columns = portrait ? 2 : current.objects.length;
  const cellWidth = (width - 100) / columns;
  const cardHeight = portrait ? 300 : 285;
  const cardWidth = cellWidth - 14;
  const laneY = portrait ? 860 : 500;
  const left = 95;
  const right = width - 95;
  function position(i: number) {
    const row = Math.floor(i / columns);
    const count = Math.min(columns, current.objects.length - row * columns);
    const offset = motion ? ((columns - count) * cellWidth) / 2 : 0;
    return {
      x: 50 + offset + (i % columns) * cellWidth + cellWidth / 2,
      y: 145 + row * (cardHeight + 20),
    };
  }
  function shotTarget(shot: string, focus: number | null) {
    if (shot === "focus" && focus !== null) {
      const p = position(focus);
      return { x: p.x, y: p.y + cardHeight / 2, zoom: 1.04 };
    }
    if (shot === "event") return { x: width / 2, y: laneY, zoom: 1.035 };
    if (shot === "recap") return { x: width / 2, y: height / 2, zoom: 1.02 };
    return { x: width / 2, y: height / 2, zoom: 1 };
  }
  const before = shotTarget(
    motion?.previousShot ?? "wide",
    motion?.previousFocus ?? null,
  );
  const after = shotTarget(motion?.shot ?? "wide", motion?.focus ?? null);
  const mix = motion?.mix ?? 1;
  const lerp = (a: number, b: number) => a + (b - a) * mix;
  const zoom = lerp(before.zoom, after.zoom);
  const anchorX = lerp(before.x, after.x);
  const anchorY = Math.min(height / 2, lerp(before.y, after.y));
  const camera = motion
    ? `translate(${anchorX} ${anchorY}) scale(${zoom}) translate(${-anchorX} ${-anchorY})`
    : undefined;
  const event = current.event;
  const lost = event?.kind === "lost" && current.progress >= 0.5;
  // Keep the event lane oriented by stable object order, not by event order.
  const reverse = event !== null && event.from > event.to;
  const fromX = reverse ? right : left;
  const toX = reverse ? left : right;
  const arrowBack = reverse ? 12 : -12;
  const packetX =
    fromX +
    (toX - fromX) *
      (event?.kind === "lost"
        ? Math.min(0.5, current.progress)
        : current.progress);
  const caption = burnedIn
    ? activeCaption(compiled.source.captions, frame, format.fps)
    : undefined;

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

  const stage = (
    <>
      {current.objects.map((object, i) => {
        const { x, y } = position(i);
        const scale = Math.min(0.9, (cardWidth - 28) / 224);
        const emphasis = motion
          ? (motion.previousFocus === i ? 1 - mix : 0) +
            (motion.focus === i ? mix : 0)
          : 0;
        const clock = motion?.clocks[i];
        return (
          <g
            key={object.id}
            data-semantic-object={object.id}
            data-semantic-state={object.state}
          >
            <rect
              x={x - cardWidth / 2}
              y={y}
              width={cardWidth}
              height={cardHeight}
              rx={20}
              fill={background}
              stroke={accent}
              strokeOpacity={0.45 + emphasis * 0.55}
              strokeWidth={2 + emphasis * 3}
            />
            {label(object.label, x, y + 42, cardWidth - 20, 26)}
            <g transform={`translate(${x} ${y + 140}) scale(${scale})`}>
              <ChannelSemanticObject {...palette} kind={object.kind} />
            </g>
            {clock !== undefined && clock !== null && (
              <g data-semantic-clock-progress={clock}>
                <circle
                  cx={x}
                  cy={y + 140}
                  r={76 * scale}
                  fill={background}
                  stroke={accent}
                  strokeWidth={3}
                />
                <path
                  d={`M${x} ${y + 140} v${-55 * scale}`}
                  transform={`rotate(${clock * 360} ${x} ${y + 140})`}
                  stroke={foreground}
                  strokeWidth={5}
                  strokeLinecap="round"
                />
                <circle cx={x} cy={y + 140} r={5} fill={accent} />
                <rect
                  x={x - cardWidth * 0.3}
                  y={y + cardHeight - 22}
                  width={cardWidth * 0.6}
                  height={5}
                  rx={2.5}
                  fill={foreground}
                  opacity={0.2}
                />
                <rect
                  x={x - cardWidth * 0.3}
                  y={y + cardHeight - 22}
                  width={cardWidth * 0.6 * clock}
                  height={5}
                  rx={2.5}
                  fill={accent}
                />
              </g>
            )}
            {object.state !== "neutral" &&
              label(
                object.state.replaceAll("-", " "),
                x,
                y + cardHeight - 36,
                cardWidth - 20,
                24,
                1,
                accent,
              )}
          </g>
        );
      })}
      {event && (
        <g
          data-semantic-event={event.kind}
          data-semantic-direction={reverse ? "right-to-left" : "left-to-right"}
        >
          {label(
            current.objects[reverse ? event.to : event.from]!.label +
              (reverse ? " ← " : " → ") +
              current.objects[reverse ? event.from : event.to]!.label,
            width / 2,
            laneY - 38,
            width - 120,
            26,
          )}
          <path
            d={`M${fromX} ${laneY} H${toX} m${arrowBack} -9 l${-arrowBack} 9 ${arrowBack} 9`}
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
              cx={packetX}
              cy={laneY}
              r={12}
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
              <circle r={19} fill={background} />
              <path d="M-8 -8 L8 8 M8 -8 L-8 8" />
            </g>
          )}
          {label(
            event.label +
              " · " +
              (event.kind === "expected"
                ? "expected"
                : lost
                  ? "lost"
                  : event.kind === "delivered" && current.progress === 1
                    ? "delivered"
                    : "in transit"),
            width / 2,
            laneY + 48,
            width - 100,
            24,
            1,
            accent,
          )}
        </g>
      )}
    </>
  );

  return (
    <div
      data-semantic-preview="1"
      style={{
        position: "relative",
        width: format.width,
        height: format.height,
        overflow: "hidden",
        backgroundColor: background,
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
          style={{ width: "100%", height: "100%", fontFamily }}
          role="img"
          aria-label={compiled.plan.title}
        >
          <rect width={width} height={height} fill={background} />
          {label(compiled.plan.title, width / 2, 70, width - 100, 40, 2)}
          {motion ? (
            <g data-semantic-shot={motion.shot} transform={camera}>
              {stage}
            </g>
          ) : (
            stage
          )}
          {motion && motion.captionIndex >= 0 && (
            <g data-semantic-recap={motion.shot === "recap" ? "true" : "false"}>
              {Array.from({ length: motion.captionCount }, (_, i) => {
                const spacing = 18;
                const x =
                  width / 2 + (i - (motion.captionCount - 1) / 2) * spacing;
                return (
                  <circle
                    key={i}
                    cx={x}
                    cy={portrait ? 1000 : 575}
                    r={i === motion.captionIndex ? 5 : 3}
                    fill={accent}
                    opacity={i <= motion.captionIndex ? 1 : 0.25}
                  />
                );
              })}
            </g>
          )}
          {current.annotation && (
            <g data-semantic-annotation={current.annotation}>
              {label(
                current.annotation,
                width / 2,
                portrait ? 1060 : 615,
                width - 100,
                32,
                2,
              )}
            </g>
          )}
        </svg>
      </div>
      {caption && (
        <BrandCaption
          text={caption.text}
          format={format}
          theme={theme}
          style={compiled.profile.captions}
        />
      )}
    </div>
  );
}
