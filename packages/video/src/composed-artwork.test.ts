import { describe, expect, it, vi } from "vitest";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SceneSchema, ThemeSchema, FormatSchema } from "@framepilot/schemas";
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
    it(
      "draws pinned actors, moves tokens and changes evidence in " +
        (portrait ? "portrait" : "landscape"),
      () => {
        const format = FormatSchema.parse({
          width: portrait ? 1080 : 1920,
          height: portrait ? 1920 : 1080,
          fps: 30,
        });
        const theme = ThemeSchema.parse(
          portrait
            ? baseTheme
            : {
                ...baseTheme,
                background: "#111e2c",
                foreground: "#e9f4f8",
                accent: "#73c9d2",
              },
        );
        for (const raw of fixture.scenes) {
          const scene = SceneSchema.parse(raw);
          if (scene.type !== "diagram") throw Error("Expected diagram");
          const captions = scene.narration
            .split(/(?<=[.!?])\s+/)
            .map((text, i) => ({
              id: "cue-" + i,
              text,
              startMs: i * 2500,
              endMs: (i + 1) * 2500,
            }));
          const entry = { durationInFrames: captions.length * 75, captions };
          const manifest = { theme, format };
          const render = (frame: number) =>
            renderToStaticMarkup(
              createElement(DiagramVisual, {
                scene,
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
            expect(later).toContain('data-actor-node="' + binding.nodeId + '"');
          }
          expect(start).not.toEqual(later);
          expect(start).not.toContain("data-architecture-artwork");
          if (scene.conceptualDetail?.kind === "flow-v2") {
            for (const markup of [start, later]) {
              for (const token of scene.conceptualDetail.tokens)
                expect(
                  markup.split('data-flow-token="' + token.id + '"'),
                ).toHaveLength(2);
            }
            expect(start).toContain('data-flow-route-active="true"');
          }
        }
      },
    );
});
