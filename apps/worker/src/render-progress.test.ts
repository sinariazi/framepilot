import { describe, expect, it } from "vitest";
import { renderProgressReader } from "./render-progress.ts";

describe("measured renderer progress", () => {
  it("uses Remotion's plain non-TTY output and reserves final verification", () => {
    const read = renderProgressReader([1800]);
    expect(read("Bundling 100%")).toBeUndefined();
    expect(read("Rendered 0/1800")).toBeUndefined();
    expect(read("Rendered 900/1800, time remaining: 1m 12s")).toBe(41);
    expect(read("Rendered 899/1800")).toBeUndefined();
    expect(read("Rendered 1800/1800")).toBe(77);
    expect(read("Encoded 900/1800")).toBe(83);
    expect(read("Encoded 1800/1800")).toBe(89);
    expect(read("Encoded 1800/1800")).toBeUndefined();
  });

  it("ignores invalid and mismatched counts", () => {
    const read = renderProgressReader([600]);
    for (const line of [
      "Rendered 300/601",
      "Rendered 601/600",
      "Rendered -1/600",
      "Rendered 1.5/600",
      "log: Rendered 300/600",
      "Encoded 20/0",
      "100%",
      "Rendered 100/600 extra",
    ])
      expect(read(line)).toBeUndefined();
    expect(read("Rendered 300/600")).toBe(41);
  });

  it("weights unequal modular episodes and never resets job progress", () => {
    const read = renderProgressReader([100, 300]);
    const start = (episode: number, frames: number) =>
      JSON.stringify({
        event: "modular-render.episode-start",
        episode,
        frames,
      });
    expect(read("Rendered 100/100")).toBeUndefined();
    read(start(2, 300));
    expect(read("Rendered 100/100")).toBeUndefined();
    read(start(1, 100));
    expect(read("Encoded 100/100")).toBe(26);
    read(start(2, 100));
    expect(read("Rendered 150/300")).toBeUndefined();
    read(start(2, 300));
    expect(read("Rendered 150/300")).toBe(53);
    read(start(2, 300));
    expect(read("Rendered 10/300")).toBeUndefined();
    expect(read("Encoded 300/300")).toBe(89);
  });

  it("rejects invalid manifest frame budgets", () => {
    expect(() => renderProgressReader([])).toThrow();
    expect(() => renderProgressReader([0])).toThrow();
  });
});
