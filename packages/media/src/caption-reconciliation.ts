import { createHash } from "node:crypto";
import { KOKORO_ID } from "./kokoro.ts";
import { QWEN_ID } from "./qwen.ts";
import { LIMITS, type Scene } from "@framepilot/schemas";
import { CaptionError, validateCaptions } from "./captions.ts";
import { validateCaptionRecord, type CaptionSource } from "./caption-record.ts";
import {
  captionEquivalence,
  captionNegations,
  exactRecognitionTexts,
  technicalRecognitionTexts,
  type CaptionNumberPolicy,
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
// Only an exact adjacent raw boundary can justify splitting an ordinary
// approved lexical compound. Numeric, negation, unit and identifier forms
// stay on the original protected path; punctuation is not a license to split.
function boundaryCompound(left: string, right: string) {
  const last = words(left).at(-1)?.toLowerCase() ?? "";
  const first = words(right)[0]?.toLowerCase() ?? "";
  const tail = /^([a-z]+)[,.!?;:]?$/.exec(first);
  return /^[a-z]+$/.test(last) && tail ? last + "-" + tail[1] : undefined;
}

function splitLexicalCompounds(
  script: readonly string[],
  raw: readonly string[],
) {
  const evidence = new Set(
    raw.slice(1).map((text, i) => boundaryCompound(raw[i]!, text)),
  );
  const tokens: string[] = [];
  const splits = new Map<number, string>();
  for (const word of script) {
    const parts = /^([A-Za-z]+)-([A-Za-z]+)([,.!?;:]?)$/.exec(word);
    const key = parts
      ? parts[1]!.toLowerCase() + "-" + parts[2]!.toLowerCase()
      : "";
    if (
      parts &&
      evidence.has(key) &&
      [word, parts[1]!, parts[2]!].every(
        (part) => captionEquivalence(part).protectedValues.length === 0,
      )
    ) {
      tokens.push(parts[1]! + "-");
      splits.set(tokens.length, key);
      tokens.push(parts[2]! + parts[3]!);
    } else tokens.push(word);
  }
  return { tokens, splits };
}

// Rejoin the original spelling when a candidate includes both pieces.
// Across a real cue boundary the hyphen remains on the first piece.
function scriptText(
  tokens: readonly string[],
  splits: ReadonlyMap<number, string>,
  start: number,
  end: number,
) {
  return tokens
    .slice(start, end)
    .map((word, i) => (i === 0 || splits.has(start + i) ? word : " " + word))
    .join("");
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
// Repair compact ASR clock notation only when the complete cue occurs
// uniquely in the approved script after an exact contextual substitution.
// Never change raw evidence, cue boundaries, or protected numeric checks.
function clockRecognitionTexts(approved: string, raw: readonly string[]) {
  const hours =
    "one two three four five six seven eight nine ten eleven twelve".split(" ");
  const tens = ["", "", "twenty", "thirty", "forty", "fifty"];
  const small =
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
      " ",
    );
  const script = normalizedWords(approved).join(" ");
  return raw.map((cue) => {
    const candidate = cue.replace(
      /\b(at)\s+(1[0-2]|[1-9])[:.]?([0-5]\d)\b(?![\d:]|\.\d)/gi,
      (original, at: string, hour: string, minute: string) => {
        const m = Number(minute);
        if (m < 10) return original;
        const spoken =
          m < 20
            ? small[m]!
            : tens[Math.floor(m / 10)]! + (m % 10 ? " " + small[m % 10]! : "");
        return at + " " + hours[Number(hour) - 1]! + " " + spoken;
      },
    );
    if (candidate === cue) return cue;
    const phrase = normalizedWords(candidate).join(" ");
    if (phrase.split(" ").length < 5) return cue;
    const matches = (" " + script + " ").split(" " + phrase + " ").length - 1;
    return matches === 1 ? candidate : cue;
  });
}

export function reconcileCaptionRecord(input: unknown, source: CaptionSource) {
  const raw = validateCaptionRecord(input, source);
  if (
    !["en", "en-us"].includes(source.language.toLowerCase()) ||
    source.asset.kind !== "audio" ||
    source.asset.mimeType !== "audio/wav" ||
    source.asset.provenance.source !== "generated" ||
    ![KOKORO_ID, QWEN_ID].some(
      (provider) => provider === source.asset.provenance.provider,
    ) ||
    !["whisper-cpp-base.en", "whisper-cpp-small.en"].includes(raw.provider)
  )
    reject(
      "Only verified Kokoro or Qwen English narration and raw Whisper cues are supported.",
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
  const script = words(source.transcript);
  if (script.length > 400) reject("Unsupported script word count.");
  const total = normalized(source.transcript).length;
  if (!total) reject("No spoken script words.");
  let cells = 0;
  const technical = technicalRecognitionTexts(
    source.transcript,
    raw.cues.map((cue) => cue.text),
  );
  const recognized = clockRecognitionTexts(source.transcript, technical);
  const usedClockEquivalence = recognized.some(
    (text, i) => text !== technical[i],
  );
  const usedTechnicalHomophone = technical.some(
    (text, i) => normalized(text) !== normalized(raw.cues[i]!.text),
  );
  const rawTexts = raw.cues.map((cue) => cue.text);
  function align(
    tokens: readonly string[],
    splits: ReadonlyMap<number, string>,
    comparisonTexts: readonly string[] = recognized,
    exactOnly = false,
    numberPolicy: CaptionNumberPolicy = "legacy",
  ) {
    const equivalent = (text: string) => captionEquivalence(text, numberPolicy);
    if (tokens.length > 400 || tokens.length < raw.cues.length)
      return undefined;
    let states = new Map<number, Match>([
      [0, { cost: 0, ways: 1, ends: [], usedEquivalence: false }],
    ]);
    let rawCount = 0;
    const drift = Math.min(12, Math.max(3, Math.ceil(tokens.length * 0.12)));
    const prefixCounts = tokens.map(
      (_, i) => equivalent(scriptText(tokens, splits, 0, i + 1)).tokens.length,
    );
    for (const [cueIndex, cue] of raw.cues.entries()) {
      const rawForm = equivalent(comparisonTexts[cueIndex]!);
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
          // An internal split is legal only where the actual measured cues
          // meet at that exact lexical pair. No arbitrary mid-word boundaries.
          if (
            splits.has(end) &&
            splits.get(end) !==
              boundaryCompound(cue.text, rawTexts[cueIndex + 1] ?? "")
          )
            continue;
          const text = scriptText(tokens, splits, start, end);
          if (text.length > 120) continue;
          const key = start + ":" + end;
          let form = memo.get(key);
          if (!form) {
            form = equivalent(text);
            memo.set(key, form);
          }
          if (
            Math.abs(form.tokens.length - rawForm.tokens.length) > window ||
            JSON.stringify(form.protectedValues) !==
              JSON.stringify(rawForm.protectedValues)
          )
            continue;
          if (
            exactOnly &&
            JSON.stringify(form.tokens) !== JSON.stringify(rawForm.tokens)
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
          if (cells > 12_000_000)
            reject("Alignment computation limit exceeded.");
          const cost =
            original === candidate ? 0 : distance(original, candidate);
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
      if (!next.size) return undefined;
      states = next;
    }
    const best = states.get(tokens.length);
    if (best && best.ways !== 1)
      reject("Incomplete or ambiguous full-script alignment.");
    return best;
  }
  // Existing behavior takes precedence. Only a failed ordinary alignment
  // may try the bounded exact-boundary alternative, within the same budget.
  let tokens: readonly string[] = script;
  let splits: ReadonlyMap<number, string> = new Map();
  let best = align(tokens, splits);
  let splitUsed = false;
  if (!best) {
    const candidate = splitLexicalCompounds(script, rawTexts);
    if (candidate.splits.size) {
      tokens = candidate.tokens;
      splits = candidate.splits;
      best = align(tokens, splits);
      splitUsed = best?.ends.some((end) => splits.has(end)) ?? false;
      if (!splitUsed) best = undefined;
    }
  }
  let exactUsed = false;
  if (!best) {
    const comparisonTexts = exactRecognitionTexts(source.transcript, rawTexts);
    if (
      comparisonTexts.some(
        (text, i) => normalized(text) !== normalized(rawTexts[i]!),
      )
    ) {
      // Keep the existing path and version for all previously accepted
      // output. New substitutions may only authorize a fully exact match.
      tokens = script;
      splits = new Map();
      best = align(tokens, splits, comparisonTexts, true);
      exactUsed = !!best;
      splitUsed = false;
    }
  }
  // Preserve all previously accepted reconciliation versions. Only the
  // unresolved case may use the new exact numeric notation equivalence with
  // the existing bounded lexical alignment, never relaxed numeric checks.
  let scaleUsed = false;
  if (!best) {
    const rawFull = rawTexts.join(" ");
    const equivalent = (text: string) =>
      captionEquivalence(text, "integer-scale-v1");
    const rawValues = equivalent(rawFull).protectedValues;
    const scriptValues = equivalent(source.transcript).protectedValues;
    const changed = [source.transcript, ...rawTexts].some(
      (text) => captionEquivalence(text).value !== equivalent(text).value,
    );
    if (
      changed &&
      JSON.stringify(rawValues) === JSON.stringify(scriptValues) &&
      JSON.stringify(captionNegations(rawFull)) ===
        JSON.stringify(captionNegations(source.transcript))
    ) {
      tokens = script;
      splits = new Map();
      best = align(tokens, splits, rawTexts, false, "integer-scale-v1");
      scaleUsed = !!best;
    }
  }
  if (!best) reject("No sufficiently close monotonic alignment.");
  let start = 0;
  const cues = raw.cues.map((cue, i) => {
    const end = best.ends[i]!;
    const text = scriptText(tokens, splits, start, end);
    start = end;
    return { ...cue, text };
  });
  const version = scaleUsed
    ? "script-reconcile-v8"
    : exactUsed
      ? "script-reconcile-v7"
      : usedClockEquivalence
        ? "script-reconcile-v6"
        : splitUsed
          ? "script-reconcile-v5"
          : usedTechnicalHomophone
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
