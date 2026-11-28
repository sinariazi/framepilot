import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import storyboard from "../../../examples/storyboard.json" with { type: "json" };
import theme from "../../../examples/theme.json" with { type: "json" };
import brief from "../../../examples/creative-brief.json" with { type: "json" };
import {
  checkedInputs,
  parseCommand,
  prepareRender,
  readJson,
  runDirectory,
  sha256,
  verifyProbe,
} from "./workflow.ts";

const prepared = () => prepareRender("test-run", storyboard, theme);
const probe = () => ({
  streams: [
    {
      codec_type: "video",
      codec_name: "h264",
      width: 1920,
      height: 1080,
      avg_frame_rate: "30/1",
      nb_frames: "930",
    },
  ],
  format: { duration: "31.000000" },
});

describe("local CLI workflow", () => {
  it("parses help and generate defaults", () => {
    expect(parseCommand([])).toEqual({ kind: "help" });
    expect(parseCommand(["generate", "run1"])).toEqual({
      kind: "generate",
      runId: "run1",
      briefFile: "examples/creative-brief.json",
      themeFile: "examples/theme.json",
    });
    expect(
      parseCommand(["generate", "run1", "custom.json", "theme.json"]),
    ).toMatchObject({ briefFile: "custom.json", themeFile: "theme.json" });
  });
  it("requires explicit approval and rejects unknown arguments", () => {
    expect(parseCommand(["validate", "run1"])).toEqual({
      kind: "validate",
      runId: "run1",
    });
    expect(parseCommand(["render", "run1", "--approve"])).toEqual({
      kind: "render",
      runId: "run1",
    });
    for (const args of [
      ["render", "run1"],
      ["render", "run1", "--yes"],
      ["validate", "run1", "--approve"],
      ["unknown", "run1"],
      ["generate", "run1", "--foo"],
    ])
      expect(() => parseCommand(args)).toThrow();
  });
  it("rejects unsafe run identifiers", () => {
    for (const id of [
      "../outside",
      "a/b",
      ".",
      "..",
      "-flag",
      "a b",
      "a".repeat(65),
    ]) {
      expect(() => parseCommand(["generate", id])).toThrow("run ID");
      expect(() => runDirectory("/tmp/framepilot", id)).toThrow("run ID");
    }
    expect(runDirectory("/tmp/framepilot", "run-1")).toBe(
      resolve("/tmp/framepilot/data/cli/run-1"),
    );
  });
  it("validates brief and theme before generation", () => {
    expect(checkedInputs(brief, theme).brief.topic).toBe(brief.topic);
    expect(() => checkedInputs({ ...brief, themeId: "other" }, theme)).toThrow(
      "theme ID",
    );
    expect(() => checkedInputs({}, theme)).toThrow("Invalid creative brief");
    expect(() => checkedInputs(brief, {})).toThrow("Invalid theme");
  });
  it("reads bounded JSON and rejects malformed or oversized files", () => {
    const dir = mkdtempSync(join(tmpdir(), "framepilot-cli-"));
    try {
      const file = join(dir, "test.json");
      writeFileSync(file, '{"ok":true}');
      expect(readJson(file, "test")).toEqual({ ok: true });
      writeFileSync(file, "{bad");
      expect(() => readJson(file, "test")).toThrow("Unable to read");
      writeFileSync(file, " ".repeat(2 * 1024 * 1024 + 1));
      expect(() => readJson(file, "test")).toThrow("Unable to read");
      expect(() => readJson(dir, "test")).toThrow("Unable to read");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("compiles the reviewed storyboard into the shared composition contract", () => {
    const result = prepared();
    expect(result.manifest.durationInFrames).toBe(930);
    expect(JSON.parse(result.propsJson)).toEqual({ manifest: result.manifest });
    expect(result.propsHash).toBe(sha256(result.propsJson));
    expect(result).toEqual(prepared());
  });
  it("binds approval hashes and revision to reviewed edits", () => {
    const first = prepared();
    const next = prepareRender(
      "test-run",
      { ...storyboard, title: "Edited title" },
      theme,
    );
    expect(next.storyboardHash).not.toBe(first.storyboardHash);
    expect(next.manifest.revisionId).not.toBe(first.manifest.revisionId);
    expect(next.propsHash).not.toBe(first.propsHash);
    const changedTheme = prepareRender("test-run", storyboard, {
      ...theme,
      accent: "#112233",
    });
    expect(changedTheme.themeHash).not.toBe(first.themeHash);
    expect(changedTheme.manifest.revisionId).not.toBe(
      first.manifest.revisionId,
    );
  });
  it("rejects invalid edited scenes and mismatched theme", () => {
    expect(() =>
      prepareRender("test-run", { ...storyboard, scenes: [] }, theme),
    ).toThrow("Invalid storyboard");
    expect(() =>
      prepareRender("test-run", storyboard, { ...theme, id: "other" }),
    ).toThrow("Theme ID");
  });
  it("verifies real-shaped silent video metadata", () => {
    expect(verifyProbe(probe(), prepared().manifest)).toEqual({
      codec: "h264",
      width: 1920,
      height: 1080,
      fps: 30,
      frames: 930,
      durationSec: 31,
    });
    const equivalent = probe();
    equivalent.streams[0]!.avg_frame_rate = "60/2";
    expect(verifyProbe(equivalent, prepared().manifest).fps).toBe(30);
  });
  it("rejects metadata mismatches and extra streams", () => {
    const manifest = prepared().manifest;
    for (const change of [
      { codec_name: "hevc" },
      { width: 1080 },
      { avg_frame_rate: "24/1" },
      { avg_frame_rate: "30/0" },
      { nb_frames: "929" },
    ]) {
      const input = probe();
      Object.assign(input.streams[0]!, change);
      expect(() => verifyProbe(input, manifest)).toThrow();
    }
    expect(() =>
      verifyProbe(
        { ...probe(), streams: [...probe().streams, { codec_type: "audio" }] },
        manifest,
      ),
    ).toThrow("one silent video stream");
    expect(() =>
      verifyProbe({ ...probe(), format: { duration: "30" } }, manifest),
    ).toThrow("duration");
  });
});
