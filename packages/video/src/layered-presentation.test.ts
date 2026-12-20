import { describe, expect, it, vi } from "vitest";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SceneSchema,
  ThemeSchema,
  FormatSchema,
  stateSequenceWindows,
  comparisonWindows,
} from "@framepilot/schemas";
import { DiagramVisual } from "./DiagramScene.tsx";
import { authoredContentViewport } from "./authored-presentation.ts";
import fixture from "../../../examples/layered-artwork-qualification.json";
import baseTheme from "../../../examples/theme.json";
vi.mock("remotion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("remotion")>();
  return {
    ...actual,
    Img: (props: ComponentProps<typeof actual.Img>) =>
      createElement("img", props),
  };
});
describe("layered reference-directed visual treatments", () => {
  for (const portrait of [false, true])
    for (const dark of [false, true])
      it(
        "reveals only reached authored values: " + portrait + "/" + dark,
        () => {
          const format = FormatSchema.parse({
            width: portrait ? 1080 : 1920,
            height: portrait ? 1920 : 1080,
            fps: 30,
          });
          const theme = ThemeSchema.parse(
            dark
              ? {
                  ...baseTheme,
                  background: "#111e2c",
                  foreground: "#e9f4f8",
                  accent: "#73c9d2",
                }
              : baseTheme,
          );
          for (const raw of fixture.scenes.slice(1)) {
            const scene = SceneSchema.parse(raw);
            if (scene.type !== "diagram") throw Error("diagram required");
            const captions = scene.narration
              .split(/(?<=[.!?])\s+/)
              .map((text, i) => ({
                id: "cue-" + i,
                text,
                startMs: i * 2500,
                endMs: (i + 1) * 2500,
              }));
            const durationInFrames = captions.length * 75;
            const render = (frame: number) =>
              renderToStaticMarkup(
                createElement(DiagramVisual, {
                  scene,
                  theme,
                  format,
                  frame,
                  seed: 42,
                  durationInFrames,
                  captions,
                  contentViewport: authoredContentViewport(scene, format),
                }),
              );
            const detail = scene.conceptualDetail;
            if (detail?.kind === "state-sequence-v1") {
              const windows = stateSequenceWindows(
                detail,
                captions,
                30,
                durationInFrames,
              );
              const first = render(windows[1]!.startFrame - 1),
                second = render(windows[1]!.startFrame),
                end = render(durationInFrames - 1);
              expect(first).toContain('data-state-current="Pending"');
              expect(first).not.toContain('data-state-current="In flight"');
              expect(second).toContain('data-state-current="In flight"');
              expect(second).toContain('data-state-previous="Pending"');
              expect(second).not.toContain('data-state-current="Completed"');
              expect(end).toContain('data-state-current="Completed"');
              for (const row of detail.rows)
                expect(first).toContain(
                  'data-layered-actor="' + row.nodeId + '"',
                );
            } else if (detail?.kind === "comparison-v2") {
              const windows = comparisonWindows(
                detail,
                captions,
                30,
                durationInFrames,
              );
              const first = render(windows[1]!.startFrame - 1),
                second = render(windows[1]!.startFrame),
                end = render(durationInFrames - 1);
              expect(first).toContain('data-unit-row="Cache hit"');
              expect(first).not.toContain('data-unit-row="Cache miss"');
              expect(second).toContain('data-unit-row="Cache miss"');
              expect(end.match(/data-unit="/g)).toHaveLength(3);
              expect(end).toContain("1 tile = lookup");
              expect(end).toContain("Illustrative example");
            }
          }
        },
      );
  it("keeps unit positions stable and renders the maximum bounded quantity, including zero", () => {
    const raw = SceneSchema.parse(fixture.scenes[2]);
    if (
      raw.type !== "diagram" ||
      raw.conceptualDetail?.kind !== "comparison-v2"
    )
      throw Error();
    const [a, b] = raw.conceptualDetail.phases;
    if (
      a?.panels[0]?.type !== "unit-stack-v1" ||
      b?.panels[0]?.type !== "unit-stack-v1"
    )
      throw Error();
    a.panels[0].rows[0]!.count = 16;
    b.panels[0].rows[0]!.count = 16;
    b.panels[0].rows[1]!.count = 0;
    b.panels[0].rows.push({
      label: "Third example",
      count: 16,
      tone: "accent",
    });
    const scene = SceneSchema.parse(raw);
    if (scene.type !== "diagram") throw Error();
    const captions = scene.narration
      .split(/(?<=[.!?])\s+/)
      .map((text, i) => ({
        id: "cue-" + i,
        text,
        startMs: i * 2500,
        endMs: (i + 1) * 2500,
      }));
    for (const portrait of [false, true]) {
      const format = FormatSchema.parse({
        width: portrait ? 1080 : 1920,
        height: portrait ? 1920 : 1080,
        fps: 30,
      });
      const render = (frame: number) =>
        renderToStaticMarkup(
          createElement(DiagramVisual, {
            scene,
            theme: ThemeSchema.parse(baseTheme),
            format,
            frame,
            seed: 42,
            durationInFrames: 150,
            captions,
            contentViewport: authoredContentViewport(scene, format),
          }),
        );
      const first = render(74),
        last = render(149);
      const tiles = (markup: string) =>
        [...markup.matchAll(/<rect[^>]*data-unit="\d+"[^>]*>/g)].map(
          (m) => m[0],
        );
      expect(tiles(first)).toHaveLength(16);
      expect(tiles(last)).toHaveLength(32);
      expect(tiles(last).slice(0, 16)).toEqual(tiles(first));
      expect(last).toContain('data-unit-row="Cache miss" data-unit-count="0"');
      for (const tile of tiles(last)) {
        const size = Number(tile.match(/width="([^"]+)"/)?.[1]);
        expect(size).toBeGreaterThan(15);
      }
    }
  });
  it("rejects unbound artwork, uncertain counts and inconsistent units", () => {
    const scene = SceneSchema.parse(fixture.scenes[2]);
    if (
      scene.type !== "diagram" ||
      scene.conceptualDetail?.kind !== "comparison-v2"
    )
      throw Error("comparison required");
    const noArt = structuredClone(scene);
    delete noArt.actorArtwork;
    expect(SceneSchema.safeParse(noArt).success).toBe(false);
    for (const mutate of [
      (p: Record<string, unknown>) => {
        p.unit = "request";
      },
      (p: Record<string, unknown>) => {
        (p.rows as { count: number }[])[0]!.count = 1.5;
      },
      (p: Record<string, unknown>) => {
        (p.rows as { count: number }[])[0]!.count = -1;
      },
      (p: Record<string, unknown>) => {
        (p.rows as { label: string }[])[1]!.label = "Cache hit";
      },
    ]) {
      const bad = structuredClone(scene);
      if (bad.conceptualDetail?.kind !== "comparison-v2") throw Error();
      mutate(
        bad.conceptualDetail.phases[1]!.panels[0] as unknown as Record<
          string,
          unknown
        >,
      );
      expect(SceneSchema.safeParse(bad).success).toBe(false);
    }
    const state = SceneSchema.parse(fixture.scenes[1]);
    if (state.type !== "diagram") throw Error();
    delete state.actorArtwork;
    expect(SceneSchema.safeParse(state).success).toBe(false);
  });
});
