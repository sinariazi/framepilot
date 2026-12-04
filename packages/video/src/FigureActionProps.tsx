import type { FigureAction } from "@framepilot/schemas";
import type { themeTokens } from "./layout.ts";
import { armPath, gestureRig, isGestureAction } from "./character-rig.ts";
import { walkingCycle, limbPath } from "./walk-cycle.ts";

export function actionArms(
  action: FigureAction,
  shoulderY: number,
  frame: number,
  fps: number,
) {
  if (action === "walking-cycle") {
    const rig = walkingCycle(frame, fps);
    return { leftArm: limbPath(rig.leftArm), rightArm: limbPath(rig.rightArm) };
  }
  if (isGestureAction(action)) {
    const rig = gestureRig(action, shoulderY, frame, fps);
    return { leftArm: armPath(rig.left), rightArm: armPath(rig.right) };
  }
  const start = "M250 " + shoulderY;
  if (action === "reading")
    return {
      leftArm: start + " L203 192 L213 225",
      rightArm: start + " L296 192 L287 225",
    };
  if (action === "watering")
    return {
      leftArm: start + " L212 200 L200 237",
      rightArm: start + " L286 179 L307 190",
    };
  const typing = Math.sin((frame / fps) * Math.PI * 4) * 3;
  return {
    leftArm: start + " L215 204 L286 " + (222 + typing),
    rightArm: start + " L286 202 L315 " + (220 - typing),
  };
}

// Fixed application-owned paths. No model-controlled SVG or external assets.
export function FigureActionProps({
  action,
  frame,
  fps,
  tokens,
}: {
  action: FigureAction;
  frame: number;
  fps: number;
  tokens: ReturnType<typeof themeTokens>;
}) {
  const { foreground, background, accent } = tokens;
  if (action === "walking-cycle") return null;
  if (isGestureAction(action)) {
    const rig = gestureRig(action, 160, frame, fps);
    return (
      <g fill={accent} stroke={foreground} strokeWidth={3}>
        {[rig.left, rig.right].map(({ hand }, index) => (
          <circle key={index} cx={hand.x} cy={hand.y} r={7} />
        ))}
      </g>
    );
  }
  if (action === "reading")
    return (
      <g stroke={foreground} strokeWidth={4} strokeLinejoin="round">
        <path
          d="M250 214 Q230 198 202 207 L207 242 Q232 236 250 253 Q268 236 293 242 L298 207 Q270 198 250 214 Z"
          fill={background}
        />
        <path
          d="M250 214 V253 M214 217 L240 223 M215 228 L240 234 M260 223 L286 217 M260 234 L285 228"
          fill="none"
          stroke={accent}
        />
      </g>
    );
  if (action === "computer-work")
    return (
      <g stroke={foreground} strokeWidth={4} strokeLinejoin="round">
        <path d="M270 239 H389 M282 239 V350 M377 239 V350" fill="none" />
        <path d="M286 226 L306 173 H370 L351 226 Z" fill={background} />
        <path d="M276 228 H355 L361 235 H276 Z" fill={accent} />
        <path
          d="M319 193 L345 193 M315 205 L338 205"
          stroke={accent}
          fill="none"
        />
      </g>
    );
  return (
    <g strokeLinejoin="round" strokeLinecap="round">
      <path
        d="M309 193 Q293 166 318 165 Q343 164 342 190"
        fill="none"
        stroke={foreground}
        strokeWidth={5}
      />
      <path
        d="M306 188 L343 195 L337 220 L300 213 Z"
        fill={accent}
        stroke={foreground}
        strokeWidth={4}
      />
      <path
        d="M340 199 L361 211 L370 209"
        stroke={foreground}
        strokeWidth={7}
        fill="none"
      />
      <path
        d="M355 314 H402 L394 349 H363 Z"
        fill={accent}
        stroke={foreground}
        strokeWidth={4}
      />
      <path
        d="M379 314 V265 Q367 246 353 254 Q354 272 379 281 Q398 250 411 260 Q406 279 379 288"
        stroke={foreground}
        strokeWidth={5}
        fill="none"
      />
      {Array.from({ length: 5 }, (_, i) => {
        const phase = ((frame / fps) * 1.5 + i / 5) % 1;
        return (
          <circle
            key={i}
            cx={370 + phase * 9}
            cy={217 + phase * 87}
            r={3}
            fill={accent}
          />
        );
      })}
    </g>
  );
}
