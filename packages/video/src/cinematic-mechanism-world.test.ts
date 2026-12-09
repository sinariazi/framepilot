import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ChannelProfileV1Schema,
  compileChannelSemanticPlanV1,
  type VideoFormat,
} from "@framepilot/schemas";
import systems from "../../../examples/channel-systems-of-tomorrow-cinematic.json" with { type: "json" };
import authored from "../../../examples/qualification/fp060-mechanism-fixture.json" with { type: "json" };
import {
  CinematicMechanismWorld,
  cinematicMechanismFrame,
  cinematicMechanismLayout,
  cinematicMechanismRoute,
} from "./CinematicMechanismWorld.tsx";

function fixture() {
  const profile = ChannelProfileV1Schema.parse(systems);
  const reference = {
    presetId: profile.theme.id,
    presetVersion: profile.revision,
  };
  return compileChannelSemanticPlanV1(
    profile,
    reference,
    authored.source,
    authored.plan,
  );
}

describe("private persistent cinematic mechanism", () => {
  it.each([false, true])(
    "preserves actor positions and directed event clocks (portrait: %s)",
    (portrait) => {
      const compiled = fixture();
      const before = JSON.stringify({
        plan: compiled.plan,
        source: compiled.source,
      });
      const format: VideoFormat = portrait
        ? { width: 1080, height: 1920, fps: 30 }
        : { width: 1920, height: 1080, fps: 30 };
      const layout = cinematicMechanismLayout(compiled, portrait);
      const render = (frame: number) =>
        renderToStaticMarkup(
          createElement(CinematicMechanismWorld, {
            composition: compiled,
            format,
            frame,
            burnedIn: true,
          }),
        );
      for (let frame = 0; frame < compiled.source.durationInFrames; frame++) {
        const current = cinematicMechanismFrame(compiled, frame, portrait);
        expect(current.positions).toEqual(layout.positions);
        const { x, y, zoom } = current.camera;
        expect([x, y, zoom].every(Number.isFinite)).toBe(true);
        expect(zoom).toBeGreaterThanOrEqual(1);
        expect(zoom).toBeLessThanOrEqual(1.43);
        if (current.state.event) {
          const { from, to } = current.state.event;
          for (const [px, py] of cinematicMechanismRoute(
            layout.positions,
            from,
            to,
            portrait,
          )) {
            expect((px - x) * zoom + layout.width / 2).toBeGreaterThanOrEqual(
              0,
            );
            expect((px - x) * zoom + layout.width / 2).toBeLessThanOrEqual(
              layout.width,
            );
            expect((py - y) * zoom + layout.height / 2).toBeGreaterThanOrEqual(
              0,
            );
            expect((py - y) * zoom + layout.height / 2).toBeLessThanOrEqual(
              layout.height,
            );
          }
        }
      }
      for (let from = 0; from < layout.positions.length; from++) {
        for (let to = from + 1; to < layout.positions.length; to++) {
          const path = cinematicMechanismRoute(
            layout.positions,
            from,
            to,
            portrait,
          );
          expect(
            cinematicMechanismRoute(layout.positions, to, from, portrait),
          ).toEqual([...path].reverse());
          expect(
            path.every(
              (p, i) =>
                i === 0 || p[0] !== path[i - 1]![0] || p[1] !== path[i - 1]![1],
            ),
          ).toBe(true);
        }
      }
      const overview = render(0);
      expect(overview).toContain('data-system-unit="controller"');
      expect(overview).toContain('data-system-unit="tool"');
      expect(overview).toContain('data-system-unit="external-server"');
      expect(overview).toContain('data-system-unit="memory"');
      expect(render(110)).toContain('data-cinematic-mechanism-shot="focus"');
      expect(render(210)).toContain('data-cinematic-mechanism-transfer="0:1"');
      const forwarded = render(300);
      expect(forwarded).toContain('data-cinematic-mechanism-transfer="1:2"');
      expect(
        cinematicMechanismFrame(compiled, 375, portrait).state.progress,
      ).toBe(1);
      expect(render(500)).toContain('data-cinematic-mechanism-loss="true"');
      expect(render(500)).not.toContain("data-cinematic-mechanism-packet");
      expect(render(560)).not.toContain("data-cinematic-mechanism-packet");
      expect(render(560)).toContain('data-event-kind="expected"');
      expect(render(650)).not.toContain("data-cinematic-mechanism-transfer");
      expect(render(300)).toBe(forwarded);
      expect(
        [overview, forwarded, render(500), render(650)].join(""),
      ).not.toMatch(/NaN|Infinity/);
      expect(
        JSON.stringify({ plan: compiled.plan, source: compiled.source }),
      ).toBe(before);
    },
  );
});
