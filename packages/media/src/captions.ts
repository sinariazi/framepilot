import { CaptionSchema, LIMITS, type Caption } from "@framepilot/schemas";

export class CaptionError extends Error {
  constructor(
    readonly code:
      | "INVALID_INPUT"
      | "INVALID_CUES"
      | "STALE"
      | "UNAVAILABLE"
      | "ABORTED"
      | "TIMEOUT"
      | "PROCESS_FAILED",
    message: string,
  ) {
    super(message);
    this.name = "CaptionError";
  }
}

export function validateCaptions(
  input: unknown,
  durationMs: number,
): Caption[] {
  if (
    !Number.isInteger(durationMs) ||
    durationMs < 1 ||
    durationMs > LIMITS.maxVideoSeconds * 1000 ||
    !Array.isArray(input) ||
    input.length < 1 ||
    input.length > LIMITS.maxCaptionsPerScene
  )
    throw new CaptionError(
      "INVALID_CUES",
      "Invalid caption count or audio duration.",
    );
  const ids = new Set<string>();
  let previousEnd = 0;
  return input.map((raw: unknown) => {
    const cue = CaptionSchema.safeParse(raw);
    if (!cue.success)
      throw new CaptionError("INVALID_CUES", "Invalid caption schema.");
    const value = cue.data;
    if (
      ids.has(value.id) ||
      value.startMs < previousEnd ||
      value.endMs > durationMs ||
      !value.text.trim() ||
      /[\x00-\x1f\x7f<>]/.test(value.text) ||
      value.text.includes("-->")
    )
      throw new CaptionError(
        "INVALID_CUES",
        "Caption IDs, timing or plain text are invalid.",
      );
    ids.add(value.id);
    previousEnd = value.endMs;
    return value;
  });
}

function obj(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new CaptionError("INVALID_CUES", "Invalid Whisper JSON.");
  return value as Record<string, unknown>;
}

export function parseWhisperCaptions(
  input: unknown,
  durationMs: number,
): Caption[] {
  const report = obj(input);
  if (
    !Array.isArray(report.transcription) ||
    report.transcription.length > LIMITS.maxCaptionsPerScene
  )
    throw new CaptionError(
      "INVALID_CUES",
      "Invalid Whisper transcription segments.",
    );
  const cues: Caption[] = [];
  for (const raw of report.transcription) {
    const segment = obj(raw);
    const offsets = obj(segment.offsets);
    if (
      typeof segment.text !== "string" ||
      typeof offsets.from !== "number" ||
      typeof offsets.to !== "number" ||
      !Number.isInteger(offsets.from) ||
      !Number.isInteger(offsets.to) ||
      offsets.from < 0 ||
      offsets.to < offsets.from ||
      offsets.to > durationMs + 250
    )
      throw new CaptionError(
        "INVALID_CUES",
        "Whisper segment timestamps exceed allowed bounds.",
      );
    const text = segment.text.replace(/\s+/g, " ").trim();
    if (offsets.from === offsets.to) {
      // Whisper split-on-word can emit a trailing word at the previous
      // segment's exact end. Preserve it without inventing timing.
      const previous = cues.at(-1);
      if (
        !text ||
        !previous ||
        previous.endMs !== offsets.from ||
        offsets.from > durationMs
      )
        throw new CaptionError(
          "INVALID_CUES",
          "Unattached zero-duration Whisper segment.",
        );
      previous.text += " " + text;
      continue;
    }
    if (!text) continue;
    // Whisper operates in 10 ms increments and can round past the audio end.
    const endMs = Math.min(offsets.to, durationMs);
    cues.push({
      id: "cue-" + (cues.length + 1),
      startMs: offsets.from,
      endMs,
      text,
    });
  }
  return validateCaptions(cues, durationMs);
}

function timestamp(ms: number, separator: string): string {
  const pad = (n: number, length = 2) => String(n).padStart(length, "0");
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

export function serializeSrt(input: unknown, durationMs: number): string {
  return (
    validateCaptions(input, durationMs)
      .map(
        (cue, index) =>
          index +
          1 +
          "\n" +
          timestamp(cue.startMs, ",") +
          " --> " +
          timestamp(cue.endMs, ",") +
          "\n" +
          cue.text,
      )
      .join("\n\n") + "\n"
  );
}
export function serializeVtt(input: unknown, durationMs: number): string {
  return (
    "WEBVTT\n\n" +
    validateCaptions(input, durationMs)
      .map(
        (cue) =>
          timestamp(cue.startMs, ".") +
          " --> " +
          timestamp(cue.endMs, ".") +
          "\n" +
          cue.text.replace(/&/g, "&amp;"),
      )
      .join("\n\n") +
    "\n"
  );
}
