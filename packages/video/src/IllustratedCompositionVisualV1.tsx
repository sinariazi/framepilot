import {
  IllustratedCompositionV1Schema,
  type IllustratedCompositionV1,
  type IllustratedChoreographyV1,
  type Theme,
  type VideoFormat,
} from "@framepilot/schemas";
import { ExpressiveIllustratedAssetV1 } from "./ExpressiveIllustratedAssetV1.tsx";
import { layoutIllustratedCompositionV1 } from "./illustrated-layout-v1.ts";
import { compileIllustratedMotionV1 } from "./illustrated-motion-v1.ts";
import { safeBounds, themeTokens } from "./layout.ts";

function lines(text: string, capacity: number): string[] {
  const characters = Array.from(text);
  const result: string[] = [];
  while (characters.length) {
    if (characters.length <= capacity) {
      result.push(characters.join(""));
      break;
    }
    result.push(characters.splice(0, capacity).join(""));
  }
  return result;
}

export function IllustratedCompositionVisualV1({
  input,
  format,
  theme,
  choreography,
  frame = 0,
}: {
  input: IllustratedCompositionV1;
  format: VideoFormat;
  theme: Theme;
  choreography?: IllustratedChoreographyV1;
  frame?: number;
}) {
  const composition = IllustratedCompositionV1Schema.parse(input);
  const layout = layoutIllustratedCompositionV1(composition, format);
  const motion = choreography
    ? compileIllustratedMotionV1(choreography)
    : undefined;
  if (
    motion &&
    (motion.source.fps !== format.fps ||
      JSON.stringify(motion.source.composition) !== JSON.stringify(composition))
  )
    throw new Error("Illustrated choreography source does not match scene.");
  const states = motion?.at(frame);
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const bounds = safeBounds(format);
  const titleSize = bounds.portrait ? 30 : 44;
  const titleLines = lines(
    composition.title,
    Math.floor(bounds.width / (titleSize * 1.05)),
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
        const labelSize = Math.min(28, Math.floor((slot.width - 16) / 13));
        const labelLines = lines(object.label, 12);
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
