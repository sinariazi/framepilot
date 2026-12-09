import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EditorialLayoutSelection } from "@framepilot/schemas";
import {
  semanticPlan,
  semanticProfile,
  semanticReference,
  semanticSource,
} from "../../schemas/src/channel-semantic-plan.fixture.ts";
import { ChannelSemanticVisualFrame } from "./ChannelSemanticVisualFrame.tsx";
import {
  editorialObjectBounds,
  layoutEditorialRelationship,
} from "./editorial-composition-layout.ts";

const families: EditorialLayoutSelection[] = [
  { layout: "comparison", order: [1, 0] },
  { layout: "cause-effect", order: [1, 0] },
  { layout: "cause-effect", order: [2, 0, 1] },
  { layout: "cause-effect", order: [3, 1, 0, 2] },
  { layout: "feedback-loop", order: [2, 0, 1] },
  { layout: "feedback-loop", order: [3, 1, 0, 2] },
];

describe("relationship composition geometry", () => {
  for (const portrait of [false, true]) {
    const region = portrait
      ? { x: 0, y: 140, width: 675, height: 580 }
      : { x: 0, y: 100, width: 1200, height: 350 };
    for (const selection of families) {
      it(`bounds ${selection.layout} / ${selection.order.length} / portrait=${portrait}`, () => {
        const input = { region, portrait, selection };
        const result = layoutEditorialRelationship(input);
        expect(layoutEditorialRelationship(input)).toEqual(result);
        const boxes = result.placements.map(editorialObjectBounds);
        expect(boxes).toHaveLength(selection.order.length);
        for (const [i, a] of boxes.entries()) {
          expect(a.x).toBeGreaterThanOrEqual(region.x);
          expect(a.y).toBeGreaterThanOrEqual(region.y);
          expect(a.x + a.width).toBeLessThanOrEqual(region.x + region.width);
          expect(a.y + a.height).toBeLessThanOrEqual(region.y + region.height);
          for (const b of boxes.slice(i + 1))
            expect(
              a.x + a.width <= b.x ||
                b.x + b.width <= a.x ||
                a.y + a.height <= b.y ||
                b.y + b.height <= a.y,
            ).toBe(true);
        }
        const expected =
          selection.layout === "comparison"
            ? []
            : selection.order
                .slice(1)
                .map((to, i) => [selection.order[i]!, to]);
        if (selection.layout === "feedback-loop")
          expected.push([selection.order.at(-1)!, selection.order[0]!]);
        expect(result.connectors.map((edge) => [edge.from, edge.to])).toEqual(
          expected,
        );
        for (const edge of result.connectors) {
          for (let i = 0; i <= 20; i++) {
            const x = edge.x1 + ((edge.x2 - edge.x1) * i) / 20,
              y = edge.y1 + ((edge.y2 - edge.y1) * i) / 20;
            expect(
              boxes.some(
                (b) =>
                  x >= b.x &&
                  x <= b.x + b.width &&
                  y >= b.y &&
                  y <= b.y + b.height,
              ),
            ).toBe(false);
          }
        }
      });
    }
  }
});

describe("explicit relationship renderer", () => {
  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ]) {
    for (const layout of [
      "comparison",
      "cause-effect",
      "feedback-loop",
    ] as const) {
      it(`renders ${layout} at ${format.width}`, () => {
        const count = layout === "comparison" ? 2 : 3;
        const order = count === 2 ? [1, 0] : [2, 0, 1];
        const plan = {
          ...semanticPlan,
          objects: semanticPlan.objects.slice(0, count),
          cues: semanticPlan.cues.map((cue) => ({
            ...cue,
            updates: cue.updates.filter((update) => update.object < count),
            event: { kind: "none" },
          })),
        };
        const choreography = {
          version: 1,
          kind: "channel-semantic-choreography",
          cues: semanticSource.captions.map((cue) => ({
            captionId: cue.id,
            shot: "wide",
            focus: null,
          })),
        };
        const layoutTrack = {
          version: 1,
          kind: "channel-editorial-layout",
          cues: semanticSource.captions.map((cue, i) => ({
            captionId: cue.id,
            layout: i === 0 ? layout : "default",
            order: i === 0 ? order : [],
          })),
        };
        const props = {
          profile: semanticProfile,
          reference: semanticReference,
          source: semanticSource,
          plan,
          format,
          frame: 0,
          captionMode: "burned-in" as const,
          choreography,
          presentation: "editorial-v1",
        };
        const markup = renderToStaticMarkup(
          createElement(ChannelSemanticVisualFrame, { ...props, layoutTrack }),
        );
        expect(markup).toContain(`data-editorial-layout="${layout}"`);
        expect(markup).not.toContain("data-semantic-event=");
        if (layout === "comparison") {
          expect(
            markup.match(/data-editorial-comparison-panel=/g),
          ).toHaveLength(2);
          expect(markup).not.toContain("data-editorial-relationship=");
        } else {
          expect(markup).toContain('data-editorial-relationship="2:0"');
          expect(markup).toContain('data-editorial-relationship="0:1"');
          expect(markup.includes('data-editorial-relationship="1:2"')).toBe(
            layout === "feedback-loop",
          );
        }
        const later = { ...props, frame: 100 };
        expect(
          renderToStaticMarkup(
            createElement(ChannelSemanticVisualFrame, {
              ...later,
              layoutTrack,
            }),
          ),
        ).toEqual(
          renderToStaticMarkup(
            createElement(ChannelSemanticVisualFrame, later),
          ),
        );
        expect(() =>
          renderToStaticMarkup(
            createElement(ChannelSemanticVisualFrame, {
              ...props,
              presentation: undefined,
              layoutTrack,
            }),
          ),
        ).toThrow(/requires editorial presentation/);
      });
    }
  }
});
