import { isDeepStrictEqual } from "node:util";
import { QWEN_ID } from "./qwen.ts";
import { captionRecoveryEvidence } from "./caption-recovery.ts";
import {
  captionEquivalence,
  captionNegations,
  type CaptionNumberPolicy,
} from "./caption-equivalence.ts";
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
const equivalent = (text: string) =>
  captionEquivalence(text, "integer-scale-v1");
function tokens(text: string) {
  return equivalent(text).tokens;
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
  const expected = equivalent(approved),
    recognized = equivalent(raw);
  return (
    expected.tokens.length >= 5 &&
    expected.tokens.length <= 400 &&
    recognized.tokens.length <= 400 &&
    isDeepStrictEqual(expected.protectedValues, recognized.protectedValues) &&
    isDeepStrictEqual(captionNegations(approved), captionNegations(raw)) &&
    tokenDistance(expected.tokens, recognized.tokens) <=
      Math.min(24, Math.floor(expected.tokens.length * 0.2))
  );
}
// A fresh recording is never accepted from a single recognizer or from
// timestamps borrowed from the original recording.
function sameFreshIdentity(
  original: MeasuredCaptionInput,
  fresh: MeasuredCaptionInput,
  independent: CaptionRecord,
) {
  return !(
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
  );
}

export function reviewFreshCaptionRecovery(
  original: MeasuredCaptionInput,
  fresh: MeasuredCaptionInput,
  independent: CaptionRecord,
  authoredReview: boolean,
) {
  if (!sameFreshIdentity(original, fresh, independent)) return undefined;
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

function exactRecognitionWithPolicy(
  record: CaptionRecord,
  source: CaptionSource,
  policy: CaptionNumberPolicy,
) {
  captionRecoveryEvidence(record, source);
  const recognized = captionEquivalence(text(record), policy);
  const expected = captionEquivalence(source.transcript, policy);
  return (
    isDeepStrictEqual(recognized.tokens, expected.tokens) &&
    isDeepStrictEqual(recognized.protectedValues, expected.protectedValues) &&
    isDeepStrictEqual(
      captionNegations(text(record)),
      captionNegations(source.transcript),
    )
  );
}

// The historical `accepted` field always means the original dual-exact
// decision, even when a later policy re-evaluates the retained raw evidence.
export function legacyExactRecognition(
  record: CaptionRecord,
  source: CaptionSource,
) {
  return exactRecognitionWithPolicy(record, source, "legacy");
}

export function exactRecognition(record: CaptionRecord, source: CaptionSource) {
  return exactRecognitionWithPolicy(record, source, "integer-scale-v1");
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
      equivalent(text(second)).protectedValues,
      equivalent(input.source.transcript).protectedValues,
    ) ||
    !isDeepStrictEqual(
      captionNegations(text(second)),
      captionNegations(input.source.transcript),
    )
  )
    return undefined;
  const result = reviewMeasuredCaption(
    { ...input, record: second },
    authoredReview,
  );
  return result.status === "ready" ? result : undefined;
}

// A separately versioned decision over *unchanged* v1 dual-exact receipts.
// The exact recognizer is mandatory. The other may differ only by a small
// number of positional English inflections or attested contextual homophones.
// Neither missing/inserted words nor protected values/negation are relaxed.
export const SEGMENT_RECOGNITION_POLICY = "segment-corroboration-v3";
export function corroboratedSegmentRecognition(
  primary: CaptionRecord,
  alternate: CaptionRecord,
  source: CaptionSource,
) {
  const first = exactRecognition(primary, source);
  const second = exactRecognition(alternate, source);
  if (primary.provider === alternate.provider) return undefined;
  if (first && second) return "dual-exact" as const;
  if (!first && !second) return undefined;
  const expected = equivalent(source.transcript);
  const otherText = text(first ? alternate : primary);
  const other = equivalent(otherText);
  if (
    expected.tokens.length < 4 ||
    expected.tokens.length > 40 ||
    expected.tokens.length !== other.tokens.length ||
    !isDeepStrictEqual(expected.protectedValues, other.protectedValues) ||
    !isDeepStrictEqual(
      captionNegations(source.transcript),
      captionNegations(otherText),
    )
  )
    return undefined;

  function sameInflection(a: string, b: string) {
    // At least four common letters and only a regular inflection ending.
    // The independently exact recognition disambiguates tense/number.
    if (!/^[a-z]+$/.test(a) || !/^[a-z]+$/.test(b)) return false;
    const forms = (word: string) =>
      [
        word,
        ...["s", "es", "ed", "d"]
          .filter((suffix) => word.endsWith(suffix))
          .map((suffix) => word.slice(0, -suffix.length)),
      ].filter((stem) => stem.length >= 4);
    return forms(a).some((stem) => forms(b).includes(stem));
  }
  let differences = 0;
  for (const [i, approved] of expected.tokens.entries()) {
    const raw = other.tokens[i]!;
    if (approved === raw) continue;
    if (++differences > Math.min(2, Math.floor(expected.tokens.length / 4)))
      return undefined;
    const next = expected.tokens[i + 1];
    const nextRaw = other.tokens[i + 1];
    const homophone =
      (approved === "queue" &&
        ["q", "cue"].includes(raw) &&
        next === "age" &&
        nextRaw === "age") ||
      (approved === "cache" &&
        raw === "cash" &&
        next === "hit" &&
        nextRaw === "hit" &&
        expected.tokens[i + 2] === "rates" &&
        other.tokens[i + 2] === "rates");
    if (!homophone && !sameInflection(approved, raw)) return undefined;
  }
  return first
    ? ("primary-exact-corroborated" as const)
    : ("alternate-exact-corroborated" as const);
}

