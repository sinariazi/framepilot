import { describe, expect, it } from "vitest";
import {
  boundedInt,
  retryDelayMs,
  validateClaim,
  leaseFor,
  type QueueJob,
} from "./queue.ts";
describe("queue contracts", () => {
  it("defaults to a 30 second lease", () =>
    expect(
      validateClaim({ workerId: "worker-1", kinds: ["render"] }).leaseMs,
    ).toBe(30000));
  it("rejects empty, duplicate and unsupported kinds", () => {
    expect(() => validateClaim({ workerId: "worker", kinds: [] })).toThrow();
    expect(() =>
      validateClaim({ workerId: "worker", kinds: ["render", "render"] }),
    ).toThrow();
    expect(() =>
      validateClaim({ workerId: "../worker", kinds: ["render"] }),
    ).toThrow();
  });
  it("bounds lease duration and progress", () => {
    for (const value of [0, 999, 300001, NaN, 1.5])
      expect(() =>
        validateClaim({
          workerId: "worker",
          kinds: ["render"],
          leaseMs: value,
        }),
      ).toThrow();
    expect(() => boundedInt(100, 0, 99, "progress")).toThrow();
  });
  it("provides bounded exponential retry delays", () => {
    expect([1, 2, 3, 4, 5].map(retryDelayMs)).toEqual([
      1000, 2000, 4000, 8000, 16000,
    ]);
    expect(() => retryDelayMs(0)).toThrow();
  });
  it("rejects missing or inactive leases", () => {
    expect(() => leaseFor({ status: "queued" } as QueueJob)).toThrow();
    expect(
      leaseFor({
        id: "job",
        status: "running",
        leaseToken: "token",
      } as QueueJob),
    ).toEqual({ id: "job", token: "token" });
  });
});
