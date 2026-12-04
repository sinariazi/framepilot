import type { Scene } from "@framepilot/schemas";
import { useCurrentFrame } from "remotion";
import { entranceProgress, frameProgress } from "./animation.ts";
import type { SceneViewProps } from "./contracts.ts";
import { walkPhase } from "./geometry.ts";
import { figureViewport, fitText, themeTokens } from "./layout.ts";
import { SceneCanvas } from "./SceneCanvas.tsx";
import { FigureActionProps, actionArms } from "./FigureActionProps.tsx";
import { PresentationStage } from "./PresentationStage.tsx";
import { walkingCycle, limbPath } from "./walk-cycle.ts";

type Figure = Extract<Scene, { type: "stick-figure" }>;

export function figureGeometry(
  pose: Figure["props"]["pose"],
  animation: Figure["props"]["animation"],
  frame: number,
  fps: number,
) {
  const phase = walkPhase(frame, fps);
  const swing = animation === "walk" ? phase * 34 : pose === "walking" ? 24 : 0;
  const gesture = animation === "gesture" ? phase * 12 : 0;
  const seated = pose === "sitting";
  const hipY = seated ? 240 : 254;
  const shoulderY = seated ? 150 : 160;
  const headY = shoulderY - 51;
  const leftArm =
    pose === "thinking"
      ? "M250 " + shoulderY + " L207 202 L232 " + (headY + 19)
      : "M250 " +
        shoulderY +
        " L210 201 L" +
        (195 + swing * 0.45) +
        " " +
        (237 - gesture);
  const rightArm =
    pose === "pointing" || animation === "gesture"
      ? "M250 " + shoulderY + " L298 177 L344 " + (145 + gesture)
      : "M250 " + shoulderY + " L290 201 L" + (305 - swing * 0.45) + " 237";
  const legs = seated
    ? "M250 240 L310 240 L310 321 M250 240 L283 258 L283 321"
    : "M250 254 L" +
      (226 + swing * 0.45) +
      " 301 L" +
      (212 + swing) +
      " 345 M250 254 L" +
      (274 - swing * 0.45) +
      " 301 L" +
      (288 - swing) +
      " 345";
  return { hipY, shoulderY, headY, leftArm, rightArm, legs, seated };
}

export function StickFigureVisual({
  scene,
  theme,
  format,
  durationInFrames,
  frame,
}: SceneViewProps<Figure> & { frame: number }) {
  const { character, pose, emotion, animation, label, action, presentation } =
    scene.props;
  const tokens = themeTokens(theme);
  const viewport = figureViewport(format);
  const labelWidth = viewport.width - 32;
  const g = figureGeometry(pose, animation, frame, format.fps);
  const arms = action ? actionArms(action, g.shoulderY, frame, format.fps) : g;
  const cycle =
    action === "walking-cycle" ? walkingCycle(frame, format.fps) : undefined;
  const legs = cycle
    ? limbPath(cycle.leftLeg) + " " + limbPath(cycle.rightLeg)
    : g.legs;
  const enter = entranceProgress(frame, format.fps, durationInFrames);
  const travel =
    animation === "walk" && pose !== "sitting"
      ? -62 + 124 * frameProgress(frame, 0, durationInFrames - 1)
      : 0;
  const mouth =
    emotion === "happy"
      ? "M238 119 Q250 133 262 119"
      : emotion === "sad"
        ? "M238 128 Q250 114 262 128"
        : emotion === "confused"
          ? "M238 123 Q247 116 262 125"
          : "M239 123 H261";
  const figure = (
    <svg
      viewBox={`${viewport.x} ${viewport.y} ${viewport.width} ${viewport.height}`}
      style={{
        width: "100%",
        height: "100%",
        maxWidth: "100%",
        maxHeight: "100%",
      }}
      aria-label={
        action ? [action, label || character].join(": ") : label || character
      }
      role="img"
    >
      <path
        d="M88 351 H412"
        stroke={tokens.foreground}
        strokeOpacity={0.25}
        strokeWidth={3}
      />
      <g
        opacity={animation === "appear" ? enter : 1}
        transform={`translate(${travel}, ${g.headY - 109})`}
      >
        {g.seated ? (
          <path
            d="M215 242 H273 M215 242 V347 M273 242 V347 M215 242 V191"
            stroke={tokens.accent}
            strokeWidth={7}
            fill="none"
          />
        ) : null}
        <g
          stroke={tokens.foreground}
          strokeWidth={8}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
          transform={`translate(0,${109 - g.headY})`}
        >
          <path d={`M250 ${g.headY + 35} V${g.hipY}`} />
          <path d={arms.leftArm} />
          <path d={arms.rightArm} />
          <path d={legs} />
          {character === "guide" ? (
            <path
              d={`M232 ${g.shoulderY + 8} L250 ${g.shoulderY + 24} L268 ${g.shoulderY + 8}`}
              stroke={tokens.accent}
              strokeWidth={7}
            />
          ) : null}
        </g>
        {action && (
          <g transform={`translate(0,${109 - g.headY})`}>
            <FigureActionProps
              action={action}
              frame={frame}
              fps={format.fps}
              tokens={tokens}
            />
          </g>
        )}
        <circle
          cx={250}
          cy={109}
          r={35}
          fill={tokens.background}
          stroke={tokens.foreground}
          strokeWidth={7}
        />
        <circle cx={239} cy={103} r={3.8} fill={tokens.foreground} />
        <circle cx={261} cy={103} r={3.8} fill={tokens.foreground} />
        {emotion === "determined" ? (
          <path
            d="M233 94 L243 97 M257 97 L267 94"
            stroke={tokens.foreground}
            strokeWidth={3}
            strokeLinecap="round"
          />
        ) : null}
        {emotion === "confused" ? (
          <path
            d="M232 94 L243 91 M257 96 L268 92"
            stroke={tokens.foreground}
            strokeWidth={3}
            strokeLinecap="round"
          />
        ) : null}
        <path
          d={mouth}
          stroke={tokens.foreground}
          strokeWidth={3.5}
          fill="none"
          strokeLinecap="round"
        />
      </g>
      {label ? (
        <foreignObject
          x={viewport.x + 16}
          y={365}
          width={labelWidth}
          height={60}
        >
          <div
            style={{
              textAlign: "center",
              fontFamily: tokens.fontFamily,
              fontWeight: 700,
              fontSize: fitText(label, labelWidth, 60, 22, 1.15),
              lineHeight: 1.15,
              color: tokens.accent,
              overflowWrap: "anywhere",
            }}
          >
            {label}
          </div>
        </foreignObject>
      ) : null}
    </svg>
  );
  return (
    <SceneCanvas theme={theme} format={format}>
      {presentation ? (
        <PresentationStage
          board={presentation}
          figure={figure}
          theme={theme}
          format={format}
          frame={frame}
          durationInFrames={durationInFrames}
        />
      ) : (
        figure
      )}
    </SceneCanvas>
  );
}

export function StickFigureScene(props: SceneViewProps<Figure>) {
  return <StickFigureVisual {...props} frame={useCurrentFrame()} />;
}
