import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  compileChannelSemanticPlanV1,
  compileChannelSemanticChoreographyV1,
  compileChannelEditorialLayoutV1,
  type VisualPlanningSourceV1,
} from "@framepilot/schemas";
import {
  editorialBenchmarkVideos,
  compileBenchmarkScene,
} from "../../../apps/worker/src/channel-editorial-benchmark-fixtures.ts";
import { ChannelSemanticVisualFrame } from "./ChannelSemanticVisualFrame.tsx";
import {
  editorialTracePoint,
  layoutEditorialRelationship,
  editorialObjectBounds,
} from "./editorial-composition-layout.ts";

function input(v: number, s: number) {
  const video = editorialBenchmarkVideos[v]!,
    scene = video.scenes[s]!;
  const source: VisualPlanningSourceV1 = {
    version: 1,
    revisionId: "motion-test",
    sceneId: scene.id,
    audioAssetId: "fixture",
    audioSha256: "a".repeat(64),
    audioDurationMs: scene.cues.length * 3000,
    fps: 30,
    durationInFrames: scene.cues.length * 90,
    captions: scene.cues.map(({ id, text }, i) => ({
      id,
      text,
      startMs: i * 3000,
      endMs: (i + 1) * 3000,
    })),
  };
  return compileBenchmarkScene(video, scene, source);
}
describe("opt-in editorial action correction", () => {
  for (const portrait of [false, true]) {
    const format = portrait
      ? { width: 1080, height: 1920, fps: 30 }
      : { width: 1920, height: 1080, fps: 30 };
    it(
      "keeps stable pair positions and reverses only the authored edge " +
        portrait,
      () => {
        const region = portrait
          ? { x: 0, y: 140, width: 675, height: 580 }
          : { x: 0, y: 100, width: 1200, height: 350 };
        const first = layoutEditorialRelationship({
          region,
          portrait,
          selection: {
            layout: "cause-effect",
            order: [0, 1],
            stablePair: true,
            trace: true,
          },
        });
        const reverse = layoutEditorialRelationship({
          region,
          portrait,
          selection: {
            layout: "cause-effect",
            order: [1, 0],
            stablePair: true,
            trace: true,
          },
        });
        expect(first.placements).toEqual(reverse.placements);
        expect(first.connectors[0]?.from).toBe(0);
        expect(reverse.connectors[0]?.from).toBe(1);
        expect(first.connectors[0]?.x1).toBeCloseTo(reverse.connectors[0]!.x2);
        expect(first.connectors[0]?.y1).toBeCloseTo(reverse.connectors[0]!.y2);
        const props = input(0, 0);
        const render = (frame: number) =>
          renderToStaticMarkup(
            createElement(ChannelSemanticVisualFrame, {
              ...props,
              format,
              frame,
              captionMode: "burned-in",
            }),
          );
        const request = render(190),
          response = render(280);
        const anchors = (markup: string) =>
          [
            ...markup.matchAll(
              /data-editorial-anchor-x="([^"]+)" data-editorial-anchor-y="([^"]+)"/g,
            ),
          ].map((m) => m.slice(1));
        expect(anchors(request)).toHaveLength(2);
        expect(anchors(request)).toEqual(anchors(response));
        expect(request).toContain('data-editorial-relationship="0:1"');
        expect(response).toContain('data-editorial-relationship="1:0"');
        expect(request).toContain('data-editorial-trace="0"');
        expect(render(190)).toEqual(request);
      },
    );
    it(
      "moves trace only along authored edges outside object envelopes " +
        portrait,
      () => {
        const region = portrait
          ? { x: 0, y: 140, width: 675, height: 580 }
          : { x: 0, y: 100, width: 1200, height: 350 };
        const r = layoutEditorialRelationship({
          region,
          portrait,
          selection: { layout: "feedback-loop", order: [0, 1, 2], trace: true },
        });
        const boxes = r.placements.map(editorialObjectBounds);
        for (let i = 0; i <= 100; i++) {
          const point = editorialTracePoint(r.connectors, i / 100);
          expect(
            boxes.some(
              (b) =>
                point.x >= b.x &&
                point.x <= b.x + b.width &&
                point.y >= b.y &&
                point.y <= b.y + b.height,
            ),
          ).toBe(false);
        }
        expect(editorialTracePoint(r.connectors, 0).index).toBe(0);
        expect(editorialTracePoint(r.connectors, 1).index).toBe(2);
        expect(() => editorialTracePoint(r.connectors, NaN)).toThrow();
      },
    );
    it(
      "uses explicit desk props and moves the hand toward distraction or work " +
        portrait,
      () => {
        const props = input(1, 0);
        const render = (frame: number) =>
          renderToStaticMarkup(
            createElement(ChannelSemanticVisualFrame, {
              ...props,
              format,
              frame,
              captionMode: "burned-in",
            }),
          );
        const first = render(180),
          later = render(210),
          work = render(480);
        expect(first).toContain('data-editorial-desk-action="phone"');
        expect(later).toContain('data-editorial-desk-prop="phone"');
        expect(later).toContain('data-editorial-desk-prop="laptop"');
        expect(work).toContain('data-editorial-desk-action="work"');
        const hand = (s: string) =>
          Number(s.match(/data-editorial-hand-x="([^"]+)"/)?.[1]);
        expect(hand(later)).toBeGreaterThan(hand(first));
        expect(hand(work)).toBeLessThan(hand(first));
        expect(render(210)).toEqual(later);
        const relation = input(1, 1);
        const markup = renderToStaticMarkup(
          createElement(ChannelSemanticVisualFrame, {
            ...relation,
            format,
            frame: 190,
            captionMode: "burned-in",
          }),
        );
        expect(markup).toContain('data-expression="sad"');
        expect(markup).toContain("data-editorial-trace=");
      },
    );
  }
  it("expands a panoramic loop without crossing the third actor or changing portrait", () => {
    const region = { x: 0, y: 82, width: 1200, height: 330 };
    const selection = {
      layout: "feedback-loop",
      order: [0, 1, 2],
      trace: true,
    } as const;
    const legacy = { ...selection, order: [...selection.order] };
    const spacious = { ...legacy, spaciousLoop: true as const };
    const normal = layoutEditorialRelationship({
      region,
      portrait: false,
      selection: legacy,
    });
    const wide = layoutEditorialRelationship({
      region,
      portrait: false,
      selection: spacious,
    });
    expect(wide.placements[0]!.scale).toBeGreaterThan(
      normal.placements[0]!.scale * 1.5,
    );
    expect(wide.connectors.map(({ from, to }) => [from, to])).toEqual([
      [0, 1],
      [1, 2],
      [2, 0],
    ]);
    for (const { x, y, width, height } of wide.placements.map(
      editorialObjectBounds,
    )) {
      expect(x).toBeGreaterThan(region.x);
      expect(x + width).toBeLessThan(region.x + region.width);
      expect(y).toBeGreaterThan(region.y);
      expect(y + height).toBeLessThan(region.y + region.height);
      for (let i = 0; i <= 100; i++) {
        const point = editorialTracePoint(wide.connectors, i / 100);
        expect(
          point.x >= x &&
            point.x <= x + width &&
            point.y >= y &&
            point.y <= y + height,
        ).toBe(false);
      }
    }
    expect(
      layoutEditorialRelationship({
        region,
        portrait: true,
        selection: spacious,
      }),
    ).toEqual(
      layoutEditorialRelationship({
        region,
        portrait: true,
        selection: legacy,
      }),
    );
  });

  it("rejects unbound motion, invalid pair and unrelated character actions", () => {
    const props = input(0, 0);
    const compiled = compileChannelSemanticPlanV1(
      props.profile,
      props.reference,
      props.source,
      props.plan,
    );
    const motion = compileChannelSemanticChoreographyV1(
      compiled,
      props.choreography,
    );
    const cue = props.layoutTrack.cues[0]!;
    for (const invalid of [
      { ...cue, trace: true },
      { ...cue, stablePair: true },
      { ...cue, deskAction: "phone" },
      {
        ...cue,
        personAppearance: {
          kind: "person",
          expression: "sad",
          pose: "thinking",
        },
      },
    ]) {
      expect(() =>
        compileChannelEditorialLayoutV1(compiled, motion, {
          ...props.layoutTrack,
          cues: [invalid, ...props.layoutTrack.cues.slice(1)],
        }),
      ).toThrow();
    }
  });
});
