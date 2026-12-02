export type EditorialFinding = {
  code:
    | "compound-mismatch"
    | "compound-consistent"
    | "compound-unsupported"
    | "numerical-review";
  message: string;
};

// Recognize one explicit hypothetical example, not arbitrary financial prose.
// Require the whole scene, stated assumptions, matching units and claimed
// precision. Do not guess missing values, durations or compounding intervals.
const compoundExample =
  /^an initial deposit of (\d{1,9}(?:\.\d{1,2})?) (euros|dollars|monetary units) grows to (\d{1,12}\.\d{2}) \2 after ([1-9]\d?) years? at (\d{1,3}(?:\.\d{1,2})?)% annual compound interest, with no further deposits, withdrawals, fees or taxes\.?$/i;

function hundredths(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function formatHundredths(value: bigint) {
  return (
    (value / 100n).toString() + "." + (value % 100n).toString().padStart(2, "0")
  );
}

const numberHint =
  /\d|[%€$£]|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|percent|percentage)\b/i;

export function reviewNarration(narration: string): EditorialFinding[] {
  const text = narration.trim().replace(/\s+/g, " ");
  const match = compoundExample.exec(text);
  if (match) {
    const [, principal, units, claimed, years, rate] = match;
    const initial = hundredths(principal!);
    const rateBasisPoints = hundredths(rate!);
    const periods = Number(years);
    if (initial > 0n && rateBasisPoints <= 10000n && periods <= 50) {
      // A rate of 10.00% is 1000 basis points. Calculate exactly as a
      // rational number and round once, half up, to the nearest hundredth.
      const numerator = initial * (10000n + rateBasisPoints) ** BigInt(periods);
      const denominator = 10000n ** BigInt(periods);
      const expected = (numerator * 2n + denominator) / (denominator * 2n);
      const calculated =
        formatHundredths(expected) + " " + units!.toLowerCase();
      if (expected !== hundredths(claimed!))
        return [
          {
            code: "compound-mismatch",
            message:
              "Possible arithmetic inconsistency: annual compounding under the stated assumptions gives " +
              calculated +
              ", not " +
              claimed +
              " " +
              units!.toLowerCase() +
              ". Recalculate and review narration and visuals before publication.",
          },
        ];
      return [
        {
          code: "compound-consistent",
          message:
            "The supported compound-interest calculation gives " +
            calculated +
            " under the stated assumptions. This arithmetic check does not verify the assumptions, real returns, or any other claim.",
        },
      ];
    }
  }
  if (
    /\bcompound(?:ed|ing)?\b/i.test(text) &&
    /\b(?:interest|rate|returns?)\b/i.test(text)
  )
    return [
      {
        code: "compound-unsupported",
        message:
          "Compound-interest claim requires independent calculation. This wording or its inputs are outside the supported arithmetic check.",
      },
    ];
  if (numberHint.test(text))
    return [
      {
        code: "numerical-review",
        message:
          "Possible numerical claim: independently check figures, units, assumptions, sources and context. This hint does not establish accuracy.",
      },
    ];
  return [];
}

export function reviewNarrationReplacement(
  original: string,
  proposed: string,
): EditorialFinding[] {
  // Review both versions independently. A preserved number or claim is not
  // evidence that it is correct; equivalence is not inferred.
  return [
    ...reviewNarration(original).map((finding) => ({
      ...finding,
      message: "Original: " + finding.message,
    })),
    ...reviewNarration(proposed).map((finding) => ({
      ...finding,
      message: "Proposed: " + finding.message,
    })),
  ];
}
