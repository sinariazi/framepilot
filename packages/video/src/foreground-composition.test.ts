import { describe, expect, it, vi } from "vitest";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SceneSchema,
  FormatSchema,
  ThemeSchema,
  flowWindows,
  comparisonWindows,
  stateSequenceWindows,
  routedFlowLayoutInput,
  ObjectDiagramPropsSchema,
} from "@framepilot/schemas";
import { DiagramVisual } from "./DiagramScene.tsx";
import {
  authoredContentViewport,
  authoredViewBox,
} from "./authored-presentation.ts";
import {
  foregroundFlowActor,
  foregroundInventorySize,
  foregroundInventorySlot,
} from "./foreground-composition.ts";
import {
  layoutObjectDiagram,
  diagramRectContains,
} from "./object-diagram-layout.ts";
import {
  composedRoutePoint,
  composedRouteTileSize,
} from "./AuthoredRoutedFlowVisual.tsx";
import { flowFrame } from "./AuthoredFlowVisual.tsx";
import { integratedLayout } from "./IntegratedInstructionalVisual.tsx";
import fixture from "../../../examples/persistent-artwork-qualification.json";
import cache from "../../../content/systems-of-tomorrow/cache-stale-data-short/storyboard.json";
import integrated from "../../../examples/integrated-artwork-qualification.json";
import connected from "../../../examples/connected-mechanism-qualification.json";
import themeInput from "../../../examples/theme.json";
vi.mock("remotion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("remotion")>();
  return {
    ...actual,
    Img: (props: ComponentProps<typeof actual.Img>) =>
      createElement("img", props),
  };
});
const formats = [
  { width: 1080, height: 1920, fps: 30 },
  { width: 1920, height: 1080, fps: 30 },
];
const rawFlows = [fixture.scenes[0]!, cache.authoredStoryboard.scenes[1]!];
const foreground = (raw: unknown) => {
  const scene = SceneSchema.parse(raw);
  if (scene.type !== "diagram" || scene.conceptualDetail?.kind !== "flow-v2")
    throw Error("not flow");
  scene.conceptualDetail.direction = "guided-v1";
  scene.conceptualDetail.framing = "foreground-v1";
  return scene;
};
function box(x: number, y: number, size: number) {
  return { x: x - size / 2, y: y - size / 2, width: size, height: size };
}
function markup(
  scene: ReturnType<typeof SceneSchema.parse>,
  portrait: boolean,
  dark: boolean,
) {
  const format = FormatSchema.parse(formats[portrait ? 0 : 1]);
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
  const captions = scene.narration.split(/(?<=[.!?])\s+/).map((text, i) => ({
    id: "cue-" + i,
    text,
    startMs: i * 2500,
    endMs: (i + 1) * 2500,
  }));
  const durationInFrames = captions.length * 75;
  if (scene.type !== "diagram") throw Error();
  const d = scene.conceptualDetail;
  if (!d) throw Error();
  const windows =
    d.kind === "flow-v2"
      ? flowWindows(d, captions, 30, durationInFrames)
      : d.kind === "comparison-v2"
        ? comparisonWindows(d, captions, 30, durationInFrames)
        : d.kind === "state-sequence-v1"
          ? stateSequenceWindows(d, captions, 30, durationInFrames)
          : [];
  return {
    windows,
    durationInFrames,
    render: (frame: number) =>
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
      ),
  };
}
describe("foreground composition", () => {
  it("rejects framing outside guided pinned flow and integrated presentations", () => {
    const s = foreground(rawFlows[0]);
    expect(
      SceneSchema.safeParse({ ...s, actorArtwork: undefined }).success,
    ).toBe(false);
    expect(
      SceneSchema.safeParse({
        ...s,
        conceptualDetail: { ...s.conceptualDetail, direction: undefined },
      }).success,
    ).toBe(false);
    const raw = structuredClone(integrated.scenes[0]!);
    expect(
      SceneSchema.safeParse({
        ...raw,
        conceptualDetail: {
          ...raw.conceptualDetail,
          framing: "foreground-v1",
          presentation: "instructional-v1",
        },
      }).success,
    ).toBe(false);
  });
  for (const raw of rawFlows)
    for (const portrait of [true, false])
      for (const dark of [true, false])
        it(
          "reserves artwork and six inventory slots, preserves measured actor reveal and settled tokens " +
            raw.id +
            "/" +
            portrait +
            "/" +
            dark,
          () => {
            const s = foreground(raw);
            const detail = s.conceptualDetail;
            if (detail?.kind !== "flow-v2") throw Error();
            const f = FormatSchema.parse(formats[portrait ? 0 : 1]);
            const layout = layoutObjectDiagram(
              routedFlowLayoutInput(
                detail,
                ObjectDiagramPropsSchema.parse(s.props),
              ),
              f,
              "authored-directed",
            );
            for (const node of layout.nodes) {
              const r = node.rect,
                g = foregroundFlowActor(r, portrait);
              expect(
                diagramRectContains(r, box(g.artX, g.artY, g.artSize * 1.12)),
              ).toBe(true);
              if (portrait)
                expect(g.artSize).toBeGreaterThan(
                  Math.min(r.height * 0.42, r.width * 0.32) * 1.5,
                );
              const size = foregroundInventorySize(g.inventory);
              for (let i = 0; i < 6; i++) {
                const pt = foregroundInventorySlot(g.inventory, i);
                expect(
                  diagramRectContains(g.inventory, box(pt.x, pt.y, size)),
                ).toBe(true);
              }
            }
            const parsed = SceneSchema.parse(s);
            const { render, windows, durationInFrames } = markup(
              parsed,
              portrait,
              dark,
            );
            const desired = Math.min(
              54,
              ...layout.nodes.map((n) =>
                foregroundInventorySize(
                  foregroundFlowActor(n.rect, portrait).inventory,
                ),
              ),
            );
            for (let frame = 0; frame < durationInFrames; frame++) {
              for (const move of flowFrame(detail, windows, frame).movements) {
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
                for (const r of [
                  ...layout.nodes.map((n) => n.rect),
                  ...layout.groups.map((g) => g.header),
                ]) {
                  expect(
                    Math.max(
                      r.x - point.x,
                      point.x - r.x - r.width,
                      r.y - point.y,
                      point.y - r.y - r.height,
                    ),
                  ).toBeGreaterThanOrEqual(size / 2);
                }
              }
            }
            const first = render(windows[0]!.startFrame),
              last = render(durationInFrames - 1);
            expect(first).toContain('data-flow-framing="foreground-v1"');
            for (const t of detail.tokens.filter(
              (t) => (t.introducedInPhase ?? 0) > 1,
            ))
              expect(first).not.toContain('data-flow-token="' + t.id + '"');
            for (const t of detail.tokens)
              expect(last).toContain('data-flow-token="' + t.id + '"');
            delete detail.framing;
            expect(
              markup(SceneSchema.parse(s), portrait, dark).render(0),
            ).not.toContain("data-flow-framing=");
          },
        );
  for (const portrait of [true, false])
    for (const dark of [true, false])
      it(
        "integrated foreground keeps stable graph and compact code " +
          portrait +
          "/" +
          dark,
        () => {
          const raw = structuredClone(integrated.scenes[0]!);
          const s = SceneSchema.parse({
            ...raw,
            conceptualDetail: {
              ...raw.conceptualDetail,
              framing: "foreground-v1",
            },
          });
          const f = FormatSchema.parse(formats[portrait ? 0 : 1]),
            { w, h } = authoredViewBox(f, authoredContentViewport(s, f));
          const r = integratedLayout(w, h, true);
          const prev = integratedLayout(w, h);
          expect(r.actors[0].height).toBeGreaterThanOrEqual(
            prev.actors[0].height,
          );
          expect(r.evidence.height).toBeGreaterThan(0);
          const { render, durationInFrames } = markup(s, portrait, dark);
          expect(render(0)).toContain(
            'data-integrated-framing="foreground-v1"',
          );
          expect(render(durationInFrames - 1)).toContain(
            'data-integrated-framing="foreground-v1"',
          );
        },
      );
});

