import {
  compileChannelSemanticPlanV1,
  FormatSchema,
} from "@framepilot/schemas";
import { ExpressiveIllustratedAssetV1 } from "./ExpressiveIllustratedAssetV1.tsx";
import { fitWholeWords } from "./AutomaticStoryVisualV1.tsx";
import { BrandCaption } from "./BrandComposition.tsx";
import { activeCaption } from "./CaptionLayer.tsx";
import type { CaptionMode } from "./contracts.ts";
import { sceneScale, themeTokens } from "./layout.ts";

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
}: {
  profile: unknown;
  reference: unknown;
  source: unknown;
  plan: unknown;
  format: unknown;
  frame: number;
  captionMode: CaptionMode;
}) {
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
          {current.objects.map((object, i) => {
            const x = 50 + (i % columns) * cellWidth + cellWidth / 2;
            const y = 145 + Math.floor(i / columns) * (cardHeight + 20);
            const scale = Math.min(0.9, (cardWidth - 28) / 224);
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
                  strokeOpacity={0.45}
                  strokeWidth={2}
                />
                {label(object.label, x, y + 42, cardWidth - 20, 26)}
                <g transform={`translate(${x} ${y + 140}) scale(${scale})`}>
                  <ExpressiveIllustratedAssetV1
                    {...palette}
                    kind={object.kind}
                  />
                </g>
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
              data-semantic-direction={
                reverse ? "right-to-left" : "left-to-right"
              }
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
