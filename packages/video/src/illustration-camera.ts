import type { IllustrationMotion } from "@framepilot/schemas";
import { frameProgress } from "./animation.ts";

// Image-local transforms only: at most 18% zoom and bounded horizontal pan.
// With a center-origin transform, the pan never exposes the background.
// No wall-clock time, generated transforms, arbitrary URLs or image mutations.
export function illustrationCamera(
  motion: IllustrationMotion | undefined,
  frame: number,
  durationInFrames: number,
): { scale: number; xFraction: number } {
  const t = frameProgress(frame, 0, durationInFrames - 1);
  const progress = t * t * (3 - 2 * t);
  switch (motion) {
    case "push-in":
      return { scale: 1 + 0.18 * progress, xFraction: 0 };
    case "pull-out":
      return { scale: 1.18 - 0.18 * progress, xFraction: 0 };
    // Camera direction is opposite to the displayed image translation.
    case "pan-left":
      return { scale: 1.18, xFraction: -0.065 + 0.13 * progress };
    case "pan-right":
      return { scale: 1.18, xFraction: 0.065 - 0.13 * progress };
    case "static":
    case undefined:
      return { scale: 1, xFraction: 0 };
  }
}
