import { describe, expect, it, vi } from "vitest";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SceneSchema,
  FormatSchema,
  ThemeSchema,
  routedFlowLayoutInput,
  flowWindows,
  StoryboardSchema,
  ObjectDiagramPropsSchema,
} from "@framepilot/schemas";
import { DiagramVisual } from "./DiagramScene.tsx";
import { authoredContentViewport } from "./authored-presentation.ts";
import {
  composedRoutePoint,
  composedRouteTileSize,
  routedFlowViewBox,
  routedFlowInventoryTileSize,
} from "./AuthoredRoutedFlowVisual.tsx";
import {
  layoutObjectDiagram,
  diagramRectContains,
} from "./object-diagram-layout.ts";
import { flowFrame } from "./AuthoredFlowVisual.tsx";
import {
  guidedCameraBounds,
  reachedFlowActors,
} from "./guided-presentation.ts";
import fixture from "../../../examples/persistent-artwork-qualification.json";
import cache from "../../../content/systems-of-tomorrow/cache-stale-data-short/storyboard.json";
import baseTheme from "../../../examples/theme.json";
import openingActorEvidence from "../../../examples/opening-actor-measured.fixture.json";
vi.mock("remotion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("remotion")>();
  return {
    ...actual,
    Img: (props: ComponentProps<typeof actual.Img>) =>
      createElement("img", props),
  };
});
const guided = (raw: unknown) => {
  const scene = SceneSchema.parse(raw);
  if (scene.type !== "diagram" || scene.conceptualDetail?.kind !== "flow-v2")
    throw Error();
  scene.conceptualDetail.direction = "guided-v1";
  return scene;
};
describe("directed native presentation", () => {
  it("never collapses a short transfer to the route midpoint", () => {
    const p = [
      { x: 0, y: 0 },
      { x: 0, y: 20 },
    ];
    const start = composedRoutePoint(p, 0, 50),
      end = composedRoutePoint(p, 1, 50);
    expect(end.y - start.y).toBeGreaterThan(10);
  });
  it("rejects unbound direction and inconsistent persistent direction", () => {
    const scene = guided(fixture.scenes[0]);
    expect(
      SceneSchema.safeParse({ ...scene, actorArtwork: undefined }).success,
    ).toBe(false);
    const board = {
      schemaVersion: 1,
      title: "Directed",
      themeId: baseTheme.id,
      format: { width: 1080, height: 1920, fps: 30 },
      scenes: structuredClone(fixture.scenes),
    };
    const first = board.scenes[1]!;
    Object.assign(first.conceptualDetail, { direction: "guided-v1" });
    expect(StoryboardSchema.safeParse(board).success).toBe(false);
    Object.assign(board.scenes[2]!.conceptualDetail, {
      direction: "guided-v1",
    });
    expect(StoryboardSchema.safeParse(board).success).toBe(true);
    Object.assign(board.scenes[1]!.conceptualDetail, {
      presentation: "layered-actors-v1",
    });
    expect(StoryboardSchema.safeParse(board).success).toBe(false);
  });
  for (const portrait of [false, true])
    for (const dark of [false, true])
      for (const [name, raw] of [
        ["request", fixture.scenes[0]],
        ["cache", cache.authoredStoryboard.scenes[1]],
      ] as const)
        it(
          "reveals, moves and arrives safely: " +
            name +
            "/" +
            portrait +
            "/" +
            dark,
          () => {
            const s = guided(raw);
            const scene = SceneSchema.parse(s);
            if (
              scene.type !== "diagram" ||
              scene.conceptualDetail?.kind !== "flow-v2"
            )
              throw Error();
            const detail = scene.conceptualDetail;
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
            const captions = scene.narration
              .split(/(?<=[.!?])\s+/)
              .map((text, i) => ({
                id: "cue-" + i,
                text,
                startMs: i * 2500,
                endMs: (i + 1) * 2500,
              }));
            const durationInFrames = captions.length * 75;
            const windows = flowWindows(detail, captions, 30, durationInFrames);
            const layout = layoutObjectDiagram(
              routedFlowLayoutInput(
                detail,
                ObjectDiagramPropsSchema.parse(scene.props),
              ),
              format,
              "authored-directed",
            );
            const bounds = routedFlowViewBox(layout);
            const desired = routedFlowInventoryTileSize(layout, true);
            expect(desired).toBeGreaterThanOrEqual(
              routedFlowInventoryTileSize(layout, false),
            );
            for (const n of layout.nodes) {
              expect(desired * 1.75).toBeLessThan(n.rect.width / 2);
              expect(desired * 1.7).toBeLessThanOrEqual(n.rect.height * 0.31);
            }
            for (const edge of layout.edges) {
              const a = composedRoutePoint(edge.points, 0, desired),
                b = composedRoutePoint(edge.points, 1, desired);
              expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(
                desired * 0.5,
              );
            }
            for (let f = 0; f < durationInFrames; f++) {
              const state = flowFrame(detail, windows, f);
              for (const m of state.movements) {
                const edge = layout.edges.find(
                  (e) => e.from === m.from && e.to === m.to,
                )!;
                const p = composedRoutePoint(edge.points, m.progress, desired);
                const size = composedRouteTileSize(layout, p, desired);
                expect(size).toBeGreaterThan(0);
                for (const r of [
                  ...layout.nodes.map((n) => n.rect),
                  ...layout.groups.map((g) => g.header),
                ])
                  expect(
                    Math.max(
                      r.x - p.x,
                      p.x - r.x - r.width,
                      r.y - p.y,
                      p.y - r.y - r.height,
                    ),
                  ).toBeGreaterThanOrEqual(size / 2);
                const camera = guidedCameraBounds(
                  bounds,
                  layout.nodes.filter((n) => n.id === m.to).map((n) => n.rect),
                  m.progress,
                );
                expect(diagramRectContains(camera, bounds)).toBe(true);
              }
            }
            for (const [i, w] of windows.entries()) {
              const state = flowFrame(detail, windows, w.endFrame - 1);
              for (const m of detail.phases[i]!.type === "transfer"
                ? [detail.phases[i]!]
                : [])
                for (const id of m.tokenIds)
                  expect(state.locations.get(id)).toBe(m.to);
            }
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
            const first = render(windows[0]!.startFrame),
              last = render(durationInFrames - 1);
            expect(first).toContain('data-flow-direction="guided-v1"');
            for (const actor of detail.actors) {
              expect(
                first.includes('data-flow-actor="' + actor.nodeId + '"'),
              ).toBe(reachedFlowActors(detail, 0).has(actor.nodeId));
              expect(last).toContain('data-flow-actor="' + actor.nodeId + '"');
            }
            expect(first).not.toEqual(last);
            expect(first).not.toContain('data-flow-settled-inventory="true"');
            expect(last).toContain('data-flow-settled-inventory="true"');
            for (const token of detail.tokens.filter(
              (t) => (t.introducedInPhase ?? 0) > 1,
            ))
              expect(first).not.toContain('data-flow-token="' + token.id + '"');
            expect(guidedCameraBounds(bounds, [], 0)).toEqual(
              guidedCameraBounds(
                bounds,
                layout.nodes.map((n) => n.rect),
                1,
              ),
            );
          },
        );
  it("supports grouped parallel transfers with obstacle-safe corridors", () => {
    const s = guided(fixture.scenes[0]);
    const d = s.conceptualDetail;
    if (d?.kind !== "flow-v2") throw Error();
    d.groups = [
      { id: "sources", label: "Sources", nodeIds: ["browser", "store"] },
    ];
    d.tokens = [
      { id: "a", label: "A", nodeId: "browser" },
      { id: "b", label: "B", nodeId: "store" },
    ];
    d.phases = [
      {
        type: "parallel",
        phrase: "Both sources send records.",
        summary: "Parallel handoff",
        note: "Two distinct records",
        transfers: [
          { from: "browser", to: "service", tokenIds: ["a"] },
          { from: "store", to: "service", tokenIds: ["b"] },
        ],
      },
      {
        type: "transfer",
        phrase: "The service returns one record.",
        summary: "Return one",
        note: "The other record stays",
        from: "service",
        to: "browser",
        tokenIds: ["a"],
      },
    ];
    s.narration = d.phases.map((p) => p.phrase).join(" ");
    s.authoredMotion = {
      version: 1,
      anchors: d.phases.map((p) => ({
        type: "highlight",
        nodeId: "browser",
        phrase: p.phrase,
      })),
    };
    const scene = SceneSchema.parse(s);
    if (scene.type !== "diagram" || scene.conceptualDetail?.kind !== "flow-v2")
      throw Error();
    for (const portrait of [false, true]) {
      const format = FormatSchema.parse({
        width: portrait ? 1080 : 1920,
        height: portrait ? 1920 : 1080,
        fps: 30,
      });
      const layout = layoutObjectDiagram(
        routedFlowLayoutInput(
          scene.conceptualDetail,
          ObjectDiagramPropsSchema.parse(scene.props),
        ),
        format,
        "authored-directed",
      );
      for (const edge of layout.edges)
        for (let f = 0; f <= 50; f++) {
          const point = composedRoutePoint(edge.points, f / 50, 32);
          expect(composedRouteTileSize(layout, point, 32)).toBeGreaterThan(0);
        }
    }
  });
  for (const portrait of [false, true])
    for (const dark of [false, true])
      it(
        "preserves directed board coordinates at the cut: " +
          portrait +
          "/" +
          dark,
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
          const render = (index: number, frame: number) => {
            const scene = SceneSchema.parse(fixture.scenes[index]);
            if (
              scene.type !== "diagram" ||
              scene.conceptualDetail?.kind !== "state-sequence-v1"
            )
              throw Error();
            scene.conceptualDetail.direction = "guided-v1";
            const captions = scene.narration
              .split(/(?<=[.!?])\s+/)
              .map((text, i) => ({
                id: "cue-" + i,
                text,
                startMs: i * 2500,
                endMs: (i + 1) * 2500,
              }));
            return renderToStaticMarkup(
              createElement(DiagramVisual, {
                scene,
                theme,
                format,
                frame,
                seed: 42,
                durationInFrames: captions.length * 75,
                captions,
                contentViewport: authoredContentViewport(scene, format),
              }),
            );
          };
          const last = render(1, 224),
            first = render(2, 0),
            next = render(2, 75);
          const positions = (s: string) =>
            s.match(
              /data-board-actor="[^"]+" data-board-x="[^"]+" data-board-y="[^"]+"/g,
            );
          expect(positions(last)).toHaveLength(2);
          expect(positions(last)).toEqual(positions(first));
          expect(positions(first)).toEqual(positions(next));
          expect(first).toContain('data-board-current="Completed"');
          expect(first).toContain('data-board-current="Finished"');
          expect(first).not.toContain('data-board-current="Pending"');
          expect(next).toContain('data-board-current="Pending"');
        },
      );
});

