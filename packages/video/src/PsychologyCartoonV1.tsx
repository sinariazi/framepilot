import type {
  IllustratedCompositionV1,
  Theme,
  VideoFormat,
} from "@framepilot/schemas";
import { ExpressiveIllustratedAssetV1 } from "./ExpressiveIllustratedAssetV1.tsx";
import { EditorialDeskCharacter } from "./EditorialDeskCharacter.tsx";
import { cartoonStageLayoutV1 } from "./psychology-cartoon-layout-v1.ts";
import { fitIllustratedText } from "./illustrated-text-v1.ts";
import { safeBounds, themeTokens } from "./layout.ts";
import type { compileIllustratedMotionV1 } from "./illustrated-motion-v1.ts";

type MotionStates = ReturnType<
  ReturnType<typeof compileIllustratedMotionV1>["at"]
>;

// Separate theme-scoped staging, using the existing immutable expressive
// asset pack and measured appearance/motion compiler. No topic-specific
// scene rewrites or generated artwork. Desk action is scene-level authored
// motion, not yet a phrase-anchored action track.
export function PsychologyCartoonV1({
  composition,
  theme,
  format,
  states,
  frame,
  durationInFrames,
}: {
  composition: IllustratedCompositionV1;
  theme: Theme;
  format: VideoFormat;
  states?: MotionStates;
  frame: number;
  durationInFrames: number;
}) {
  const layout = cartoonStageLayoutV1(composition, format);
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const bounds = safeBounds(format);
  const stage = composition.cartoonStage!;
  const title = fitIllustratedText(
    composition.title,
    bounds.width,
    bounds.portrait ? 40 : 48,
    2,
  );
  const progress =
    durationInFrames <= 1
      ? 1
      : Math.max(0, Math.min(1, frame / (durationInFrames - 1)));
  return (
    <svg
      viewBox={`0 0 ${format.width} ${format.height}`}
      role="img"
      aria-label={composition.title}
      data-psychology-cartoon="1"
      data-cartoon-stage={stage}
      style={{ width: "100%", height: "100%", display: "block", fontFamily }}
    >
      <rect width={format.width} height={format.height} fill={background} />
      {title.lines.map((line, i) => (
        <text
          key={i}
          x={bounds.padding}
          y={bounds.padding + title.size + i * (title.size + 6)}
          fill={foreground}
          fontSize={title.size}
          fontWeight={700}
        >
          {line}
        </text>
      ))}
      {layout.slots.map((slot, i) => {
        const object = composition.objects[i]!;
        const state = states?.[i];
        const appearance = state?.appearance ?? object.appearance;
        const person =
          i === 0 && appearance?.kind === "person" ? appearance : undefined;
        const desk = person && stage !== "portrait";
        const label = fitIllustratedText(object.label, slot.width - 16, 28, 2);
        // The motion compiler's existing transient envelope stays in the slot.
        const scale = slot.scale * (state?.scale ?? 1);
        return (
          <g key={slot.id} data-cartoon-object={slot.id}>
            {i === 0 ? (
              <ellipse
                cx={slot.art.x}
                cy={slot.art.y}
                rx={128 * slot.scale}
                ry={120 * slot.scale}
                fill={accent}
                fillOpacity={state?.emphasis ? 0.17 : 0.065}
              />
            ) : (
              <ellipse
                cx={slot.art.x}
                cy={slot.art.y}
                rx={113 * slot.scale}
                ry={102 * slot.scale}
                fill={accent}
                fillOpacity={state?.emphasis ? 0.24 : 0.07}
              />
            )}
            <g
              transform={`translate(${slot.art.x + (state?.shake ?? 0) * slot.scale} ${slot.art.y}) scale(${scale}) rotate(${state?.rotation ?? 0})`}
            >
              {desk ? (
                <EditorialDeskCharacter
                  background={background}
                  foreground={foreground}
                  accent={accent}
                  appearance={person}
                  action={
                    stage === "desk-phone"
                      ? "phone"
                      : stage === "desk-work"
                        ? "work"
                        : "pause"
                  }
                  progress={progress}
                />
              ) : (
                <ExpressiveIllustratedAssetV1
                  background={background}
                  foreground={foreground}
                  accent={accent}
                  kind={object.kind}
                  appearance={appearance}
                  clockAngle={state?.clockAngle}
                />
              )}
            </g>
            {label.lines.map((line, j) => (
              <text
                key={j}
                x={slot.art.x}
                y={slot.y + slot.height - 64 + label.size + j * 30}
                fill={foreground}
                fontSize={label.size}
                fontWeight={i === 0 ? 500 : 700}
                textAnchor="middle"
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
