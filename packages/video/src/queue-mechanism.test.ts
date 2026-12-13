import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  compileQueueMechanism,
  QueueMechanism,
  type QueueMechanismProps,
} from "./QueueMechanism.tsx";
import channel from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };
import { ThemeSchema } from "@framepilot/schemas";

function fixture(): QueueMechanismProps {
  return {
    format: { width: 1920, height: 1080, fps: 30 },
    theme: ThemeSchema.parse(channel.theme),
    captions: [],
    initialBacklog: 0,
    jobsPerTile: 100,
    phases: [
      {
        frames: 30,
        title: "Build backlog",
        focus: "queue",
        rates: { arrivals: 600, completions: 200, minutes: 3 },
      },
      { frames: 30, title: "Discuss capacity", focus: "database", rates: null },
      {
        frames: 30,
        title: "Drain backlog",
        focus: "queue",
        rates: { arrivals: 100, completions: 400, minutes: 4 },
      },
    ],
  };
}

describe("illustrative queue mechanism", () => {
  it("conserves work and pauses simulation during a discussion", () => {
    const input = fixture();
    const before = structuredClone(input);
    const compiled = compileQueueMechanism(input);
    expect(compiled.durationInFrames).toBe(90);
    expect(compiled.at(0).count).toBe(0);
    expect(compiled.at(29).count).toBe(1200);
    expect(compiled.at(29).tiles).toEqual(Array(12).fill(1));
    expect(compiled.at(30).count).toBe(1200);
    expect(compiled.at(59).minute).toBe(3);
    expect(compiled.at(60).count).toBe(1200);
    expect(compiled.at(89).count).toBe(0);
    expect(compiled.at(89).minute).toBe(7);
    expect(compiled.at(89).tiles).toEqual(Array(12).fill(0));
    for (let frame = 0; frame < 90; frame++) {
      const current = compiled.at(frame);
      expect(
        current.tiles.reduce((sum, tile) => sum + tile, 0) * 100,
      ).toBeCloseTo(current.count);
    }
    expect(input).toEqual(before);
  });

  it("selects dedicated teaching shots and keeps revealed workers through recovery", () => {
    const input = fixture();
    const compiled = compileQueueMechanism(input);
    expect(compiled.at(0).shot).toBe("rates");
    expect(compiled.at(30).shot).toBe("dependency");
    expect(compiled.at(60).shot).toBe("rates");
    expect(compiled.at(29).workerReveal).toBe(0);
    expect(compiled.at(40).workerReveal).toBeGreaterThan(0);
    expect(compiled.at(60).workerReveal).toBe(1);
    expect(compiled.at(89).workerReveal).toBe(1);
    const render = (frame: number) =>
      renderToStaticMarkup(createElement(QueueMechanism, { input, frame }));
    expect(render(29)).not.toContain('data-worker-fanout="true"');
    expect(render(50)).toContain('data-worker-fanout="true"');
    expect(render(89)).toContain("Worker B");
    expect(render(89)).not.toContain('data-queue-bottleneck="true"');
    expect(render(50)).toContain('data-queue-shot="dependency"');
    expect(render(50)).not.toContain("data-queue-camera");
    const allShots = fixture();
    allShots.phases.splice(0, 0, {
      frames: 30,
      title: "Overview",
      focus: "queue",
      rates: null,
    });
    allShots.phases.splice(
      2,
      0,
      { frames: 30, title: "Waiting work", focus: "queue", rates: null },
      { frames: 30, title: "Parallel workers", focus: "workers", rates: null },
    );
    const result = compileQueueMechanism(allShots);
    expect(
      [0, 30, 60, 90, 120, 150].map((frame) => result.at(frame).shot),
    ).toEqual([
      "overview",
      "rates",
      "backlog",
      "workers",
      "dependency",
      "rates",
    ]);
    expect(result.at(119).count).toBe(1200);
    expect(result.at(179).count).toBe(0);
  });

  it("rejects invented work, overflow, one-frame jumps and invalid timing", () => {
    const input = fixture();
    input.initialBacklog = 1;
    expect(() => compileQueueMechanism(input)).toThrow(/tile scale/);
    const negative = fixture();
    negative.phases[2]!.rates!.completions = 401;
    expect(() => compileQueueMechanism(negative)).toThrow(/available work/);
    const jump = fixture();
    jump.phases[0]!.frames = 1;
    expect(() => compileQueueMechanism(jump)).toThrow(/phase/);
    const invalid = fixture();
    invalid.captions = [
      { id: "invalid", text: "Outside", startMs: 3000, endMs: 3001 },
    ];
    expect(() => compileQueueMechanism(invalid)).toThrow(/caption/);
    expect(() => compileQueueMechanism(fixture()).at(90)).toThrow(/frame/);
  });

  it("retains a single queue world and exposes only the intended discussion focus", () => {
    const input = fixture();
    const render = (frame: number) =>
      renderToStaticMarkup(createElement(QueueMechanism, { input, frame }));
    expect(render(29)).toContain('data-queue-backlog="1200"');
    expect(render(30)).toContain('data-queue-bottleneck="true"');
    expect(render(30)).toContain("SIMULATION PAUSED");
    expect(render(89)).toContain('data-queue-backlog="0"');
    expect(render(89)).not.toContain('data-queue-bottleneck="true"');
    expect(render(29)).toBe(render(29));
    expect([render(0), render(30), render(89)].join("")).not.toMatch(
      /NaN|Infinity/,
    );
  });
});
