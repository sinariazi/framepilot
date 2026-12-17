import { describe, expect, it } from "vitest";
import {
  MAX_NARRATED_RENDER_MS,
  MAX_RENDER_DECODE_MS,
  MAX_RENDER_SUPERVISION_MS,
  MAX_UNMASTERED_RENDER_SUPERVISION_MS,
  masteredRenderSupervisionMs,
  narratedRenderDeadlines,
} from "./render-limits.ts";

describe("bounded narrated render deadlines", () => {
  it("preserves the existing short-render and decode budgets", () => {
    expect(narratedRenderDeadlines(619)).toEqual({
      renderMs: 900000,
      decodeMs: 120000,
      supervisorMs: 1100000,
    });
  });
  it("extends the budgets for ten-minute 30fps videos", () => {
    expect(narratedRenderDeadlines(18000)).toEqual({
      renderMs: 2280000,
      decodeMs: 360000,
      supervisorMs: 2720000,
    });
  });
  it("scales by frame count rather than duration alone", () => {
    expect(narratedRenderDeadlines(14400).renderMs).toBe(1848000);
    expect(narratedRenderDeadlines(21600).renderMs).toBe(2712000);
    expect(narratedRenderDeadlines(36000).renderMs).toBe(
      MAX_NARRATED_RENDER_MS,
    );
  });
  it("caps budgets for the largest supported frame count", () => {
    expect(narratedRenderDeadlines(108000)).toEqual({
      renderMs: MAX_NARRATED_RENDER_MS,
      decodeMs: MAX_RENDER_DECODE_MS,
      supervisorMs: MAX_UNMASTERED_RENDER_SUPERVISION_MS,
    });
  });
  it("adds one bounded mastering budget without changing historical deadlines", () => {
    expect(masteredRenderSupervisionMs(619)).toBe(1225000);
    expect(masteredRenderSupervisionMs(108000)).toBe(MAX_RENDER_SUPERVISION_MS);
    expect(() => masteredRenderSupervisionMs(0)).toThrow();
  });
  it("rejects invalid counts rather than accepting arbitrary timeouts", () => {
    for (const frames of [0, -1, 1.5, Infinity, NaN, 108001])
      expect(() => narratedRenderDeadlines(frames)).toThrow();
  });
});
