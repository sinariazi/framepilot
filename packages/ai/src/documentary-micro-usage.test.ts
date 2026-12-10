import { describe, expect, it } from "vitest";
import {
  reconcileMicroUsage,
  reconcileTimeoutUsage,
} from "./documentary-micro-usage.ts";

const rates = {
  inputNanoUsd: 60,
  outputNanoUsd: 480,
  verifiedDate: "2026-12-07",
};
const budget = 120_000_000;
const reservation = {
  event: "reserved",
  request: 1,
  inputTokenAllowance: 32768,
  outputTokenAllowance: 512,
  reservedNanoUsd: 2_211_840,
};
const settlement = {
  event: "settled",
  request: 1,
  promptTokens: 100,
  outputTokens: 20,
  estimatedNanoUsd: 15_600,
};
const journal = (...events: unknown[]) =>
  events.map((event) => JSON.stringify(event)).join("\n") + "\n";

describe("hosted micro continuation accounting", () => {
  it("charges every original reservation against the remaining budget", () => {
    const usage = reconcileMicroUsage(
      journal(
        reservation,
        settlement,
        { ...reservation, request: 2 },
        { ...settlement, request: 2 },
      ),
      rates,
      budget,
    );
    expect(usage).toEqual({
      requests: 2,
      reservedNanoUsd: 4_423_680,
      estimatedNanoUsd: 31_200,
    });
    expect(budget - usage.reservedNanoUsd).toBe(115_576_320);
  });

  it.each([
    journal(reservation),
    journal(reservation, { event: "unknown", request: 1, code: "TIMEOUT" }),
    journal(reservation, { ...settlement, request: 2 }),
    journal({ ...reservation, reservedNanoUsd: 1 }, settlement),
    journal(reservation, { ...settlement, estimatedNanoUsd: 1 }),
    journal(reservation, settlement, reservation, settlement),
    journal(reservation, { ...settlement, outputTokens: 513 }),
    journal(reservation, settlement).trimEnd(),
  ])("rejects incomplete or inconsistent usage records", (value) => {
    expect(() => reconcileMicroUsage(value, rates, budget)).toThrow();
  });

  it("rejects reservations exceeding the original budget", () => {
    expect(() =>
      reconcileMicroUsage(journal(reservation, settlement), rates, 2_000_000),
    ).toThrow();
  });

  it("reconciles an explicit larger documentary cap without refunding original reservations", () => {
    const requests = 30;
    const modelRates = { ...rates, inputNanoUsd: 1750, outputNanoUsd: 14000 };
    const cost =
      32768 * modelRates.inputNanoUsd + 512 * modelRates.outputNanoUsd;
    const entries = Array.from({ length: requests }, (_, i) => [
      { ...reservation, request: i + 1, reservedNanoUsd: cost },
      { ...settlement, request: i + 1, estimatedNanoUsd: 455_000 },
    ]).flat();
    const cap = requests * cost;
    expect(cap).toBeGreaterThan(1_000_000_000);
    expect(reconcileMicroUsage(journal(...entries), modelRates, cap)).toEqual({
      requests,
      reservedNanoUsd: cap,
      estimatedNanoUsd: requests * 455_000,
    });
    expect(() =>
      reconcileMicroUsage(journal(...entries), modelRates, cap - 1),
    ).toThrow();
  });
});

describe("explicit timeout-reservation accounting", () => {
  const timeout = { event: "unknown", request: 1, code: "TIMEOUT" };
  const raw = journal(
    reservation,
    timeout,
    { ...reservation, request: 2 },
    { ...settlement, request: 2 },
  );
  it("holds the entire unknown reservation and reports only known usage", () => {
    expect(reconcileTimeoutUsage(raw, rates, budget)).toEqual({
      requests: 2,
      reservedNanoUsd: 4_423_680,
      estimatedNanoUsd: 15_600,
      unknownRequests: 1,
      unknownReservedNanoUsd: 2_211_840,
    });
    expect(() => reconcileMicroUsage(raw, rates, budget)).toThrow();
    expect(() => reconcileTimeoutUsage(raw, rates, 4_423_679)).toThrow();
  });
  it.each([
    journal(reservation),
    journal(reservation, { ...timeout, code: "UNAVAILABLE" }),
    journal(reservation, { ...timeout, request: 2 }),
    journal(reservation, { ...timeout, estimatedNanoUsd: 0 }),
    journal({ ...reservation, reservedNanoUsd: 1 }, timeout),
    journal(reservation, timeout, reservation, timeout),
  ])("rejects ambiguous or forged reservation history", (value) => {
    expect(() => reconcileTimeoutUsage(value, rates, budget)).toThrow();
  });
});
