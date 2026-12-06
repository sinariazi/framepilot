import { describe, expect, it } from "vitest";
import {
  DOCUMENTARY_REWRITE_VERSION,
  documentaryRewriteAnchorIssues,
  validDocumentaryRewrite,
} from "./narration-correction.ts";

describe("documentary correction lexical invariants", () => {
  it.each([
    [
      "A rate of 2.5% may apply.",
      "A rate of 25% may apply.",
      ["numerical-expressions"],
    ],
    ["The charge is €100.", "The charge is $100.", ["numerical-expressions"]],
    [
      "The range is -5 to 10.",
      "The range is 5 to 10.",
      ["numerical-expressions"],
    ],
    [
      "It moves from 200 to 404.",
      "It moves from 404 to 200.",
      ["numerical-expressions"],
    ],
    ["It can fail.", "It fails.", ["qualifiers"]],
    [
      "It doesn't guarantee delivery.",
      "It guarantees delivery.",
      ["qualifiers"],
    ],
    [
      "It takes at least two seconds.",
      "It takes at most two seconds.",
      ["qualifiers"],
    ],
    [
      "It may take 3 days.",
      "It always takes 4 days.",
      ["numerical-expressions", "qualifiers"],
    ],
    [
      "A server responds.",
      "A server responds in 2 seconds.",
      ["numerical-expressions", "qualifiers"],
    ],
    [
      "It sometimes repeats.",
      "It sometimes repeats, sometimes.",
      ["qualifiers"],
    ],
    ["A server returns 200.", "A server returns 200 twice.", ["qualifiers"]],
  ] as const)(
    "checks ordered anchor occurrences (%#)",
    (original, proposed, issues) => {
      expect(documentaryRewriteAnchorIssues(original, proposed)).toEqual(
        issues,
      );
    },
  );

  it("permits surrounding wording changes and normalized case/spacing", () => {
    const original =
      "A client may send a request costing € 2.50 and it doesn't guarantee success.";
    const revised =
      "A client MAY send a €2.50 request; it doesn’t guarantee success.";
    expect(
      validDocumentaryRewrite(original, revised, DOCUMENTARY_REWRITE_VERSION),
    ).toBe(true);
    expect(
      validDocumentaryRewrite(original, revised, "narration-rewrite-1.2.0"),
    ).toBe(false);
  });

  it("rejects forged publication metadata even if the policy marker matches", () => {
    expect(
      validDocumentaryRewrite(
        "The rate is 5%.",
        "The rate is 50%.",
        DOCUMENTARY_REWRITE_VERSION,
      ),
    ).toBe(false);
  });

  it("does not claim semantic equivalence from unchanged markers", () => {
    // Identical lexical anchors can still conceal a factual reversal.
    expect(
      documentaryRewriteAnchorIssues(
        "The client sends a request.",
        "The server sends a request.",
      ),
    ).toEqual([]);
  });
});
