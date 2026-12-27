import type { ContentViewport } from "./authored-presentation.ts";
import { DirectedEditorialV1 } from "./DirectedEditorialV1.tsx";
import {
  IllustratedCompositionV1Schema,
  type IllustratedCompositionV1,
  type IllustratedChoreographyV1,
  type Theme,
  type VideoFormat,
} from "@framepilot/schemas";
import { ExpressiveIllustratedAssetV1 } from "./ExpressiveIllustratedAssetV1.tsx";
import { layoutIllustratedCompositionV1 } from "./illustrated-layout-v1.ts";
import {
  compileIllustratedMotionV1,
  type IllustratedInitialState,
} from "./illustrated-motion-v1.ts";
import { safeBounds, themeTokens } from "./layout.ts";

import { fitIllustratedText } from "./illustrated-text-v1.ts";
import { PsychologyCartoonV1 } from "./PsychologyCartoonV1.tsx";
import { PsychologyStoryWorldV2 } from "./PsychologyStoryWorldV2.tsx";
import { ArticulatedEditorialV1 } from "./ArticulatedEditorialV1.tsx";
import { PsychologyStorybookV1 } from "./PsychologyStorybookV1.tsx";

export function IllustratedCompositionVisualV1({
  input,
  format,
  theme,
  choreography,
  initial,
  frame = 0,
  contentViewport,
}: {
  input: IllustratedCompositionV1;
  format: VideoFormat;
  theme: Theme;
  choreography?: IllustratedChoreographyV1;
  initial?: readonly IllustratedInitialState[];
  frame?: number;
  contentViewport?: ContentViewport;
}) {
  const composition = IllustratedCompositionV1Schema.parse(input);
  const motion = choreography
    ? compileIllustratedMotionV1(choreography, initial)
    : undefined;
  if (
    motion &&
    (motion.source.fps !== format.fps ||
      JSON.stringify(motion.source.composition) !== JSON.stringify(composition))
  )
    throw new Error("Illustrated choreography source does not match scene.");
  const states = motion?.at(frame);
  if (theme.visualStyle === "psychology-cartoon-v1") {
    if (
      composition.storybook?.direction?.motionStyle === "directed-editorial-v1"
    )
      return (
        <DirectedEditorialV1
          contentViewport={contentViewport}
          composition={composition}
          format={format}
          frame={frame}
          motion={motion}
        />
      );
    if (
      composition.storybook?.direction?.motionStyle ===
      "articulated-editorial-v1"
    )
      return (
        <ArticulatedEditorialV1
          composition={composition}
          format={format}
          frame={frame}
          motion={motion}
        />
      );
    if (composition.storybook)
      return (
        <PsychologyStorybookV1
          composition={composition}
          theme={theme}
          format={format}
          states={states}
          revealedActions={
            (composition.storybook.direction?.prop ||
              composition.storybook.direction?.cutActionId) &&
            motion
              ? new Set(
                  motion.events
                    .filter((event) => event.startFrame <= frame)
                    .map((event) => event.id),
                )
              : undefined
          }
        />
      );
    if (!composition.cartoonStage)
      throw new Error("Missing cartoon scene staging.");
    if (composition.cartoonWorld)
      return (
        <PsychologyStoryWorldV2
          composition={composition}
          theme={theme}
          format={format}
          states={states}
          frame={frame}
          durationInFrames={motion?.source.durationInFrames ?? 1}
        />
      );
    return (
      <PsychologyCartoonV1
        composition={composition}
        theme={theme}
        format={format}
        states={states}
        frame={frame}
        durationInFrames={motion?.source.durationInFrames ?? 1}
      />
    );
  }
  if (composition.cartoonStage || composition.storybook)
    throw new Error("Cartoon staging requires the saved cartoon theme.");
  const layout = layoutIllustratedCompositionV1(composition, format);
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const bounds = safeBounds(format);
  const { size: titleSize, lines: titleLines } = fitIllustratedText(
    composition.title,
    bounds.width,
    bounds.portrait ? 44 : 52,
    2,
  );
  return (
    <svg
      data-illustrated-composition="1"
      data-layout={composition.layout}
      role="img"
      aria-label={composition.title}
      viewBox={`0 0 ${format.width} ${format.height}`}
      style={{ width: "100%", height: "100%", display: "block", fontFamily }}
    >
      <rect width={format.width} height={format.height} fill={background} />
      {titleLines.map((line, i) => (
        <text
          key={i}
          x={format.width / 2}
          y={bounds.padding + titleSize + i * (titleSize + 6)}
          textAnchor="middle"
          fontSize={titleSize}
          fontWeight={700}
          fill={foreground}
        >
          {line}
        </text>
      ))}
      {layout.connectors.map((edge) => {
        const angle =
          (Math.atan2(edge.end.y - edge.start.y, edge.end.x - edge.start.x) *
            180) /
          Math.PI;
        return (
          <g key={edge.from + ":" + edge.to} data-edge-to={edge.to}>
            <line
              x1={edge.start.x}
              y1={edge.start.y}
              x2={edge.end.x}
              y2={edge.end.y}
              stroke={accent}
              strokeWidth={5}
              strokeLinecap="round"
            />
            <path
              d="M-15 -9 L0 0 L-15 9"
              transform={`translate(${edge.end.x} ${edge.end.y}) rotate(${angle})`}
              fill="none"
              stroke={accent}
              strokeWidth={5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        );
      })}
      {composition.layout === "comparison" && (
        <text
          x={layout.content.x + layout.content.width / 2}
          y={layout.content.y + layout.content.height / 2}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={25}
          fontWeight={700}
          fill={foreground}
        >
          vs.
        </text>
      )}
      {layout.slots.map((slot, i) => {
        const object = composition.objects[i]!;
        const state = states?.[i];
        const { size: labelSize, lines: labelLines } = fitIllustratedText(
          object.label,
          slot.width - 16,
          28,
          2,
        );
        return (
          <g key={slot.id} data-illustrated-object={slot.id}>
            <ellipse
              cx={slot.art.x}
              cy={slot.art.y}
              rx={110 * slot.scale}
              ry={100 * slot.scale}
              fill={accent}
              fillOpacity={state?.emphasis ? 0.3 : 0.07}
            />
            <g
              transform={
                state
                  ? `translate(${slot.art.x + state.shake * slot.scale} ${slot.art.y}) scale(${slot.scale * state.scale}) rotate(${state.rotation})`
                  : `translate(${slot.art.x} ${slot.art.y}) scale(${slot.scale})`
              }
            >
              <ExpressiveIllustratedAssetV1
                kind={object.kind}
                appearance={state ? state.appearance : object.appearance}
                clockAngle={state?.clockAngle}
                background={background}
                foreground={foreground}
                accent={accent}
              />
            </g>
            {labelLines.map((line, j) => (
              <text
                key={j}
                x={slot.art.x}
                y={slot.y + slot.height - 64 + labelSize + j * 30}
                fontSize={labelSize}
                fontWeight={700}
                textAnchor="middle"
                fill={foreground}
              >
                {line}
              </text>
            ))}
          </g>
        );
      })}
    </svg>
  );
}
