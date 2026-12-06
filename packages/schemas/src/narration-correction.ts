// Shared planner and proposal bounds. These are editorial limits, not measured
// guarantees about speech timing. Never remove all words from a scene.
export function narrationCorrectionBounds(currentWords: number) {
  return {
    minWords: Math.max(1, currentWords - Math.floor(currentWords * 0.4)),
    maxWords: currentWords + Math.floor(currentWords * 0.5),
  };
}

// The documentary-specific policy is deliberately conservative. These are
// lexical invariants, not a proof of factual or semantic equivalence.
export const DOCUMENTARY_REWRITE_VERSION =
  "narration-rewrite-1.2.0/fp059-anchors-v1";

function anchors(text: string) {
  const normalized = text.normalize("NFC").toLowerCase().replaceAll("’", "'");
  const numbers = Array.from(
    normalized.matchAll(
      /(?:[$€£¥]\s*)?[+\-−]?\d+(?:[.,:/]\d+)*(?:\s*[%‰])?|[$€£¥%‰]/gu,
    ),
    (match) => match[0].replace(/\s+/g, ""),
  );
  // Exact ordered occurrences. A model must not introduce, drop or reorder
  // these explicit markers to meet a word target. Safe paraphrases can fail.
  const qualifiers = Array.from(
    normalized.matchAll(
      /\b(?:at least|at most|up to|no more than|no less than|more than|less than|fewer than|only if|even if|as long as|rather than|not|never|no|none|cannot|without|unless|except|only|always|usually|sometimes|often|rarely|may|might|could|can|must|should|would|approximately|about|roughly|exactly|all|some|every|any|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|trillion|half|quarter|once|twice|thrice|percent|percentage|dollars?|euros?|seconds?|minutes?|hours?|days?|years?|[a-z]+n't)\b/gu,
    ),
    (match) => match[0],
  );
  return { numbers, qualifiers };
}

export function documentaryRewriteAnchorIssues(
  original: string,
  proposed: string,
): ("numerical-expressions" | "qualifiers")[] {
  const before = anchors(original);
  const after = anchors(proposed);
  const issues: ("numerical-expressions" | "qualifiers")[] = [];
  if (JSON.stringify(before.numbers) !== JSON.stringify(after.numbers))
    issues.push("numerical-expressions");
  if (JSON.stringify(before.qualifiers) !== JSON.stringify(after.qualifiers))
    issues.push("qualifiers");
  return issues;
}

// Enforce at both durable publication and acceptance, not only in the model
// adapter. Legacy short-form correction policy remains unchanged.
export function validDocumentaryRewrite(
  original: string,
  proposed: string,
  promptVersion: string,
): boolean {
  return (
    promptVersion === DOCUMENTARY_REWRITE_VERSION &&
    documentaryRewriteAnchorIssues(original, proposed).length === 0
  );
}
