import { brandCompositionInputs } from "./brand-composition-contracts.ts";

function stamp(ms: number, separator: string) {
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return (
    pad(Math.floor(ms / 3600000)) +
    ":" +
    pad(Math.floor(ms / 60000) % 60) +
    ":" +
    pad(Math.floor(ms / 1000) % 60) +
    separator +
    pad(ms % 1000, 3)
  );
}

// Preserve measured scene-local millisecond offsets. As in legacy exports,
// round each absolute scene start once, not every successive scene duration.
export function brandVideoCaptions(input: unknown) {
  const { plan, narration } = brandCompositionInputs(input, "sidecar");
  if (!narration) throw new Error("Missing verified brand narration.");
  const fps = plan.content.format.fps;
  const cues = narration.scenes.flatMap((entry, index) => {
    const range = plan.scenes[index]!;
    const offset = Math.round((range.startFrame * 1000) / fps);
    return entry.captions.map((cue) => ({
      startMs: offset + cue.startMs,
      endMs: offset + cue.endMs,
      text: cue.text,
    }));
  });
  const contentEnd = Math.round(
    ((plan.durationInFrames - plan.outroFrames) * 1000) / fps,
  );
  let previousEnd = Math.round((plan.introFrames * 1000) / fps);
  for (const cue of cues) {
    if (
      cue.startMs < previousEnd ||
      cue.endMs <= cue.startMs ||
      cue.endMs > contentEnd
    )
      throw new Error("Invalid global brand caption timing.");
    previousEnd = cue.endMs;
  }
  return {
    cues,
    srt:
      cues
        .map(
          (cue, index) =>
            index +
            1 +
            "\n" +
            stamp(cue.startMs, ",") +
            " --> " +
            stamp(cue.endMs, ",") +
            "\n" +
            cue.text,
        )
        .join("\n\n") + "\n",
    vtt:
      "WEBVTT\n\n" +
      cues
        .map(
          (cue) =>
            stamp(cue.startMs, ".") +
            " --> " +
            stamp(cue.endMs, ".") +
            "\n" +
            cue.text.replace(/&/g, "&amp;"),
        )
        .join("\n\n") +
      "\n",
  };
}
