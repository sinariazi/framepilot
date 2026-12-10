import { describe, expect, it } from "vitest";
import {
  assertRejectedDiagnosticSelection,
  diagnosticAttempt,
} from "./channel-rejected-scene-diagnostic.ts";

// Synthetic shape checks only. The exact HMAC and retained file verification
// is performed by the owner-host path, not these fixtures.
const evidence = () => ({
  kind: "channel-semantic-run",
  candidateSha256s: [...diagnosticAttempt.candidates],
  result: {
    version: "channel-editorial-director-1.6.2",
    status: "blocked",
    selected: null,
    candidates: [
      {
        status: "rejected",
        model: "openai/gpt-5.2",
        reasons: [
          "CAUSAL_PROGRESSION",
          "COVERAGE:cue-2",
          "COVERAGE:cue-3",
          "COVERAGE:cue-4",
        ],
        plan: {},
        presentation: {},
      },
      {
        status: "rejected",
        model: "openai/gpt-5.2",
        reasons: [
          "CAUSAL_PROGRESSION",
          "COVERAGE:cue-5",
          "COVERAGE:cue-6",
          "COVERAGE:cue-7",
        ],
        plan: {},
        presentation: {},
      },
    ],
  },
});

describe("fixed rejected-scene diagnostic selection", () => {
  it("recognizes the exact blocked attempt shape without changing status", () => {
    const run = evidence();
    const before = structuredClone(run);
    expect(assertRejectedDiagnosticSelection(run, 1)).toEqual(before);
    expect(run).toEqual(before);
  });

  it("refuses accepted runs, changed receipts and unsupported candidate indices", () => {
    const valid = evidence();
    expect(() => assertRejectedDiagnosticSelection(valid, 2)).toThrow();
    for (const result of [
      { ...valid.result, status: "review-required" },
      { ...valid.result, selected: 1 },
      { ...valid.result, version: "channel-editorial-director-1.6.3" },
      {
        ...valid.result,
        candidates: [
          valid.result.candidates[0]!,
          { ...valid.result.candidates[1]!, status: "accepted" },
        ],
      },
    ])
      expect(() =>
        assertRejectedDiagnosticSelection({ ...valid, result }, 1),
      ).toThrow();
    expect(() =>
      assertRejectedDiagnosticSelection(
        {
          ...valid,
          candidateSha256s: ["a".repeat(64), "b".repeat(64)],
        },
        1,
      ),
    ).toThrow();
  });
});
