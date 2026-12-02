import { describe, expect, it } from "vitest";
import {
  reviewNarration,
  reviewNarrationReplacement,
} from "./editorial-review";

function example(
  principal = "1000",
  claimed = "1500.00",
  years = "5",
  rate = "10",
) {
  return `An initial deposit of ${principal} euros grows to ${claimed} euros after ${years} years at ${rate}% annual compound interest, with no further deposits, withdrawals, fees or taxes.`;
}

describe("bounded editorial review", () => {
  it("detects the synthetic simple-interest amount presented as compound interest", () => {
    expect(reviewNarration(example())).toMatchObject([
      {
        code: "compound-mismatch",
        message: expect.stringContaining("1610.51 euros"),
      },
    ]);
  });
  it("recognizes correct arithmetic without certifying claims", () => {
    expect(reviewNarration(example("1000", "1610.51"))).toMatchObject([
      {
        code: "compound-consistent",
        message: expect.stringContaining("does not verify"),
      },
    ]);
  });
  it("calculates the benchmark's numeric example in the supported grammar", () => {
    expect(reviewNarration(example("100", "121.00", "2"))[0]?.code).toBe(
      "compound-consistent",
    );
  });
  it("rounds once to the nearest hundredth using exact arithmetic", () => {
    expect(reviewNarration(example("1", "1.01", "1", "0.5"))[0]?.code).toBe(
      "compound-consistent",
    );
    expect(reviewNarration(example("1", "1.00", "1", "0.5"))[0]?.code).toBe(
      "compound-mismatch",
    );
  });
  it("does not infer fees, taxes or deposits from incomplete wording", () => {
    const text = example().replace(
      ", with no further deposits, withdrawals, fees or taxes",
      "",
    );
    expect(reviewNarration(text)[0]?.code).toBe("compound-unsupported");
  });
  it("does not treat quoted, negated or mixed prose as an asserted calculation", () => {
    for (const text of [
      "It is false that " + example(),
      'A misleading example says "' + example() + '"',
      example() + " This example is incorrect.",
      example().replace("1500.00 euros", "1500.00 dollars"),
    ])
      expect(reviewNarration(text)[0]?.code).toBe("compound-unsupported");
  });
  it("does not evaluate unsupported compounding assumptions and out-of-range values", () => {
    for (const text of [
      example("0"),
      example("1000", "1500.00", "51"),
      example("1000", "1500.00", "5", "101"),
      example().replace("annual compound", "monthly compound"),
      example().replace("1500.00", "1500"),
      "One hundred euros at ten percent annual compound interest becomes one hundred twenty one euros.",
    ])
      expect(reviewNarration(text)[0]?.code).toBe("compound-unsupported");
  });
  it("flags unsupported numerical wording without fabricating a verification", () => {
    expect(reviewNarration("Sales increased by 15%.")[0]?.code).toBe(
      "numerical-review",
    );
    expect(reviewNarration("Three people responded.")[0]?.code).toBe(
      "numerical-review",
    );
    expect(reviewNarration("Practice regularly.")).toEqual([]);
  });
  it("shows original and proposed inconsistencies even when the claim is unchanged", () => {
    const text = example();
    const result = reviewNarrationReplacement(text, text);
    expect(result).toHaveLength(2);
    expect(result.map((finding) => finding.code)).toEqual([
      "compound-mismatch",
      "compound-mismatch",
    ]);
    expect(result[0]?.message).toMatch(/^Original:/);
    expect(result[1]?.message).toMatch(/^Proposed:/);
    expect(text).toBe(example());
  });
});
