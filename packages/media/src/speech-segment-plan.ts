// Versioned, language-specific production plan. Never rewrite approved words.
export const SPEECH_SEGMENT_POLICY = "english-segments-v1";
const words = (value: string) => value.trim().split(/\s+/u).filter(Boolean);
const MAX_WORDS = 28;
const MIN_WORDS = 4;
export const MAX_SPEECH_SEGMENTS = 18;

export function planSpeechSegments(text: string): string[] {
  const segments: string[] = [];
  let pending: string[] = [];
  for (const sentence of new Intl.Segmenter("en", {
    granularity: "sentence",
  }).segment(text)) {
    const next = words(sentence.segment);
    if (!next.length) continue;
    if (pending.length && pending.length + next.length > MAX_WORDS) {
      segments.push(pending.join(" "));
      pending = [];
    }
    pending.push(...next);
    while (pending.length > MAX_WORDS) {
      // Prefer a clause boundary; never split a word. Avoid tiny trailing fragments.
      let cut = MAX_WORDS;
      for (let i = MAX_WORDS; i >= 8; i--) {
        if (/[,;:]$/u.test(pending[i - 1]!)) {
          cut = i;
          break;
        }
      }
      if (pending.length - cut < MIN_WORDS) cut = pending.length - MIN_WORDS;
      segments.push(pending.splice(0, cut).join(" "));
    }
    if (pending.length >= 8) {
      segments.push(pending.join(" "));
      pending = [];
    }
  }
  if (pending.length) {
    const tail = segments.at(-1);
    if (tail && words(tail).length + pending.length <= MAX_WORDS) {
      segments[segments.length - 1] = tail + " " + pending.join(" ");
    } else segments.push(pending.join(" "));
  }
  return segments;
}

// Adaptive second pass: prefer an existing punctuation boundary or a conjunction.
// No phonetic spelling or rephrasing; even punctuation remains unchanged.
export function splitFailedSpeechSegment(text: string): string[] {
  const tokens = words(text);
  const candidates = tokens.flatMap((word, i) => {
    const cut = i + 1;
    return cut >= MIN_WORDS &&
      tokens.length - cut >= MIN_WORDS &&
      (/[,;:.!?]$/u.test(word) ||
        /^(and|but|because|while|if)$/iu.test(tokens[cut] ?? ""))
      ? [cut]
      : [];
  });
  candidates.sort(
    (a, b) => Math.abs(a - tokens.length / 2) - Math.abs(b - tokens.length / 2),
  );
  const cut = candidates[0];
  return cut === undefined
    ? [text]
    : [tokens.slice(0, cut).join(" "), tokens.slice(cut).join(" ")];
}

// Advisory, not a pronunciation oracle. Existing packages remain valid.
export function speechAuthoringAdvisories(text: string) {
  const plan = planSpeechSegments(text);
  const advisories: string[] = [];
  if (plan.length > MAX_SPEECH_SEGMENTS)
    advisories.push("Segment recovery budget exceeded; prefer shorter scenes.");
  if (
    [
      ...new Intl.Segmenter("en", { granularity: "sentence" }).segment(text),
    ].some((s) => words(s.segment).length > MAX_WORDS)
  )
    advisories.push("Long sentence; prefer natural short clauses.");
  if (/\b[A-Z]{2,}\b|\b\w+\/\w+\b|\b\w+\d+\b/u.test(text))
    advisories.push(
      "Review spoken acronyms, identifiers and technical notation.",
    );
  if (
    /\b(?:oldest queue age|queue age|cache hit rates|emitting service)\b/iu.test(
      text,
    )
  )
    advisories.push(
      "Review acoustically ambiguous technical phrasing before approval.",
    );
  return advisories;
}
