import { describe, expect, it, vi } from "vitest";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SceneSchema,
  StoryboardSchema,
  ThemeSchema,
  FormatSchema,
  stateSequenceWindows,
} from "@framepilot/schemas";
import { DiagramVisual } from "./DiagramScene.tsx";
import {
  authoredContentViewport,
  authoredViewBox,
} from "./authored-presentation.ts";
import { connectedGeometry } from "./ConnectedMechanismVisual.tsx";
import fixture from "../../../examples/connected-mechanism-qualification.json";
import baseTheme from "../../../examples/theme.json";
vi.mock("remotion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("remotion")>();
  return {
    ...actual,
    Img: (props: ComponentProps<typeof actual.Img>) =>
      createElement("img", props),
  };
});
const board = () => ({
  schemaVersion: 1,
  title: "Connected mechanisms",
  themeId: baseTheme.id,
  format: { width: 1080, height: 1920, fps: 30 },
  scenes: structuredClone(fixture.scenes),
});
const valid = (i: number) => {
  const scene = SceneSchema.parse(fixture.scenes[i]);
  if (
    scene.type !== "diagram" ||
    scene.conceptualDetail?.kind !== "state-sequence-v1" ||
    !scene.conceptualDetail.mechanism
  )
    throw Error();
  return scene;
};
describe("connected illustrative mechanisms", () => {
  it("validates exact topology, bounded occupancy and continuation", () => {
    expect(StoryboardSchema.safeParse(board()).success).toBe(true);
    for (const mutate of [
      (b: ReturnType<typeof board>) => {
        b.scenes[0]!.conceptualDetail.mechanism.links[0]!.to = "wrong";
      },
      (b: ReturnType<typeof board>) => {
        b.scenes[0]!.conceptualDetail.mechanism.occupancy[0]!.used[0] = 5;
      },
      (b: ReturnType<typeof board>) => {
        b.scenes[0]!.conceptualDetail.mechanism.links[0]!.phases[0]!.packets = 1;
      },
      (b: ReturnType<typeof board>) => {
        Object.assign(b.scenes[1]!.conceptualDetail.mechanism.links[0]!, {
          openingMode: "blocked",
        });
      },
      (b: ReturnType<typeof board>) => {
        Object.assign(b.scenes[1]!.conceptualDetail.mechanism.occupancy[0]!, {
          openingUsed: 2,
        });
      },
      (b: ReturnType<typeof board>) => {
        b.scenes[3]!.conceptualDetail.mechanism.links[1]!.phases[1]!.packets = 2;
      },
      (b: ReturnType<typeof board>) => {
        b.scenes[0]!.conceptualDetail.mechanism.links[0]!.phases.pop();
      },
    ]) {
      const b = board();
      mutate(b);
      expect(StoryboardSchema.safeParse(b).success).toBe(false);
    }
    const scene = valid(0);
    expect(
      SceneSchema.safeParse({ ...scene, actorArtwork: undefined }).success,
    ).toBe(false);
  });
  it("rejects unknown / missing phase focus and layout cuts", () => {
    for (const focus of [
      ["ghost", null, null],
      [null, null],
      ["broker", null, null, null],
    ]) {
      const b = board();
      Object.assign(b.scenes[0]!.conceptualDetail.mechanism, {
        composition: { version: 1, layout: "open", focus },
      });
      expect(StoryboardSchema.safeParse(b).success).toBe(false);
    }
    const b = board();
    Object.assign(b.scenes[0]!.conceptualDetail.mechanism, {
      composition: {
        version: 1,
        layout: "open",
        focus: [null, "consumer", null],
      },
    });
    expect(StoryboardSchema.safeParse(b).success).toBe(false);
    Object.assign(b.scenes[1]!.conceptualDetail.mechanism, {
      composition: { version: 1, layout: "open", focus: [null, "consumer"] },
    });
    expect(StoryboardSchema.safeParse(b).success).toBe(true);
  });
  for (const openComposition of [false, true])
    for (const portrait of [false, true])
      for (const dark of [false, true]) {
        it(
          "renders measured links and stable cards: " +
            portrait +
            "/" +
            dark +
            "/" +
            openComposition,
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
            const render = (
              i: number,
              frame: number,
              blockedPacket = false,
            ) => {
              const scene = valid(i);
              const detail = scene.conceptualDetail!;
              if (detail.kind !== "state-sequence-v1") throw Error();
              if (openComposition) {
                detail.mechanism!.composition = {
                  version: 1,
                  layout: "open",
                  focus: detail.steps.map((_, phase) =>
                    phase === 1 ? detail.rows[1]!.nodeId : null,
                  ),
                };
              }
              if (blockedPacket) {
                detail.mechanism!.links[0]!.phases[1]!.packets = 0;
                detail.mechanism!.links[1]!.phases[1]!.packets = 1;
              }
              const captions = scene.narration
                .split(/(?<=[.!?])\s+/)
                .map((text, j) => ({
                  id: "cue-" + j,
                  text,
                  startMs: 500 + j * 2500,
                  endMs: 500 + (j + 1) * 2500,
                }));
              const durationInFrames = captions.length * 75 + 15;
              const windows = stateSequenceWindows(
                detail,
                captions,
                30,
                durationInFrames,
              );
              return {
                windows,
                html: renderToStaticMarkup(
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
            };
            const queue = render(0, 0);
            expect(queue.html).toContain('data-connected-mechanism="v1"');
            expect(queue.html).not.toContain("data-mechanism-packet=");
            const q = queue.windows[1]!;
            const middle = render(
              0,
              q.startFrame + Math.floor((q.endFrame - q.startFrame) / 2),
            ).html;
            expect(middle).toContain("data-mechanism-packet=");
            expect(middle).toContain('data-used="0"');
            if (openComposition) {
              expect(queue.html).toContain('data-mechanism-composition="open"');
              expect(queue.html).not.toContain('data-composition-focus="true"');
              expect(middle).toContain('data-composition-focus="true"');
              const sizes = [
                ...middle.matchAll(/data-artwork-scale="([^"]+)"/g),
              ].map((m) => Number(m[1]));
              expect(sizes).toHaveLength(2);
              expect(sizes[1]).toBeGreaterThan(sizes[0]!);
              expect(sizes[1]).toBeLessThan(1.45);
              expect(middle).not.toContain('stroke-opacity="0.65"');
            } else {
              expect(middle).not.toContain("data-artwork-scale=");
            }
            const open = render(2, 0);
            const gate = open.windows[1]!;
            const blocked = render(
              2,
              gate.startFrame +
                Math.floor((gate.endFrame - gate.startFrame) / 2),
              true,
            ).html;
            expect(blocked).toContain('data-gate="blocked"');
            const positions = Array.from(
              blocked.matchAll(/data-packet-position="(\d+)"/g),
              (m) => Number(m[1]),
            );
            expect(positions).toHaveLength(1);
            const { w, h } = authoredViewBox(
              format,
              authoredContentViewport(valid(2), format),
            );
            const g = connectedGeometry(w, h, 3);
            const blockedLength = openComposition
              ? Number(
                  blocked.match(
                    /data-link-mode="blocked" data-link-length="([^"]+)"/,
                  )?.[1],
                )
              : g.gap;
            expect(blockedLength).toBeGreaterThan(0);
            expect(positions[0]).toBeLessThan(blockedLength / 2);
            const end = render(2, 239).html;
            const next = render(3, 0).html;
            const cards = (s: string) =>
              s.match(
                /data-board-actor="[^"]+" data-board-x="[^"]+" data-board-y="[^"]+"/g,
              );
            expect(cards(end)).toEqual(cards(next));
            expect(next).toContain('data-gate="blocked"');
            expect(next).not.toContain('data-gate="trial"');
            const half = render(3, 0).windows[1]!;
            const trial = render(
              3,
              half.startFrame +
                Math.floor((half.endFrame - half.startFrame) / 2),
            ).html;
            expect(trial).toContain('data-gate="trial"');
            expect(trial).toContain("data-mechanism-packet=");
            expect(
              g.cards.every(
                (c) => c.h >= 150 && c.w >= 220 && c.y + c.h <= h - 119,
              ),
            ).toBe(true);
          },
        );
      }
});
