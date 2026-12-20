import { describe, expect, it, vi } from "vitest";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SceneSchema,
  FormatSchema,
  ThemeSchema,
  comparisonWindows,
} from "@framepilot/schemas";
import { AuthoredComparisonVisual } from "./AuthoredComparisonVisual.tsx";
import {
  authoredContentViewport,
  authoredViewBox,
} from "./authored-presentation.ts";
import {
  instructionalTokens,
  instructionalGeometry,
} from "./InstructionalPanel.tsx";
import fixture from "../../../examples/instructional-artwork-qualification.json";
import themeInput from "../../../examples/theme.json";
vi.mock("remotion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("remotion")>();
  return {
    ...actual,
    Img: (props: ComponentProps<typeof actual.Img>) =>
      createElement("img", props),
  };
});
describe("instructional presentation", () => {
  it("preserves source characters and falls back without execution", () => {
    const line = "  if x < 3: # comment";
    const tokens = instructionalTokens(line, "Python");
    expect(tokens.map((t) => t.text).join("")).toBe(line);
    expect(tokens.some((t) => t.kind === "keyword")).toBe(true);
    expect(instructionalTokens(line, "unknown")).toEqual([
      { text: line, kind: "plain" },
    ]);
  });
  it("restricts opt-in geometry without narrowing legacy validation", () => {
    const raw = structuredClone(fixture.scenes[0]!);
    const panel = raw.conceptualDetail.phases[0]!.panels[0]!;
    if (!("lines" in panel)) throw Error();
    panel.lines = ["x".repeat(35)];
    expect(SceneSchema.safeParse(raw).success).toBe(false);
    const legacy = {
      ...raw,
      conceptualDetail: { ...raw.conceptualDetail, presentation: undefined },
    };
    expect(SceneSchema.safeParse(legacy).success).toBe(true);
    expect(
      SceneSchema.safeParse({ ...fixture.scenes[0], actorArtwork: undefined })
        .success,
    ).toBe(false);
    const invalid = structuredClone(fixture.scenes[0]!);
    Object.assign(invalid.conceptualDetail.phases[0]!.panels[0]!, {
      highlightLines: [6],
    });
    expect(SceneSchema.safeParse(invalid).success).toBe(false);
  });
  for (const raw of fixture.scenes)
    for (const portrait of [false, true])
      for (const dark of [false, true])
        it(`renders only reached code, highlights and text: ${raw.id}/${portrait}/${dark}`, () => {
          const scene = SceneSchema.parse(raw);
          if (
            scene.type !== "diagram" ||
            scene.conceptualDetail?.kind !== "comparison-v2" ||
            !("objectVersion" in scene.props)
          )
            throw Error();
          const format = FormatSchema.parse({
            width: portrait ? 1080 : 1920,
            height: portrait ? 1920 : 1080,
            fps: 30,
          });
          const theme = ThemeSchema.parse(
            dark
              ? {
                  ...themeInput,
                  background: "#111e2c",
                  foreground: "#e9f4f8",
                  accent: "#73c9d2",
                }
              : themeInput,
          );
          const viewport = authoredContentViewport(scene, format)!;
          const { w, h } = authoredViewBox(format, viewport);
          const geometry = instructionalGeometry(
            w - 104,
            h - 100 - 245 - 104,
            6,
          );
          expect(geometry.fontSize).toBeGreaterThan(20);
          const captions = scene.narration
            .split(/(?<=[.!?])\s+/)
            .map((text, i) => ({
              id: "cue-" + i,
              text,
              startMs: i * 2500,
              endMs: (i + 1) * 2500,
            }));
          const windows = comparisonWindows(
            scene.conceptualDetail,
            captions,
            30,
            225,
          );
          const diagram = scene.props,
            detail = scene.conceptualDetail;
          const render = (frame: number) =>
            renderToStaticMarkup(
              createElement(AuthoredComparisonVisual, {
                diagram,
                detail,
                actorArtwork: scene.actorArtwork,
                theme,
                format,
                frame,
                windows,
                contentViewport: viewport,
              }),
            );
          const first = render(windows[0]!.startFrame),
            second = render(windows[1]!.startFrame),
            third = render(windows[2]!.startFrame);
          expect(first).toContain('data-instructional-panel="code"');
          expect(first).not.toContain('data-code-line="2"');
          expect(second).toContain('data-code-line="3"');
          expect(second).toContain('data-evidence-highlight="true"');
          expect(third).toContain('data-instructional-panel="statement"');
          expect(third).not.toContain("data-code-line");
        });
});
