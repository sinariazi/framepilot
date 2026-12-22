import {
  flowTokenIntroductionPhase,
  flowTransfers,
  type RoutedFlowDetail,
} from "@framepilot/schemas";
import { clamp01 } from "./animation.ts";
import type { DiagramRect } from "./object-diagram-layout.ts";

// Pure frame-addressable presentation. No coordinates or timestamp inputs
// from the author, no wall clock, and no new semantic events.
export function reachedFlowActors(detail: RoutedFlowDetail, active: number) {
  active = Math.max(-1, active);
  const reached = new Set([
    ...(detail.initialActorIds ?? []),
    ...detail.tokens
      .filter((t) => (flowTokenIntroductionPhase(t) ?? 0) <= active + 1)
      .map((t) => t.nodeId),
  ]);
  for (const phase of detail.phases.slice(0, active + 1))
    for (const transfer of flowTransfers(phase)) {
      reached.add(transfer.from);
      reached.add(transfer.to);
    }
  return reached;
}

// Entire protected stage remains in view. Ease from a slightly wider shot
// toward the active actors, then recover to exactly the same wide shot at
// each boundary. No caption, header, or actor can be cropped by this camera.
export function guidedCameraBounds(
  base: DiagramRect,
  focus: readonly DiagramRect[],
  progress: number,
): DiagramRect {
  const t = clamp01(progress);
  const envelope = Math.sin(Math.PI * t) ** 2;
  const px = base.width * (0.09 - 0.06 * envelope);
  const py = base.height * (0.09 - 0.06 * envelope);
  const center = { x: base.x + base.width / 2, y: base.y + base.height / 2 };
  const subject = focus.length
    ? {
        x: focus.reduce((n, r) => n + r.x + r.width / 2, 0) / focus.length,
        y: focus.reduce((n, r) => n + r.y + r.height / 2, 0) / focus.length,
      }
    : center;
  const dx =
    Math.max(-px, Math.min(px, (subject.x - center.x) * 0.12)) * envelope;
  const dy =
    Math.max(-py, Math.min(py, (subject.y - center.y) * 0.12)) * envelope;
  return {
    x: base.x - px + dx,
    y: base.y - py + dy,
    width: base.width + px * 2,
    height: base.height + py * 2,
  };
}

// A short state change emphasis that returns to the fixed actor slot.
export function guidedActorScale(progress: number) {
  return 1 + 0.12 * Math.sin(Math.PI * clamp01(progress)) ** 2;
}
