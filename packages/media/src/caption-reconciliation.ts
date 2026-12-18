import { createHash } from "node:crypto";
import { LIMITS, type Scene } from "@framepilot/schemas";
import { CaptionError, validateCaptions } from "./captions.ts";
import { validateCaptionRecord, type CaptionSource } from "./caption-record.ts";
import {
  captionEquivalence,
  technicalRecognitionTexts,
} from "./caption-equivalence.ts";

// Review-only reconciliation of verified, synthesized English narration.
// Measured cue boundaries are fixed. This is not word-level forced alignment.
const VERSION = "script-reconcile-v1";
const normalized = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
const words = (text: string) => text.trim().split(/\s+/);
const normalizedWords = (text: string) =>
  words(text).map(normalized).filter(Boolean);
function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next.push(
        Math.min(
          row[j]! + 1,
          next[j - 1]! + 1,
          row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
        ),
      );
    row = next;
  }
  return row[b.length]!;
}
function reject(message: string): never {
  throw new CaptionError(
    "INVALID_CUES",
    "Script reconciliation HOLD: " + message,
  );
}
// Shared policy for production and read-only media qualification.
export function shouldReconcileSceneCaptions(
  scene: Scene,
  authoredReview = false,
) {
  return (
    authoredReview ||
    (scene.type === "diagram" && !!(scene.queueExample || scene.authoredMotion))
  );
}

type Match = {
  cost: number;
  ways: number;
  ends: number[];
  usedEquivalence: boolean;
};
export function reconcileCaptionRecord(input: unknown, source: CaptionSource) {
  const raw = validateCaptionRecord(input, source);
  if (
    !["en", "en-us"].includes(source.language.toLowerCase()) ||
    source.asset.kind !== "audio" ||
    source.asset.mimeType !== "audio/wav" ||
    source.asset.provenance.source !== "generated" ||
    source.asset.provenance.provider !== "kokoro-onnx-v1.0" ||
    !["whisper-cpp-base.en", "whisper-cpp-small.en"].includes(raw.provider)
  )
    reject(
      "Only verified Kokoro English narration and raw Whisper cues are supported.",
    );
  if (
    createHash("sha256").update(source.transcript).digest("hex") !==
    source.narrationHash
  )
    throw new CaptionError(
      "STALE",
      "Script fingerprint differs from caption source.",
    );
  if (
    !source.transcript.trim() ||
    source.transcript.length > LIMITS.maxNarrationChars ||
    raw.cues.length > 64 ||
    raw.cues.some((c) => c.text.length > 120)
  )
    reject("Unsupported reconciliation bounds.");
  const tokens = words(source.transcript);
  if (tokens.length > 400 || tokens.length < raw.cues.length)
    reject("Unsupported script word count.");
  const total = normalized(source.transcript).length;
  if (!total) reject("No spoken script words.");
  let states = new Map<number, Match>([
    [0, { cost: 0, ways: 1, ends: [], usedEquivalence: false }],
  ]);
  let cells = 0,
    rawCount = 0;
  const drift = Math.min(12, Math.max(3, Math.ceil(tokens.length * 0.12)));
  const prefixCounts = tokens.map(
    (_, i) =>
      captionEquivalence(tokens.slice(0, i + 1).join(" ")).tokens.length,
  );
  const recognized = technicalRecognitionTexts(
    source.transcript,
    raw.cues.map((cue) => cue.text),
  );
  const usedTechnicalHomophone = recognized.some(
    (text, i) => normalized(text) !== normalized(raw.cues[i]!.text),
  );
  for (const [cueIndex, cue] of raw.cues.entries()) {
    const rawForm = captionEquivalence(recognized[cueIndex]!);
    const original = rawForm.value;
    const originalWords = normalizedWords(cue.text);
    if (!original) reject("Empty normalized cue.");
    rawCount += rawForm.tokens.length;
    const window = Math.min(
      3,
      Math.max(1, Math.ceil(originalWords.length * 0.2)),
    );
    const next = new Map<number, Match>();
    const memo = new Map<string, ReturnType<typeof captionEquivalence>>();
    for (const [start, match] of states) {
      for (
        let end = Math.max(start + 1, start + rawForm.tokens.length - window);
        end <=
        Math.min(
          tokens.length,
          start + words(cue.text).length + window + rawForm.numberTokens * 9,
        );
        end++
      ) {
        if (Math.abs(prefixCounts[end - 1]! - rawCount) > drift) continue;
        const text = tokens.slice(start, end).join(" ");
        if (text.length > 120) continue;
        const key = start + ":" + end;
        let form = memo.get(key);
        if (!form) {
          form = captionEquivalence(text);
          memo.set(key, form);
        }
        if (
          Math.abs(form.tokens.length - rawForm.tokens.length) > window ||
          JSON.stringify(form.protectedValues) !==
            JSON.stringify(rawForm.protectedValues)
        )
          continue;
        const candidate = form.value;
        const usedEquivalence =
          normalized(text) !== normalized(cue.text) &&
          (form.numberTokens > 0 || rawForm.numberTokens > 0);
        if (!candidate) continue;
        const bound = Math.floor(
          Math.max(original.length, candidate.length) * 0.25,
        );
        if (Math.abs(original.length - candidate.length) > bound) continue;
        if (original !== candidate) {
          // Require multiple surviving lexical anchors for a changed cue.
          const anchors = new Set(
            normalizedWords(text).filter(
              (w) => w.length >= 3 && originalWords.includes(w),
            ),
          );
          if (anchors.size < 2) continue;
        }
        cells += original.length * candidate.length;
        if (cells > 12_000_000) reject("Alignment computation limit exceeded.");
        const cost = original === candidate ? 0 : distance(original, candidate);
        if (cost > bound || match.cost + cost > Math.floor(total * 0.12))
          continue;
        const combined = match.cost + cost;
        const previous = next.get(end);
        if (!previous || combined < previous.cost)
          next.set(end, {
            cost: combined,
            ways: match.ways,
            ends: [...match.ends, end],
            usedEquivalence: match.usedEquivalence || usedEquivalence,
          });
        else if (combined === previous.cost)
          previous.ways = Math.min(2, previous.ways + match.ways);
      }
    }
    if (!next.size) reject("No sufficiently close monotonic alignment.");
    states = next;
  }
  const best = states.get(tokens.length);
  if (!best || best.ways !== 1)
    reject("Incomplete or ambiguous full-script alignment.");
  let start = 0;
  const cues = raw.cues.map((cue, i) => {
    const end = best.ends[i]!;
    const text = tokens.slice(start, end).join(" ");
    start = end;
    return { ...cue, text };
  });
  const version = usedTechnicalHomophone
    ? "script-reconcile-v4"
    : best.usedEquivalence
      ? "script-reconcile-v3"
      : VERSION;
  const corrected = validateCaptionRecord(
    {
      ...raw,
      provider: raw.provider + "+" + version,
      cues: validateCaptions(cues, source.asset.durationMs),
    },
    source,
  );
  const changes = corrected.cues.flatMap((cue, i) =>
    cue.text === raw.cues[i]!.text
      ? []
      : [{ cueId: cue.id, before: raw.cues[i]!.text, after: cue.text }],
  );
  return {
    version,
    raw,
    corrected,
    changes,
    editDistance: best.cost,
    normalizedScriptLength: total,
    timingChanged: false,
    reviewRequired: true,
  };
}
