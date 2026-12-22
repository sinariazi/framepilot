// The pinned Remotion CLI prints these plain progress lines on non-TTY stdout.
// Only exact frame counts for the frozen input are accepted. No elapsed-time
// simulation, log forwarding, or completion based on renderer output.
export function renderProgressReader(episodeFrames: readonly number[]) {
  if (
    !episodeFrames.length ||
    episodeFrames.some((frames) => !Number.isSafeInteger(frames) || frames < 1)
  )
    throw new Error("Invalid render progress frame counts.");
  const total = episodeFrames.reduce((sum, frames) => sum + frames, 0);
  let index = episodeFrames.length === 1 ? 0 : -1;
  let offset = 0;
  let highest = 5;

  return (line: string): number | undefined => {
    if (line.length > 512) return;
    if (episodeFrames.length > 1 && line.startsWith("{")) {
      try {
        const event = JSON.parse(line) as {
          event?: string;
          episode?: number;
          frames?: number;
        } | null;
        if (
          event?.event === "modular-render.episode-start" &&
          index + 1 < episodeFrames.length &&
          event.episode === index + 2 &&
          event.frames === episodeFrames[index + 1]
        ) {
          if (index >= 0) offset += episodeFrames[index]!;
          index++;
        }
      } catch {
        // Other output isn't progress evidence.
      }
    }
    if (index < 0 || index >= episodeFrames.length) return;
    const frames = episodeFrames[index]!;
    const match =
      /^(Rendered|Encoded) (\d{1,9})\/(\d{1,9})(?:, time remaining: [^\r\n]{1,80})?$/.exec(
        line.trim(),
      );
    if (!match) return;
    const count = Number(match[2]);
    if (Number(match[3]) !== frames || count > frames) return;
    // Reserve 15% for encoding within each part, then leave mastering,
    // artifact verification and transactional publication outside this range.
    const fraction =
      match[1] === "Rendered"
        ? (0.85 * count) / frames
        : 0.85 + (0.15 * count) / frames;
    const value = Math.min(
      89,
      5 + Math.floor((85 * (offset + frames * fraction)) / total),
    );
    if (value <= highest) return;
    highest = value;
    return value;
  };
}
