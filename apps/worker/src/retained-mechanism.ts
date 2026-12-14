import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import {
  APPROVED_LOCAL_MODEL,
  ScriptSchema,
  ScriptWireSchema,
  CacheWorkedExampleSchema,
  cacheExampleNarration,
  type CreativeBrief,
} from "@framepilot/schemas";
import { automaticShortNarrationBudget } from "@framepilot/ai";

// Isolated engineering review only. A domain-valid model response rejected
// on full-script pacing is NOT an accepted production script.
export function retainedPacingRejectedScript(
  evidence: unknown,
  modelResult: unknown,
  outcome: unknown,
  brief: CreativeBrief,
) {
  assert.ok(
    evidence &&
      typeof evidence === "object" &&
      "model" in evidence &&
      "value" in evidence &&
      "validation" in evidence,
  );
  assert.equal(evidence.model, APPROVED_LOCAL_MODEL);
  assert.deepEqual(evidence.validation, { passed: true });
  assert.ok(
    modelResult &&
      typeof modelResult === "object" &&
      "model" in modelResult &&
      "data" in modelResult,
  );
  assert.equal(modelResult.model, APPROVED_LOCAL_MODEL);
  assert.ok(
    outcome &&
      typeof outcome === "object" &&
      "passed" in outcome &&
      "phase" in outcome &&
      "detail" in outcome &&
      "inferenceRequests" in outcome &&
      "speechRequests" in outcome &&
      "whisperRequests" in outcome &&
      "directorRequests" in outcome,
  );
  assert.equal(outcome.passed, false);
  assert.equal(outcome.phase, "script");
  assert.equal(outcome.inferenceRequests, 1);
  assert.equal(outcome.speechRequests, 0);
  assert.equal(outcome.whisperRequests, 0);
  assert.equal(outcome.directorRequests, 0);
  assert.ok(
    typeof outcome.detail === "string" &&
      outcome.detail.startsWith(
        "script: Automatic narration budget not satisfied.",
      ),
  );
  const script = ScriptSchema.parse(modelResult.data);
  const wire = evidence.value;
  assert.ok(wire && typeof wire === "object" && "cacheExample" in wire);
  const { cacheExample: raw, ...ordinary } = wire;
  const base = ScriptWireSchema.parse(ordinary);
  assert.ok(
    raw &&
      typeof raw === "object" &&
      "sceneId" in raw &&
      "heading" in raw &&
      "position" in raw,
  );
  const { sceneId, heading, position, ...fields } = raw;
  const example = CacheWorkedExampleSchema.parse({ version: 1, ...fields });
  assert.ok(
    typeof position === "number" &&
      Number.isInteger(position) &&
      position >= 1 &&
      position < base.segments.length,
  );
  const reconstructed = ScriptSchema.parse({
    ...base,
    segments: [
      ...base.segments.slice(0, position),
      {
        id: sceneId,
        heading,
        narration: cacheExampleNarration(example),
        cacheExample: example,
      },
      ...base.segments.slice(position),
    ],
  });
  assert.ok(
    isDeepStrictEqual(reconstructed, script),
    "Raw and validated authoring differ.",
  );
  assert.equal(script.language.toLowerCase(), brief.language.toLowerCase());
  assert.equal(
    script.segments.filter((segment) => segment.cacheExample).length,
    1,
  );
  const segmenter = new Intl.Segmenter(brief.language, { granularity: "word" });
  const words = script.segments.reduce(
    (sum, segment) =>
      sum +
      Array.from(segmenter.segment(segment.narration)).filter(
        (part) => part.isWordLike,
      ).length,
    0,
  );
  const budget = automaticShortNarrationBudget(
    brief.targetDurationSec,
    script.segments.length,
  );
  const lower = Math.max(1, Math.ceil(budget.targetWords * 0.85));
  const upper = Math.max(
    budget.targetWords,
    Math.floor(budget.targetWords * 1.15),
  );
  assert.ok(
    words < lower || words > upper,
    "Retained pacing rejection no longer matches the gate.",
  );
  assert.ok(
    outcome.detail.includes("Narration contains " + words + " words."),
    "Retained word count differs.",
  );
  return { script, words, targetWords: budget.targetWords, lower, upper };
}
