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
// Admission is bounded by the primary transcript, but acceptance below
// independently requires the complete script and the original semantic guards.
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
      Math.min(24, Math.floor(expected.tokens.length * 0.2))
  );
}
// A fresh recording is never accepted from a single recognizer or from
// timestamps borrowed from the original recording.
export function reviewFreshCaptionRecovery(
  original: MeasuredCaptionInput,
  fresh: MeasuredCaptionInput,
  independent: CaptionRecord,
  authoredReview: boolean,
) {
  if (
    original.recovery ||
    fresh.recovery ||
    fresh.scene.id !== original.scene.id ||
    fresh.source.sceneId !== original.source.sceneId ||
    fresh.source.transcript !== original.source.transcript ||
    fresh.source.narrationHash !== original.source.narrationHash ||
    fresh.source.language !== original.source.language ||
    fresh.source.asset.id === original.source.asset.id ||
    fresh.source.asset.sha256 === original.source.asset.sha256 ||
    fresh.source.asset.provenance.provider !==
      original.source.asset.provenance.provider ||
    fresh.record.provider !== original.record.provider ||
    independent.provider === fresh.record.provider
  )
    return undefined;
  for (const record of [fresh.record, independent]) {
    if (!exactRecognition(record, fresh.source)) return undefined;
    if (
      reviewMeasuredCaption({ ...fresh, record }, authoredReview).status !==
      "ready"
    )
      return undefined;
  }
  const result = reviewMeasuredCaption(fresh, authoredReview);
  return result.status === "ready" ? result : undefined;
}

export function exactRecognition(record: CaptionRecord, source: CaptionSource) {
  captionRecoveryEvidence(record, source);
  return (
    isDeepStrictEqual(tokens(text(record)), tokens(source.transcript)) &&
    isDeepStrictEqual(
      captionEquivalence(text(record)).protectedValues,
      captionEquivalence(source.transcript).protectedValues,
    ) &&
    isDeepStrictEqual(negations(text(record)), negations(source.transcript))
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
      captionEquivalence(text(second)).protectedValues,
      captionEquivalence(input.source.transcript).protectedValues,
    ) ||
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
