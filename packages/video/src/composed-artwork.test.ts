import { describe, expect, it, vi } from "vitest";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SceneSchema,
  actorArtworkSelection,
  ThemeSchema,
  FormatSchema,
  flowWindows,
  flowTokenIntroductionPhase,
  routedFlowLayoutInput,
  ObjectDiagramPropsSchema,
} from "@framepilot/schemas";
import { flowFrame } from "./AuthoredFlowVisual.tsx";
import {
  composedRoutePoint,
  composedRouteTileSize,
} from "./AuthoredRoutedFlowVisual.tsx";
import { layoutObjectDiagram } from "./object-diagram-layout.ts";
import { authoredContentViewport } from "./authored-presentation.ts";
import { DiagramVisual } from "./DiagramScene.tsx";
import fixture from "../../../examples/composed-artwork-qualification.json";
import baseTheme from "../../../examples/theme.json";
vi.mock("remotion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("remotion")>();
  return {
    ...actual,
    Img: (props: ComponentProps<typeof actual.Img>) =>
      createElement("img", props),
  };
});
describe("composed artwork rendering", () => {
  for (const portrait of [false, true])
    for (const dark of [false, true])
      for (const contextual of [false, true])
        it(
          "draws pinned actors, moves tokens and changes evidence in " +
            (portrait ? "portrait" : "landscape") +
            (dark ? " dark" : " light") +
            (contextual ? " original" : " historical"),
          () => {
            const format = FormatSchema.parse({
              width: portrait ? 1080 : 1920,
              height: portrait ? 1920 : 1080,
              fps: 30,
            });
            const theme = ThemeSchema.parse(
              !dark
                ? baseTheme
                : {
                    ...baseTheme,
                    background: "#111e2c",
                    foreground: "#e9f4f8",
                    accent: "#73c9d2",
                  },
            );
            for (const raw of fixture.scenes) {
              const selected: Record<string, string> = {
                browser: "browser",
                service: "service",
                store: "database",
                broker: "queue",
                consumer: "worker",
              };
              const scene = SceneSchema.parse(
                contextual
                  ? {
                      ...raw,
                      actorArtwork: {
                        version: 2,
                        nodes: raw.actorArtwork.nodes.map((item) =>
                          actorArtworkSelection(
                            item.nodeId,
                            "contextual:" + selected[item.nodeId]!,
                          ),
                        ),
                      },
                    }
                  : raw,
              );
              if (scene.type !== "diagram") throw Error("Expected diagram");
              const captions = scene.narration
                .split(/(?<=[.!?])\s+/)
                .map((text, i) => ({
                  id: "cue-" + i,
                  text,
                  startMs: i * 2500,
                  endMs: (i + 1) * 2500,
                }));
              const entry = {
                durationInFrames: captions.length * 75,
                captions,
              };
              const manifest = { theme, format };
              const render = (frame: number, responsive = false) =>
                renderToStaticMarkup(
                  createElement(DiagramVisual, {
                    scene,
                    contentViewport: responsive
                      ? authoredContentViewport(scene, format)
                      : undefined,
                    theme: manifest.theme,
                    format: manifest.format,
                    frame,
                    seed: 42,
                    durationInFrames: entry.durationInFrames,
                    captions: entry.captions,
                  }),
                );
              const start = render(20),
                later = render(entry.durationInFrames - 5);
              for (const binding of scene.actorArtwork!.nodes) {
                expect(start).toContain(
                  'data-actor-artwork="' + binding.assetId + '"',
                );
                expect(later).toContain(
                  'data-actor-node="' + binding.nodeId + '"',
                );
              }
              expect(start).not.toEqual(later);
              const responsiveStart = render(20, true);
              const responsiveEnd = render(entry.durationInFrames - 5, true);
              expect(responsiveStart).not.toEqual(responsiveEnd);
              for (const binding of scene.actorArtwork!.nodes)
                expect(responsiveEnd).toContain(
                  'data-actor-node="' + binding.nodeId + '"',
                );
              expect(start).not.toContain("data-architecture-artwork");
              if (scene.conceptualDetail?.kind === "flow-v2") {
                const detail = scene.conceptualDetail;
                const windows = flowWindows(
                  detail,
                  captions,
                  format.fps,
                  entry.durationInFrames,
                );
                const layout = layoutObjectDiagram(
                  routedFlowLayoutInput(
                    detail,
                    ObjectDiagramPropsSchema.parse(scene.props),
                  ),
                  format,
                  "animated",
                );
                const desired = Math.min(
                  ...layout.nodes.map((n) =>
                    Math.min(n.rect.width / 4.5, n.rect.height / 5.5),
                  ),
                  38,
                );
                for (const [markup, frame] of [
                  [start, 20],
                  [later, entry.durationInFrames - 5],
                ] as const) {
                  for (const token of detail.tokens) {
                    const phase = flowTokenIntroductionPhase(token);
                    expect(
                      markup.split('data-flow-token="' + token.id + '"'),
                    ).toHaveLength(
                      phase === undefined ||
                        frame >= windows[phase - 1]!.startFrame
                        ? 2
                        : 1,
                    );
                  }
                }
                for (let frame = 0; frame < entry.durationInFrames; frame++) {
                  const state = flowFrame(detail, windows, frame);
                  const visible = [
                    ...state.locations.keys(),
                    ...state.movements.map((m) => m.id),
                  ].sort();
                  expect(visible).toEqual(
                    detail.tokens
                      .filter((t) => {
                        const phase = flowTokenIntroductionPhase(t);
                        return (
                          phase === undefined ||
                          frame >= windows[phase - 1]!.startFrame
                        );
                      })
                      .map((t) => t.id)
                      .sort(),
                  );
                  for (const move of state.movements) {
                    const edge = layout.edges.find(
                      (e) => e.from === move.from && e.to === move.to,
                    )!;
                    const point = composedRoutePoint(
                      edge.points,
                      move.progress,
                      desired,
                    );
                    const size = composedRouteTileSize(layout, point, desired);
                    expect(size).toBeGreaterThan(0);
                    for (const rect of [
                      ...layout.nodes.map((n) => n.rect),
                      ...layout.groups.map((g) => g.header),
                    ]) {
                      expect(
                        Math.max(
                          rect.x - point.x,
                          point.x - rect.x - rect.width,
                          rect.y - point.y,
                          point.y - rect.y - rect.height,
                        ),
                      ).toBeGreaterThanOrEqual(size / 2);
                    }
                  }
                }
                expect(render(-1, true)).not.toContain(
                  'data-flow-active-transfer="true"',
                );
                const movingFrame = Array.from(
                  { length: entry.durationInFrames },
                  (_, frame) => frame,
                ).find(
                  (frame) =>
                    flowFrame(detail, windows, frame).movements.length > 0,
                );
                expect(movingFrame).toBeDefined();
                expect(render(movingFrame!, true)).toContain(
                  'data-flow-active-transfer="true"',
                );
                expect(start).toContain('data-flow-route-active="true"');
              }
            }
          },
        );
});