describe("explicit opening actor existence", () => {
  for (const entry of openingActorEvidence)
    for (const portrait of [true, false])
      for (const dark of [true, false])
        it(
          "preserves measured opening holds without premature tokens: " +
            entry.scene.id +
            "/" +
            portrait +
            "/" +
            dark,
          () => {
            const legacy = SceneSchema.parse(entry.scene);
            if (
              legacy.type !== "diagram" ||
              legacy.conceptualDetail?.kind !== "flow-v2"
            )
              throw Error("missing recorded flow");
            const original = legacy.conceptualDetail;
            expect(reachedFlowActors(original, 0).size).toBe(0);
            const initialActorIds = original.actors.map((a) => a.nodeId);
            const scene = SceneSchema.parse({
              ...legacy,
              conceptualDetail: { ...original, initialActorIds },
            });
            if (
              scene.type !== "diagram" ||
              scene.conceptualDetail?.kind !== "flow-v2"
            )
              throw Error("missing opening actor flow");
            const detail = scene.conceptualDetail;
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
            const windows = flowWindows(
              detail,
              entry.captions,
              30,
              entry.durationInFrames,
            );
            expect(windows).toEqual(
              flowWindows(original, entry.captions, 30, entry.durationInFrames),
            );
            const render = (frame: number) =>
              renderToStaticMarkup(
                createElement(DiagramVisual, {
                  scene,
                  theme,
                  format,
                  frame,
                  seed: 42,
                  durationInFrames: entry.durationInFrames,
                  captions: entry.captions,
                  contentViewport: authoredContentViewport(scene, format),
                }),
              );
            for (const frame of [0, windows[0]!.endFrame - 1]) {
              expect([...reachedFlowActors(detail, 0)]).toEqual(
                initialActorIds,
              );
              const html = render(frame);
              for (const actor of initialActorIds)
                expect(html).toContain('data-flow-actor="' + actor + '"');
              expect(html).not.toContain("data-flow-token=");
              expect(flowFrame(detail, windows, frame)).toEqual(
                flowFrame(original, windows, frame),
              );
            }
            for (let frame = 0; frame < entry.durationInFrames; frame++)
              expect(flowFrame(detail, windows, frame)).toEqual(
                flowFrame(original, windows, frame),
              );
            const finalHtml = render(entry.durationInFrames - 1);
            for (const token of detail.tokens)
              expect(finalHtml).toContain('data-flow-token="' + token.id + '"');
          },
        );

  it("validates existing distinct actor IDs and preserves unselected later actors", () => {
    const scene = guided(openingActorEvidence[1]!.scene);
    const detail = scene.conceptualDetail;
    if (detail?.kind !== "flow-v2") throw Error("missing recorded flow");
    const first = detail.actors[0]!.nodeId;
    for (const initialActorIds of [[], [first, first], ["not-a-graph-actor"]])
      expect(
        SceneSchema.safeParse({
          ...scene,
          conceptualDetail: { ...detail, initialActorIds },
        }).success,
      ).toBe(false);
    expect(
      SceneSchema.safeParse({
        ...scene,
        conceptualDetail: {
          ...detail,
          direction: undefined,
          framing: undefined,
          initialActorIds: [first],
        },
      }).success,
    ).toBe(false);
    const selective = { ...detail, initialActorIds: [first] };
    expect(
      SceneSchema.safeParse({ ...scene, conceptualDetail: selective }).success,
    ).toBe(true);
    expect([...reachedFlowActors(selective, 0)]).toEqual([first]);
    expect(reachedFlowActors(selective, 2).size).toBe(detail.actors.length);
  });
});
