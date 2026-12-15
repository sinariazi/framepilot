import type {
  IllustratedCompositionV1,
  Theme,
  VideoFormat,
} from "@framepilot/schemas";
import { CinematicStudy } from "./CinematicStudy.tsx";
import type { WorldFrame } from "./CinematicEditorialStage.tsx";
import { ExpressiveIllustratedAssetV1 } from "./ExpressiveIllustratedAssetV1.tsx";
import { fitIllustratedText } from "./illustrated-text-v1.ts";
import { themeTokens, safeBounds } from "./layout.ts";
import type { compileIllustratedMotionV1 } from "./illustrated-motion-v1.ts";

type MotionStates = ReturnType<
  ReturnType<typeof compileIllustratedMotionV1>["at"]
>;

// Normal scene renderer adapter. The already-existing study rig owns the
// physical scene, camera and character; the measured composition owns
// symbolic inserts and expressions. No scene text or narration is rewritten.
export function PsychologyStoryWorldV2({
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
  const world = composition.cartoonWorld;
  if (!world || !composition.cartoonStage)
    throw Error("Explicit cartoon world required.");
  const studio = world === "character-studio";
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const person = states?.[0]?.appearance ?? composition.objects[0]?.appearance;
  if (person?.kind !== "person")
    throw Error("Cartoon world requires its protagonist.");
  const elapsed =
    Math.max(0, Math.min(frame, durationInFrames - 1)) / format.fps;
  const progress = (seconds: number) =>
    durationInFrames <= 1
      ? 1
      : Math.min(
          1,
          elapsed /
            Math.max(
              1 / format.fps,
              Math.min(seconds, (durationInFrames - 1) / format.fps),
            ),
        );
  const phone = composition.cartoonStage === "desk-phone";
  const work = composition.cartoonStage === "desk-work";
  // A scene-authored phone action starts with the existing pick-up rig
  // rather than teleporting the phone into the hand. This is scene timing,
  // not a new measured phrase-level action compiler.
  const holding =
    phone &&
    elapsed >=
      Math.min(
        1.3,
        Math.max(1 / format.fps, (durationInFrames - 1) / format.fps),
      );
  const shot: WorldFrame<"illustrated-study-v2"> = {
    world: "illustrated-study-v2",
    backdrop: studio ? "sunset-study-v1" : world,
    cast: "person-v1-study",
    task: "laptop",
    prop: studio ? null : "phone",
    shot: {
      fromCaptionId: "scene-start",
      camera: studio ? "person" : "room",
      action: phone
        ? holding
          ? "use-prop"
          : "pick-up"
        : work
          ? "start-work"
          : "consider",
      expression: person.expression,
    },
    previous: undefined,
    elapsed,
    progress,
  };
  const bounds = safeBounds(format);
  const portrait = bounds.portrait;
  const inserts = composition.objects.slice(1);
  // Thought/context inserts stay in a compact safe zone, above the subtitle
  // band and away from the character face. They are symbolic, not physical.
  const bubbleSize = portrait
    ? Math.round(format.width * 0.16)
    : Math.round(format.height * 0.17);
  const gap = portrait ? 22 : 26;
  const x = bounds.padding + bubbleSize / 2;
  const y = bounds.padding + bubbleSize / 2;
  return (
    <svg
      viewBox={`0 0 ${format.width} ${format.height}`}
      role="img"
      aria-label={composition.title}
      data-psychology-cartoon="2"
      data-cartoon-world={world}
      data-cartoon-stage={composition.cartoonStage}
      data-expression={person.expression}
      style={{ width: "100%", height: "100%", display: "block", fontFamily }}
    >
      <rect width={format.width} height={format.height} fill={background} />
      <g data-cartoon-object="protagonist">
        <CinematicStudy
          shot={shot}
          portrait={portrait}
          clockProgress={0}
          hasClock={false}
          storyFraming={{
            kind: studio ? "portrait" : "desk",
            background,
            accent,
          }}
        />
      </g>
      {inserts.map((object, i) => {
        const state = states?.[i + 1];
        const cx = x + (portrait ? i * (bubbleSize + gap) : 0);
        const cy = y + (portrait ? 0 : i * (bubbleSize + gap + 48));
        const label = fitIllustratedText(
          object.label,
          bubbleSize + 16,
          portrait ? 25 : 26,
          2,
        );
        const scale = (bubbleSize / 264) * (state?.scale ?? 1) * 0.86;
        return (
          <g
            key={object.id}
            data-cartoon-object={object.id}
            data-context-insert="symbolic"
          >
            <circle
              cx={cx}
              cy={cy}
              r={bubbleSize / 2}
              fill={background}
              stroke={accent}
              strokeWidth={state?.emphasis ? 7 : 2}
            />
            <g
              transform={`translate(${cx + (state?.shake ?? 0) * scale} ${cy}) scale(${scale}) rotate(${state?.rotation ?? 0})`}
            >
              <ExpressiveIllustratedAssetV1
                background={background}
                foreground={foreground}
                accent={accent}
                kind={object.kind}
                appearance={state?.appearance ?? object.appearance}
                clockAngle={state?.clockAngle}
              />
            </g>
            {label.lines.map((line, j) => (
              <g key={j}>
                <rect
                  x={cx - bubbleSize / 2 - 8}
                  y={cy + bubbleSize / 2 + 6 + j * (label.size + 7)}
                  width={bubbleSize + 16}
                  height={label.size + 7}
                  rx={7}
                  fill={background}
                  opacity=".94"
                />
                <text
                  x={cx}
                  y={
                    cy + bubbleSize / 2 + label.size + 7 + j * (label.size + 7)
                  }
                  fill={foreground}
                  textAnchor="middle"
                  fontSize={label.size}
                  fontWeight={700}
                >
                  {line}
                </text>
              </g>
            ))}
          </g>
        );
      })}
    </svg>
  );
}
