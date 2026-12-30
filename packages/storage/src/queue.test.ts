import { readFile } from "node:fs/promises";
import { QWEN_FAILURES, QWEN_DEFER_CODES } from "@framepilot/runtime";
import { JobStageSchema } from "@framepilot/schemas";
import { describe, expect, it } from "vitest";
import {
  boundedInt,
  retryDelayMs,
  validateClaim,
  leaseFor,
  type QueueJob,
} from "./queue.ts";
describe("queue contracts", () => {
  it("accepts every fixed Qwen diagnostic in API and both SQL constraints", async () => {
    const sql = await readFile(
      new URL("../migrations/029_qwen_job_diagnostics.sql", import.meta.url),
      "utf8",
    );
    for (const code of Object.keys(QWEN_FAILURES)) {
      expect(JobStageSchema.shape.errorCode.parse(code)).toBe(code);
      expect(sql.split("'" + code + "'")).toHaveLength(3);
    }
    expect(QWEN_DEFER_CODES).toEqual([
      "QWEN_SWAP",
      "QWEN_MEMORY",
      "QWEN_DISK",
      "QWEN_BUSY",
    ]);
    expect(() =>
      JobStageSchema.shape.errorCode.parse("arbitrary stderr"),
    ).toThrow();
  });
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
