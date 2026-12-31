// Canonical comparison tokens for bounded English caption reconciliation.
// Unsupported numeric expressions remain literal, never silently stripped.
const small =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const tens = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];

// Shared guard for contractions and explicit negation. The exact wording
// is retained; no semantic substitutions are made.
export function captionNegations(text: string) {
  return (
    text
      .toLowerCase()
      .replaceAll("’", "'")
      .match(
        /\b(?:no|not|never|without|cannot|neither|nor|none|nothing|nobody|nowhere|[a-z]+n't)\b/g,
      ) ?? []
  );
}

const clean = (word: string) =>
  word
    .normalize("NFKC")
    .toLowerCase()
    .replace(/^[“"'(]+|[”"'),.!?;:]+$/gu, "");
const lexical = (word: string) => word.replace(/[^\p{L}\p{N}]/gu, "");
const digit = (word: string) =>
  /^(?:0|[1-9]\d{0,8}|[1-9]\d{0,2}(?:,\d{3}){1,2})$/.test(word);
const scale = (word: string | undefined) =>
  word === "million" ? 1_000_000 : word === "thousand" ? 1000 : 0;

function spokenInteger(
  words: readonly string[],
  start: number,
): { value: number; end: number } | undefined {
  function belowHundred(i: number) {
    const n = small.indexOf(words[i] ?? "");
    if (n >= 0) return { value: n, end: i + 1 };
    const t = tens.indexOf(words[i] ?? "");
    if (t < 2) return undefined;
    const u = small.indexOf(words[i + 1] ?? "");
    return u > 0 && u < 10
      ? { value: 10 * t + u, end: i + 2 }
      : { value: 10 * t, end: i + 1 };
  }
  function belowThousand(i: number) {
    const n = words[i] === "a" ? 1 : small.indexOf(words[i] ?? "");
    if (n > 0 && n < 10 && words[i + 1] === "hundred") {
      const after = i + 2;
      const rest = belowHundred(after + (words[after] === "and" ? 1 : 0));
      return rest && rest.value > 0
        ? { value: n * 100 + rest.value, end: rest.end }
        : { value: n * 100, end: after };
    }
    return belowHundred(i);
  }
  let i = start,
    value = 0,
    priorScale = Infinity;
  for (let group = 0; group < 3; group++) {
    const part =
      belowThousand(i) ??
      (words[i] === "a" && scale(words[i + 1])
        ? { value: 1, end: i + 1 }
        : undefined);
    if (!part) break;
    const factor = scale(words[part.end]);
    if (!factor || factor >= priorScale || part.value === 0) {
      return { value: value + part.value, end: part.end };
    }
    value += part.value * factor;
    priorScale = factor;
    i = part.end + 1;
    // Optional conjunction must connect the *same* quantity.
    if (words[i] === "and" && belowThousand(i + 1)) i++;
  }
  return i === start ? undefined : { value, end: i };
}

// Directional ASR-only repair of an observed English networking homophone.
// Require the approved technical phrase, not just a number elsewhere in
// the narration. Context may straddle fixed measured cue boundaries.
export function technicalRecognitionTexts(
  approved: string,
  rawTexts: readonly string[],
): readonly string[] {
  if (!/\blayer\s+(?:four|4)\s+(?:load\s+)?balancers?\b/iu.test(approved))
    return rawTexts;
  const cueWords = rawTexts.map((text) => text.trim().split(/\s+/));
  const flat = cueWords.flatMap((tokens, cue) =>
    tokens.map((word, index) => ({ word, cue, index })),
  );
  for (let i = 1; i + 1 < flat.length; i++) {
    // Bare words only: "layer, for" is not a technical compound.
    if (
      flat[i - 1]!.word.toLowerCase() !== "layer" ||
      flat[i]!.word.toLowerCase() !== "for"
    )
      continue;
    const next = flat[i + 1]!.word.toLowerCase() === "load" ? i + 2 : i + 1;
    if (!/^balancers?[.!?,;:]?$/iu.test(flat[next]?.word ?? "")) continue;
    const token = flat[i]!;
    cueWords[token.cue]![token.index] = "four";
  }
  return cueWords.map((tokens) => tokens.join(" "));
}

// Legacy is retained for existing receipts and earlier reconciliation versions.
export type CaptionNumberPolicy = "legacy" | "integer-scale-v1";
export function captionEquivalence(
  text: string,
  numberPolicy: CaptionNumberPolicy = "legacy",
) {
  const words = text
    .trim()
    .split(/\s+/)
    .flatMap((word) => {
      const value = clean(word);
      const boundary = /[,;:!?\.]$/.test(word) ? ["\u0000"] : [];
      // Exact allowlisted protocol spelling. No arbitrary identifier splitting.
      const protocol = /^http\/?([23])(?:\.0)?$/.exec(value);
      if (protocol) return ["http", protocol[1]!, ...boundary];
      const measured = /^((?:0|[1-9]\d{0,8})(?:\.\d{1,6})?)(%|ms)$/.exec(value);
      if (measured)
        return [
          measured[1]!,
          measured[2] === "%" ? "percent" : "milliseconds",
          ...boundary,
        ];
      if (value === "requests/sec" || value === "requests/s")
        return ["requests", "per", "second", ...boundary];
      const hyphen =
        /^(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(one|two|three|four|five|six|seven|eight|nine)$/.exec(
          value,
        );
      return [
        ...(hyphen ? [hyphen[1]!, hyphen[2]!] : value ? [value] : []),
        ...boundary,
      ];
    });
  const comparable: string[] = [],
    protectedValues: string[] = [];
  let numberTokens = 0;
  function protectedToken(value: string) {
    comparable.push(value);
    protectedValues.push(value);
  }
  for (let i = 0; i < words.length;) {
    const word = words[i]!;
    if (word === "http" && /^[23]\.0$/.test(words[i + 1] ?? ""))
      words[i + 1] = words[i + 1]!.charAt(0);
    // A multiplicative factor is not a bare number or a percentage.
    // Accept only exact positive integer compounds and common spelled forms.
    const fold = /^(.+?)-?fold$/.exec(word);
    if (fold) {
      const stem = fold[1]!;
      const named = small.indexOf(stem);
      const magnitude = /^[1-9]\d{0,8}$/.test(stem)
        ? Number(stem)
        : named > 0
          ? named
          : stem === "hundred"
            ? 100
            : scale(stem) ||
              (tens.indexOf(stem) >= 2 ? tens.indexOf(stem) * 10 : 0);
      if (magnitude > 0) {
        protectedToken("fold:" + magnitude);
        numberTokens++;
        i++;
        continue;
      }
    }
    const decimal = /^(0|[1-9]\d{0,8})\.(\d{1,6})$/.exec(word);
    if (decimal) {
      protectedToken("decimal:" + decimal[1] + "." + decimal[2]);
      numberTokens++;
      i++;
      continue;
    }
    // A positive bounded integer coefficient followed by a scale is a
    // single quantity, e.g. "10 million" = "ten million" = "10000000".
    // Punctuation barriers, decimals, signs and unsupported scales remain
    // protected. Do not guess or round any magnitude.
    const factor =
      numberPolicy === "integer-scale-v1" && /^[1-9]\d{0,2}$/.test(word)
        ? scale(words[i + 1])
        : 0;
    const parsed = factor
      ? { value: Number(word) * factor, end: i + 2 }
      : digit(word)
        ? { value: Number(word.replaceAll(",", "")), end: i + 1 }
        : spokenInteger(words, i);
    if (parsed) {
      let end = parsed.end,
        fractional = "";
      if (words[end] === "point") {
        for (let j = end + 1; j < Math.min(words.length, end + 7); j++) {
          const index = small.indexOf(words[j]!);
          if (index < 0 || index > 9) break;
          fractional += index;
        }
        if (fractional) end += fractional.length + 1;
      }
      protectedToken(
        fractional
          ? "decimal:" + parsed.value + "." + fractional
          : "number:" + parsed.value,
      );
      numberTokens++;
      i = end;
      continue;
    }
    // Preserve all unsupported digit-bearing literals including sign, percent,
    // decimal precision and slash. This differs from punctuation normalization.
    if (/\d/u.test(word)) {
      protectedToken("literal:" + word);
      numberTokens++;
    } else {
      const plain = lexical(word);
      if (["ms", "millisecond", "milliseconds"].includes(plain))
        protectedToken("milliseconds");
      else if (["second", "seconds"].includes(plain)) protectedToken("second");
      else if (plain === "percent" || plain === "percentage")
        protectedToken(plain);
      else if (
        [
          "not",
          "no",
          "never",
          "without",
          "cannot",
          "minus",
          "negative",
          "plus",
          "positive",
          "point",
          "hundred",
          "thousand",
          "million",
          "billion",
          "first",
          "third",
        ].includes(plain)
      )
        protectedToken(plain);
      else if (plain) comparable.push(plain);
    }
    i++;
  }
  return {
    tokens: comparable,
    protectedValues,
    numberTokens,
    value: comparable.join(""),
  };
}

// A last-resort, exact-only recognition comparison. Do not feed these
// substitutions into fuzzy alignment. The caller must prove a unique full
// script alignment with equal canonical tokens at every measured cue.
export function exactRecognitionTexts(
  approved: string,
  rawTexts: readonly string[],
): readonly string[] {
  const cueWords = rawTexts.map((text) => text.trim().split(/\s+/));
  const flat = cueWords.flatMap((tokens, cue) =>
    tokens.map((word, index) => ({ word, cue, index })),
  );
  const tokens = flat.map(({ word }) => word.toLowerCase());
  function replace(i: number, replacement: string) {
    const { word, cue, index } = flat[i]!;
    cueWords[cue]![index] = replacement + (/[,.!?;:]$/.exec(word)?.[0] ?? "");
  }
  // Match a raw phrase even across adjacent measured cues. No punctuation
  // inside the phrase; optional punctuation on the final word only.
  function matches(i: number, phrase: readonly string[]) {
    return phrase.every((word, j) =>
      j === phrase.length - 1
        ? tokens[i + j]?.replace(/[,.!?;:]$/, "") === word
        : tokens[i + j] === word,
    );
  }
  for (let i = 0; i < flat.length; i++) {
    // Exact positive integer coefficients followed by a supported scale.
    // Do not consume decimals, signs, separators, or split numeric phrases.
    const coefficient = /^[1-9]\d{0,2}$/.test(tokens[i]!)
      ? Number(tokens[i])
      : 0;
    const factor = scale(tokens[i + 1]?.replace(/[,.!?;:]$/, ""));
    if (coefficient && factor && flat[i]!.cue === flat[i + 1]!.cue) {
      // Keep neighboring scale/number tokens protected by the caller.
      const last = flat[i + 1]!;
      const punctuation = /[,.!?;:]$/.exec(last.word)?.[0] ?? "";
      cueWords[flat[i]!.cue]![flat[i]!.index] =
        String(coefficient * factor) + punctuation;
      cueWords[last.cue]![last.index] = "";
    }
    // Standard spelling variation, directional to approved British spelling.
    if (/\backnowledgements?\b/i.test(approved)) {
      if (/^acknowledgments?[,.!?;:]?$/.test(tokens[i]!))
        replace(
          i,
          tokens[i]!.startsWith("acknowledgments")
            ? "acknowledgements"
            : "acknowledgement",
        );
    }
    // The singular/hyphenated ASR form of this specific setting name.
    if (
      /\ball acknowledgements setting\b/i.test(approved) &&
      matches(i, ["all-acknowledgement", "setting"])
    ) {
      replace(i, "all acknowledgements");
    }
    // A recognized technical phrase, not a global proper-name or
    // singular/plural equivalence. Preserve the cue containing each word.
    if (
      /\bin sync replicas\b/i.test(approved) &&
      matches(i, ["nsync", "replica"])
    ) {
      replace(i, "in sync");
      replace(i + 1, "replicas");
    }
    if (
      /\bwrites can still succeed\b/i.test(approved) &&
      matches(i, ["rights", "can", "still", "succeed"])
    ) {
      replace(i, "writes");
    }
    if (
      /\ball acknowledgements write must fail\b/i.test(approved) &&
      matches(i - 2, ["all", "acknowledgments", "right", "must", "fail"])
    ) {
      replace(i, "write");
    }
  }
  return cueWords.map((tokens) => tokens.filter(Boolean).join(" "));
}