export type SegmentRecognitionEvidence = {
  source: CaptionSource;
  primary: CaptionRecord;
  alternate: CaptionRecord;
  offsetMs: number;
};

export function aggregateSegmentRecognition(
  segments: readonly SegmentRecognitionEvidence[],
  source: CaptionSource,
  field: "primary" | "alternate",
  provider: string,
) {
  return validateCaptionRecord(
    {
      schemaVersion: 1,
      sceneId: source.sceneId,
      narrationHash: source.narrationHash,
      language: source.language,
      audioAssetId: source.asset.id,
      audioSha256: source.asset.sha256,
      audioDurationMs: source.asset.durationMs,
      provider,
      cues: segments.flatMap((segment, i) =>
        segment[field].cues.map((cue, j) => ({
          ...cue,
          id: "seg-" + i + "-" + j,
          startMs: cue.startMs + segment.offsetMs,
          endMs: cue.endMs + segment.offsetMs,
        })),
      ),
    },
    source,
  );
}

// The persisted record is still the authentic primary aggregate. Require
// the ordinary authored review to succeed on that exact record, so a later
// retry can restore it unchanged without inventing a mixed provider.
export function reviewSegmentedCaptionRecovery(
  original: MeasuredCaptionInput,
  fresh: MeasuredCaptionInput,
  independent: CaptionRecord,
  segments: readonly SegmentRecognitionEvidence[],
  authoredReview: boolean,
) {
  if (
    !authoredReview ||
    fresh.source.asset.provenance.provider !== QWEN_ID ||
    !sameFreshIdentity(original, fresh, independent) ||
    fresh.source.transcript !== fresh.scene.narration ||
    !isDeepStrictEqual(fresh.scene, original.scene) ||
    !segments.length ||
    segments.length > 36 ||
    segments
      .map((segment) => segment.source.transcript)
      .join(" ")
      .trim()
      .replace(/\s+/gu, " ") !==
      fresh.source.transcript.trim().replace(/\s+/gu, " ")
  )
    return undefined;
  let end = 0;
  for (const [i, segment] of segments.entries()) {
    if (
      segment.source.sceneId !== fresh.source.sceneId ||
      segment.source.language !== fresh.source.language ||
      segment.source.asset.provenance.provider !==
        fresh.source.asset.provenance.provider ||
      segment.primary.provider !== fresh.record.provider ||
      segment.alternate.provider !== independent.provider ||
      segment.offsetMs !== (i === 0 ? 0 : end + 100) ||
      !corroboratedSegmentRecognition(
        segment.primary,
        segment.alternate,
        segment.source,
      )
    )
      return undefined;
    end = segment.offsetMs + segment.source.asset.durationMs;
  }
  if (
    end !== fresh.source.asset.durationMs ||
    !isDeepStrictEqual(
      aggregateSegmentRecognition(
        segments,
        fresh.source,
        "primary",
        fresh.record.provider,
      ),
      fresh.record,
    ) ||
    !isDeepStrictEqual(
      aggregateSegmentRecognition(
        segments,
        fresh.source,
        "alternate",
        independent.provider,
      ),
      independent,
    )
  )
    return undefined;
  const result = reviewMeasuredCaption(fresh, authoredReview);
  return result.status === "ready" ? result : undefined;
}