describe("action-only motion", () => {
  for (const portrait of [true, false]) {
    it(
      "locks guided flow camera for two unrelated examples while tokens move " +
        portrait,
      () => {
        for (const raw of rawFlows) {
          const s = foreground(raw);
          if (s.conceptualDetail?.kind !== "flow-v2") throw Error();
          s.conceptualDetail.motion = "action-only-v1";
          const { render, windows } = markup(
            SceneSchema.parse(s),
            portrait,
            true,
          );
          const first = windows[0]!;
          const frames = [
            first.startFrame,
            Math.floor((first.startFrame + first.endFrame) / 2),
            first.endFrame - 1,
          ];
          const svg = frames.map(render);
          const viewboxes = svg.map((x) =>
            [...x.matchAll(/viewBox="([^"]+)"/g)].map((m) => m[1]),
          );
          expect(viewboxes[0]).toEqual(viewboxes[1]);
          expect(viewboxes[0]).toEqual(viewboxes[2]);
          expect(svg[0]).not.toEqual(svg[1]);
          delete s.conceptualDetail.motion;
          const legacy = markup(SceneSchema.parse(s), portrait, true).render;
          expect(
            [...legacy(frames[0]!).matchAll(/viewBox="([^"]+)"/g)].map(
              (m) => m[1],
            ),
          ).not.toEqual(
            [...legacy(frames[1]!).matchAll(/viewBox="([^"]+)"/g)].map(
              (m) => m[1],
            ),
          );
        }
      },
    );
    it(
      "keeps integrated actor scale fixed across measured phases " + portrait,
      () => {
        const raw = structuredClone(integrated.scenes[0]!);
        const s = SceneSchema.parse({
          ...raw,
          conceptualDetail: {
            ...raw.conceptualDetail,
            framing: "foreground-v1",
            motion: "action-only-v1",
          },
        });
        const { render, windows } = markup(s, portrait, true);
        for (const window of windows) {
          const x = render(
            Math.floor((window.startFrame + window.endFrame) / 2),
          );
          const scales = [
            ...x.matchAll(/data-integrated-art-scale="([^"]+)"/g),
          ].map((m) => m[1]);
          expect(scales).toEqual(["1.00000", "1.00000"]);
        }
      },
    );
    it(
      "locks the connected camera without discarding the measured state " +
        portrait,
      () => {
        const raw = structuredClone(connected.scenes[0]!);
        const d = raw.conceptualDetail;
        const focus = d.steps.map(() => d.rows[0]!.nodeId);
        const camera = d.steps.map(() => null);
        const detail = {
          ...d,
          motion: "action-only-v1",
          mechanism: {
            ...d.mechanism,
            composition: { version: 1, layout: "adaptive-open", focus, camera },
          },
        };
        const s = SceneSchema.parse({ ...raw, conceptualDetail: detail });
        const { render, windows } = markup(s, portrait, true);
        for (const window of windows) {
          const x = render(
            Math.floor((window.startFrame + window.endFrame) / 2),
          );
          expect(x).toContain('data-camera-scale="1.00000"');
        }
        expect(
          SceneSchema.safeParse({
            ...raw,
            conceptualDetail: {
              ...detail,
              mechanism: {
                ...detail.mechanism,
                composition: {
                  ...detail.mechanism.composition,
                  camera: d.steps.map(() => [d.rows[0]!.nodeId]),
                },
              },
            },
          }).success,
        ).toBe(false);
      },
    );
  }
});
