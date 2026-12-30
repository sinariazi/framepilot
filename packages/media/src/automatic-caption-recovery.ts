import { isDeepStrictEqual } from "node:util";
import { captionRecoveryEvidence } from "./caption-recovery.ts";
import { captionEquivalence } from "./caption-equivalence.ts";
import {
  validateCaptionRecord,
  type CaptionRecord,
  type CaptionSource,
} from "./caption-record.ts";
import {
  reviewMeasuredCaption,
  type MeasuredCaptionInput,
} from "./caption-review.ts";

// An independently recognized full script is required. Never prompt with
// the desired answer, force timestamps, or weaken reconciliation thresholds.
function negations(text: string) {
  return (
    text
      .toLowerCase()
      .replaceAll("’", "'")
      .match(
        /\b(?:no|not|never|without|cannot|neither|nor|none|nothing|nobody|nowhere|[a-z]+n't)\b/g,
      ) ?? []
  );
}
function tokens(text: string) {
  return captionEquivalence(text).tokens;
}
function tokenDistance(a: readonly string[], b: readonly string[]) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next.push(
        Math.min(
          row[j]! + 1,
          next[j - 1]! + 1,
          row[j - 1]! + Number(a[i - 1] !== b[j - 1]),
        ),
      );
    row = next;
  }
  return row[b.length]!;
}
const text = (record: CaptionRecord) =>
  record.cues.map((cue) => cue.text).join(" ");
export function eligibleAutomaticCaptionRecovery(
  record: CaptionRecord,
  source: CaptionSource,
) {
  captionRecoveryEvidence(record, source);
  const approved = source.transcript,
    raw = text(record);
  const expected = captionEquivalence(approved),
    recognized = captionEquivalence(raw);
  return (
    expected.tokens.length >= 5 &&
    expected.tokens.length <= 400 &&
    recognized.tokens.length <= 400 &&
    isDeepStrictEqual(expected.protectedValues, recognized.protectedValues) &&
    isDeepStrictEqual(negations(approved), negations(raw)) &&
    tokenDistance(expected.tokens, recognized.tokens) <=
      Math.min(6, Math.floor(expected.tokens.length * 0.2))
  );
}
export function reviewAutomaticCaptionRecovery(
  input: MeasuredCaptionInput,
  candidate: CaptionRecord,
  authoredReview: boolean,
) {
  if (
    input.recovery ||
    !eligibleAutomaticCaptionRecovery(input.record, input.source)
  )
    return undefined;
  const second = validateCaptionRecord(candidate, input.source);
  captionRecoveryEvidence(second, input.source);
  if (
    second.provider === input.record.provider ||
    !isDeepStrictEqual(tokens(text(second)), tokens(input.source.transcript)) ||
    !isDeepStrictEqual(
      negations(text(second)),
      negations(input.source.transcript),
    )
  )
    return undefined;
  const result = reviewMeasuredCaption(
    { ...input, record: second },
    authoredReview,
  );
  return result.status === "ready" ? result : undefined;
}
