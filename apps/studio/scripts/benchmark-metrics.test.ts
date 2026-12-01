import { describe, expect, it } from "vitest";
import {
  addSample,
  benchmarkPhase,
  completedJobTiming,
  emptyPeak,
  parseProcessTable,
  summarizeProcesses,
} from "./benchmark-metrics.ts";

const snapshot = [
  "  10  1  100  5.0 /usr/bin/node",
  "  11 10  200  15.0 /usr/bin/node",
  "  12 11  300  25.0 /path with spaces/chromium",
  "  20  1  400  30.0 /usr/local/bin/ollama",
  "  21 20  500  50.0 runner",
  "  30  1  999  99.0 unrelated",
].join("\n");

describe("acceptance benchmark metrics", () => {
  it("counts descendant RSS and separate recognized Ollama processes", () => {
    expect(summarizeProcesses(parseProcessTable(snapshot), 10)).toEqual({
      treeRssBytes: 600 * 1024,
      treeCpuPercent: 45,
      treeProcesses: 3,
      ollamaRssBytes: 900 * 1024,
      ollamaCpuPercent: 80,
      ollamaProcesses: 2,
    });
  });
  it("does not double count Ollama inside the acceptance tree", () => {
    const rows = parseProcessTable(snapshot.replace("20  1", "20 10"));
    const usage = summarizeProcesses(rows, 10);
    expect(usage.treeRssBytes).toBe(1500 * 1024);
    expect(usage.ollamaRssBytes).toBe(0);
  });
  it("rejects malformed, duplicate or missing process samples", () => {
    expect(() => parseProcessTable("invalid")).toThrow();
    expect(() => parseProcessTable(snapshot + "\n10 1 5 0 node")).toThrow();
    expect(() => summarizeProcesses(parseProcessTable(snapshot), 99)).toThrow();
  });
  it("computes simultaneous combined peaks rather than adding separate peaks", () => {
    const usage = summarizeProcesses(parseProcessTable(snapshot), 10);
    const peak = addSample(
      addSample(emptyPeak(), usage, 1000),
      { ...usage, treeRssBytes: 800 * 1024, ollamaRssBytes: 0 },
      500,
    );
    expect(peak.samples).toBe(2);
    expect(peak.peakTreeRssBytes).toBe(800 * 1024);
    expect(peak.peakOllamaRssBytes).toBe(900 * 1024);
    expect(peak.peakCombinedRssBytes).toBe(1500 * 1024);
    expect(peak.minReportedFreeMemoryBytes).toBe(500);
  });
  it("keeps retry intervals in completed job timings", () => {
    const at = (event: string, seconds: number, attempt: number) => ({
      event,
      attempt,
      createdAt: new Date(seconds * 1000).toISOString(),
    });
    expect(
      completedJobTiming([
        at("queued", 0, 0),
        at("claimed", 2, 1),
        at("retry", 8, 1),
        at("claimed", 10, 2),
        at("completed", 17, 2),
      ]),
    ).toEqual({
      queueWaitMs: 2000,
      firstClaimToCompletionMs: 15000,
      submissionToCompletionMs: 17000,
      attempts: 2,
    });
  });
  it("does not invent timing for failed or invalid sequences", () => {
    expect(completedJobTiming([])).toBeNull();
    expect(
      completedJobTiming([
        { event: "queued", createdAt: "invalid", attempt: 0 },
        { event: "claimed", createdAt: "invalid", attempt: 1 },
        { event: "completed", createdAt: "invalid", attempt: 1 },
      ]),
    ).toBeNull();
    expect(
      completedJobTiming([
        { event: "queued", createdAt: new Date(0).toISOString(), attempt: 0 },
        {
          event: "failed",
          createdAt: new Date(1000).toISOString(),
          attempt: 1,
        },
      ]),
    ).toBeNull();
  });
  it("uses fixed phases instead of per-artifact identifiers", () => {
    expect(benchmarkPhase("real generation")).toBe("generation");
    expect(benchmarkPhase("restart worker and prepare real media")).toBe(
      "media",
    );
    expect(benchmarkPhase("real render")).toBe("render");
    expect(benchmarkPhase("asset HTTP bytes example")).toBe("other");
  });
});
