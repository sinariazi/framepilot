import { LIMITS } from "./primitives.ts";

// Conservative wall-clock budgets, not throughput estimates. The frame count
// comes from the validated measured timeline, never a request-supplied timeout.
export const MAX_NARRATED_RENDER_MS = 3600000;
export const MAX_RENDER_DECODE_MS = 600000;
const MIN_NARRATED_RENDER_MS = 900000;
const MIN_RENDER_DECODE_MS = 120000;
const RENDER_OVERHEAD_MS = 120000;
const SUPERVISOR_OVERHEAD_MS = 80000;
export const MAX_UNMASTERED_RENDER_SUPERVISION_MS =
  MAX_NARRATED_RENDER_MS + MAX_RENDER_DECODE_MS + SUPERVISOR_OVERHEAD_MS;
const MASTERING_PROCESS_OVERHEAD_MS = 5000;
export const MAX_RENDER_SUPERVISION_MS = MAX_UNMASTERED_RENDER_SUPERVISION_MS +
  MAX_RENDER_DECODE_MS + MASTERING_PROCESS_OVERHEAD_MS;
// The reported renderer time must fit inside the absolute supervision bound.
// Preserve compatibility with previously accepted short-render metadata.
export const MAX_RENDER_ELAPSED_MS = MAX_RENDER_SUPERVISION_MS;

export function narratedRenderDeadlines(frames: number) {
  if (
    !Number.isSafeInteger(frames) ||
    frames < 1 ||
    frames > LIMITS.maxVideoSeconds * 60
  )
    throw new Error("Invalid frame count for render deadlines.");
  const renderMs = Math.min(
    MAX_NARRATED_RENDER_MS,
    Math.max(MIN_NARRATED_RENDER_MS, RENDER_OVERHEAD_MS + frames * 120),
  );
  const decodeMs = Math.min(
    MAX_RENDER_DECODE_MS,
    Math.max(MIN_RENDER_DECODE_MS, frames * 20),
  );
  return {
    renderMs,
    decodeMs,
    supervisorMs: renderMs + decodeMs + SUPERVISOR_OVERHEAD_MS,
  };
}

// The mastered workflow receives one bounded whole-film audio pass budget.
// Direct historical CLI and intermediate episode deadlines remain unchanged.
export function masteredRenderSupervisionMs(frames: number) {
  const deadlines = narratedRenderDeadlines(frames);
  return deadlines.supervisorMs + deadlines.decodeMs + MASTERING_PROCESS_OVERHEAD_MS;
}
