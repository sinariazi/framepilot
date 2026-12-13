import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ThemeSchema } from "@framepilot/schemas";
import channel from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };
import {
  compileSynchronousTrace,
  SynchronousTrace,
  type SynchronousTraceProps,
} from "./SynchronousTrace.tsx";

function fixture(): SynchronousTraceProps {
  return {
    format: { width: 1920, height: 1080, fps: 30 },
    theme: ThemeSchema.parse(channel.theme),
    title: "Waiting for a dependency",
    actors: { client: "Client", service: "Service", dependency: "Dependency" },
    durationInFrames: 100,
    captions: [{ id: "cue", text: "The call waits.", startMs: 0, endMs: 3000 }],
    code: ["receive()", "await dependency()", "return result"],
    receiveLine: 0,
    awaitLine: 1,
    requests: [
      { id: "A", start: 5, accepted: 15, call: 20, blocked: 30 },
      { id: "B", start: 35, accepted: 45, call: 50, blocked: 60 },
    ],
  };
}

describe("private synchronous execution trace", () => {
  it("derives occupied work, waiting requests and code highlights from the same clock", () => {
    const input = fixture();
    const before = structuredClone(input);
    const compiled = compileSynchronousTrace(input);
    expect(compiled.at(0)).toMatchObject({ active: 0, waiting: 0, lines: [] });
    expect(compiled.at(10)).toMatchObject({
      active: 0,
      waiting: 0,
      lines: [0],
    });
    expect(compiled.at(17)).toMatchObject({
      active: 1,
      waiting: 0,
      lines: [0],
    });
    expect(compiled.at(25)).toMatchObject({
      active: 1,
      waiting: 0,
      lines: [1],
    });
    expect(compiled.at(40)).toMatchObject({
      active: 1,
      waiting: 1,
      lines: [0, 1],
    });
    expect(compiled.at(99)).toMatchObject({
      active: 2,
      waiting: 2,
      lines: [1],
    });
    expect(compiled.at(25).state[0]!.progress).toBe(0.5);
    expect(input).toEqual(before);
  });
  it("rejects impossible request chronology and out-of-range frames", () => {
    const input = fixture();
    input.requests[0]!.blocked = input.requests[0]!.call;
    expect(() => compileSynchronousTrace(input)).toThrow(/chronology/);
    const duplicate = fixture();
    duplicate.requests[1]!.id = duplicate.requests[0]!.id;
    expect(() => compileSynchronousTrace(duplicate)).toThrow(/trace/);
    expect(() => compileSynchronousTrace(fixture()).at(100)).toThrow(/frame/);
  });
  it("keeps the return line inactive and the failed dependency explicit", () => {
    const input = fixture();
    const render = (frame: number) =>
      renderToStaticMarkup(createElement(SynchronousTrace, { input, frame }));
    expect(render(10)).toContain('data-request-packet="A"');
    expect(render(99)).not.toContain("data-request-packet");
    expect(render(99)).toContain('data-code-line="1" data-line-active="true"');
    expect(render(99)).toContain('data-code-line="2" data-line-active="false"');
    expect(render(99)).toContain("2 waiting");
    expect(render(99)).toContain("Unavailable");
    expect(render(99)).not.toMatch(/NaN|Infinity/);
    expect(render(25)).toBe(render(25));
  });
});
