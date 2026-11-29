import { LIMITS, type Caption } from "@framepilot/schemas";

function availableId(cues: readonly Caption[]) {
  const ids = new Set(cues.map((cue) => cue.id));
  for (let i = 1; i <= LIMITS.maxCaptionsPerScene + 1; i++) {
    const id = "manual-cue-" + i;
    if (!ids.has(id)) return id;
  }
  throw Error("No available cue ID.");
}
function visible(start: number, end: number, fps: number) {
  return (
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    start >= 0 &&
    end > start &&
    Math.ceil((end * fps) / 1000) > Math.ceil((start * fps) / 1000)
  );
}
export function addCaption(
  cues: readonly Caption[],
  duration: number,
  fps: number,
): Caption[] | undefined {
  if (cues.length >= LIMITS.maxCaptionsPerScene) return;
  let start = 0;
  for (let i = 0; i <= cues.length; i++) {
    const next = cues[i];
    const boundary = next ? next.startMs : duration;
    const end = Math.min(boundary, start + 2000);
    if (visible(start, end, fps)) {
      const cue = {
        id: availableId(cues),
        startMs: start,
        endMs: end,
        text: "",
      };
      return [...cues.slice(0, i), cue, ...cues.slice(i)];
    }
    if (next) start = next.endMs;
  }
}
export function removeCaption(
  cues: readonly Caption[],
  index: number,
): Caption[] | undefined {
  if (cues.length <= 1 || !cues[index]) return;
  return cues.filter((_, i) => i !== index);
}
export function splitCaption(
  cues: readonly Caption[],
  index: number,
  fps: number,
): Caption[] | undefined {
  const cue = cues[index];
  if (!cue || cues.length >= LIMITS.maxCaptionsPerScene) return;
  const words = cue.text.trim().split(/\s+/);
  if (words.length < 2) return;
  const cut = Math.ceil(words.length / 2);
  const midpoint = Math.floor(
    cue.startMs + ((cue.endMs - cue.startMs) * cut) / words.length,
  );
  if (
    !visible(cue.startMs, midpoint, fps) ||
    !visible(midpoint, cue.endMs, fps)
  )
    return;
  return [
    ...cues.slice(0, index),
    { ...cue, endMs: midpoint, text: words.slice(0, cut).join(" ") },
    {
      ...cue,
      id: availableId(cues),
      startMs: midpoint,
      text: words.slice(cut).join(" "),
    },
    ...cues.slice(index + 1),
  ];
}
