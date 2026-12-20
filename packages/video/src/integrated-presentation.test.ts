import { describe, expect, it, vi } from "vitest";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SceneSchema,
  FormatSchema,
  ThemeSchema,
  comparisonWindows,
} from "@framepilot/schemas";
import { compactInstructionalGeometry } from "./InstructionalPanel.tsx";
import { AuthoredComparisonVisual } from "./AuthoredComparisonVisual.tsx";
import {
  authoredContentViewport,
  authoredViewBox,
} from "./authored-presentation.ts";
import {
  integratedLayout,
  integratedTransferPoint,
} from "./IntegratedInstructionalVisual.tsx";
import fixture from "../../../examples/integrated-artwork-qualification.json";
import themeInput from "../../../examples/theme.json";
vi.mock("remotion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("remotion")>();
  return {
    ...actual,
    Img: (props: ComponentProps<typeof actual.Img>) =>
      createElement("img", props),
  };
});
describe("integrated instructional presentation", () => {
  it("adapts short code without overflowing max-length code or stretching the panel", () => {
    for (const [w, h] of [
      [900, 1320],
      [1600, 760],
    ] as const) {
      const r = integratedLayout(w, h).evidence;
      const short = compactInstructionalGeometry(r.width, r.height, 3, 14);
      const long = compactInstructionalGeometry(r.width, r.height, 6, 34);
      expect(short.fontSize).toBeGreaterThan(long.fontSize);
      expect(short.boxHeight).toBeLessThan(r.height);
      expect(long.boxHeight).toBeLessThanOrEqual(r.height);
      expect(long.fontSize * 0.68 * 34 + 100).toBeLessThanOrEqual(
        r.width + 0.001,
      );
      expect(long.fontSize * (360 / w)).toBeGreaterThan(7);
    }
  });
  it("rejects stale focus, fabricated routes, and focus on legacy presentations", () => {
    const base = fixture.scenes[0]!;
    const wrong = structuredClone(base);
    wrong.conceptualDetail.phases[0]!.focus.actorId = "unknown";
    expect(SceneSchema.safeParse(wrong).success).toBe(false);
    const reversed = structuredClone(base);
    const f = reversed.conceptualDetail.phases[1]!.focus;
    f.transfer = { from: "cache-copy", to: "database" };
    f.actorId = "database";
    expect(SceneSchema.safeParse(reversed).success).toBe(false);
    expect(
      SceneSchema.safeParse({ ...base, actorArtwork: undefined }).success,
    ).toBe(false);
    expect(
      SceneSchema.safeParse({
        ...base,
        conceptualDetail: {
          ...base.conceptualDetail,
          presentation: "instructional-v1",
        },
      }).success,
    ).toBe(false);
  });
  it("rejects open focus framing on other comparison presentations", () => {
    const raw = structuredClone(fixture.scenes[0]!);
    Object.assign(raw.conceptualDetail, { framing: "open-focus-v1" });
    expect(SceneSchema.safeParse(raw).success).toBe(true);
    Object.assign(raw.conceptualDetail, { presentation: "instructional-v1" });
    expect(SceneSchema.safeParse(raw).success).toBe(false);
  });
  for (const compact of [false, true])
    for (const raw of fixture.scenes)
      for (const portrait of [false, true])
        for (const dark of [false, true])
          it(`renders connected actor/code phases without reaching future evidence: ${raw.id}/${portrait}/${dark}/${compact}`, () => {
            const scene = SceneSchema.parse(raw);
            if (
              scene.type !== "diagram" ||
              scene.conceptualDetail?.kind !== "comparison-v2" ||
              !("objectVersion" in scene.props)
            )
              throw Error();
            const diagram = scene.props,
              detail = scene.conceptualDetail;
            if (compact) detail.framing = "open-focus-v1";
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
            const layout = integratedLayout(w, h);
            expect(
              layout.evidence.x + layout.evidence.width,
            ).toBeLessThanOrEqual(w);
            expect(layout.evidence.y + layout.evidence.height).toBeLessThan(h);
            expect(
              portrait
                ? layout.graph.y + layout.graph.height <= layout.evidence.y
                : layout.graph.x + layout.graph.width <= layout.evidence.x,
            ).toBe(true);
            const p = integratedTransferPoint(layout.start, layout.end, 0),
              q = integratedTransferPoint(layout.start, layout.end, 1);
            expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(30);
            for (let i = 0; i <= 100; i++) {
              const n = integratedTransferPoint(
                layout.start,
                layout.end,
                i / 100,
              );
              for (const r of layout.actors)
                expect(
                  n.x + 13 <= r.x ||
                    n.x - 13 >= r.x + r.width ||
                    n.y + 13 <= r.y ||
                    n.y - 13 >= r.y + r.height,
                ).toBe(true);
            }
            const captions = scene.narration
              .split(/(?<=[.!?])\s+/)
              .map((text, i) => ({
                id: "cue-" + i,
                text,
                startMs: i * 2500,
                endMs: (i + 1) * 2500,
              }));
            const windows = comparisonWindows(detail, captions, 30, 225);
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
            const draft = renderToStaticMarkup(
              createElement(AuthoredComparisonVisual, {
                diagram,
                detail,
                actorArtwork: scene.actorArtwork,
                theme,
                format,
                frame: 0,
                contentViewport: viewport,
              }),
            );
            expect(draft).not.toContain("data-code-line");
            if (compact) {
              expect(draft).toContain(
                'data-integrated-framing="open-focus-v1"',
              );
              const mid = render(
                windows[1]!.startFrame +
                  Math.floor(
                    (windows[1]!.endFrame - windows[1]!.startFrame) / 2,
                  ),
              );
              const scales = [
                ...mid.matchAll(/data-integrated-art-scale="([^"]+)"/g),
              ].map((m) => Number(m[1]));
              expect(scales).toHaveLength(2);
              expect(Math.max(...scales)).toBeGreaterThan(1.05);
              expect(Math.min(...scales)).toBe(1);
              expect(mid).toContain('data-evidence-highlight="true"');
            } else expect(draft).not.toContain("data-integrated-art-scale");

            const first = render(windows[0]!.startFrame),
              second = render(windows[1]!.startFrame),
              third = render(windows[2]!.startFrame);
            expect(first).toContain('data-code-line="1"');
            expect(first).not.toContain('data-code-line="2"');
            expect(second).toContain('data-code-line="3"');
            expect(second).toContain('data-evidence-highlight="true"');
            expect(third).toContain('data-instructional-panel="statement"');
            expect(third).not.toContain("data-code-line");
            const idx = detail.phases.findIndex((p) => p.focus?.transfer);
            const active = windows[idx]!;
            const start = render(active.startFrame),
              end = render(active.endFrame - 1);
            const token = (s: string) =>
              s
                .match(
                  /<circle data-integrated-transfer="[^"]+" cx="([^"]+)" cy="([^"]+)"/,
                )
                ?.slice(1);
            expect(token(start)).toBeDefined();
            expect(token(start)).not.toEqual(token(end));
            expect(render(windows[2]!.startFrame)).not.toContain(
              "data-integrated-transfer",
            );
          });
});
