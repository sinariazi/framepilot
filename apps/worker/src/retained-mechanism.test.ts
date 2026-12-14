import { describe, it, expect } from "vitest";
import {
  CreativeBriefSchema,
  cacheExampleNarration,
  CacheWorkedExampleSchema,
  APPROVED_LOCAL_MODEL,
} from "@framepilot/schemas";
import { retainedPacingRejectedScript } from "./retained-mechanism.ts";
const brief = CreativeBriefSchema.parse({
  schemaVersion: 1,
  topic: "Cache-aside repeated reads",
  audience: "Adults",
  tone: "educational",
  language: "en",
  targetDurationSec: 30,
  format: { width: 1920, height: 1080, fps: 30 },
  themeId: "midnight",
  visualSources: ["technical-artwork"],
});
function fixture() {
  const example = CacheWorkedExampleSchema.parse({
    version: 1,
    title: "Cache-aside",
    recordLabel: "profile",
    serviceRole: "Profile Service",
    request: "A user requests a profile.",
    lookupMiss: "The system reports a cache miss.",
    databaseResult: "The database returns the requested record.",
    fill: "The service stores it in the cache.",
    response: "The client receives the response.",
    repeatRequest: "A later request for the profile arrives.",
    hitResponse:
      "A cache hit returns the record without another database read.",
  });
  const { version, ...fields } = example;
  void version;
  const ordinary = {
    schemaVersion: 1,
    title: "Cache-aside",
    language: "en",
    segments: [
      {
        id: "intro",
        heading: "Intro",
        narration:
          "A database handles repeated requests for records from the service. "
            .repeat(5)
            .trim(),
      },
      {
        id: "end",
        heading: "End",
        narration:
          "The service manages consistency and freshness as the underlying data changes.",
      },
    ],
  };
  const evidence = {
    model: APPROVED_LOCAL_MODEL,
    validation: { passed: true },
    value: {
      ...ordinary,
      cacheExample: {
        ...fields,
        sceneId: "example",
        heading: "Example",
        position: 1,
      },
    },
  };
  const script = {
    ...ordinary,
    segments: [
      ordinary.segments[0]!,
      {
        id: "example",
        heading: "Example",
        narration: cacheExampleNarration(example),
        cacheExample: example,
      },
      ordinary.segments[1]!,
    ],
  };
  const words = script.segments.reduce(
    (sum, segment) =>
      sum +
      Array.from(
        new Intl.Segmenter("en", { granularity: "word" }).segment(
          segment.narration,
        ),
      ).filter((part) => part.isWordLike).length,
    0,
  );
  const modelResult = { model: APPROVED_LOCAL_MODEL, data: script };
  const outcome = {
    passed: false,
    phase: "script",
    detail:
      "script: Automatic narration budget not satisfied. Narration contains " +
      words +
      " words.",
    inferenceRequests: 1,
    speechRequests: 0,
    whisperRequests: 0,
    directorRequests: 0,
  };
  return { evidence, modelResult, outcome, script };
}
describe("isolated pacing-rejected example review", () => {
  it("preserves exact domain-validated model prose without accepting the full script", () => {
    const { evidence, modelResult, outcome, script } = fixture();
    const result = retainedPacingRejectedScript(
      evidence,
      modelResult,
      outcome,
      brief,
    );
    expect(result.script).toEqual(script);
    expect(result.words).toBeGreaterThan(result.upper);
  });
  it("rejects altered model result or failed domain validation", () => {
    const { evidence, modelResult, outcome } = fixture();
    expect(() =>
      retainedPacingRejectedScript(
        { ...evidence, validation: { passed: false } },
        modelResult,
        outcome,
        brief,
      ),
    ).toThrow();
    modelResult.data.segments[0]!.narration = "Altered.";
    expect(() =>
      retainedPacingRejectedScript(evidence, modelResult, outcome, brief),
    ).toThrow(/differ/);
  });
  it("rejects unrelated failures or mismatched pacing evidence", () => {
    const { evidence, modelResult, outcome } = fixture();
    expect(() =>
      retainedPacingRejectedScript(
        evidence,
        modelResult,
        { ...outcome, detail: "Unrelated failure" },
        brief,
      ),
    ).toThrow();
    expect(() =>
      retainedPacingRejectedScript(
        evidence,
        modelResult,
        {
          ...outcome,
          detail:
            "script: Automatic narration budget not satisfied. Narration contains 1 words.",
        },
        brief,
      ),
    ).toThrow(/word count/);
  });
});
