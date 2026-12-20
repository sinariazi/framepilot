import { describe, expect, it, vi } from "vitest";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SceneSchema,
  StoryboardSchema,
  ThemeSchema,
  FormatSchema,
  stateSequenceWindows,
  actorArtworkSelection,
} from "@framepilot/schemas";
import { DiagramVisual } from "./DiagramScene.tsx";
import { authoredContentViewport } from "./authored-presentation.ts";
import fixture from "../../../examples/persistent-artwork-qualification.json";
import cachePackage from "../../../content/systems-of-tomorrow/cache-stale-data-short/storyboard.json";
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
  title: "Continuity",
  themeId: baseTheme.id,
  format: { width: 1080, height: 1920, fps: 30 },
  scenes: structuredClone(fixture.scenes),
});
describe("persistent authored mechanisms", () => {
  it("requires adjacent identical actors and exact opening states", () => {
    expect(StoryboardSchema.safeParse(board()).success).toBe(true);
    for (const change of [
      (b: ReturnType<typeof board>) => {
        b.scenes.splice(1, 1);
      },
      (b: ReturnType<typeof board>) => {
        b.scenes[2]!.conceptualDetail.continuity!.opening[0]!.cell.text =
          "Wrong";
      },
      (b: ReturnType<typeof board>) => {
        b.scenes[2]!.props.nodes[0]!.label = "Changed";
      },
      (b: ReturnType<typeof board>) => {
        b.scenes[2]!.conceptualDetail.rows!.reverse();
      },
      (b: ReturnType<typeof board>) => {
        b.scenes[2]!.props.edges = [];
      },
      (b: ReturnType<typeof board>) => {
        b.scenes[2]!.conceptualDetail.continuity!.previousSceneId = "wrong";
      },
    ]) {
      const b = board();
      change(b);
      expect(StoryboardSchema.safeParse(b).success).toBe(false);
    }
    const invalid = board().scenes[1]!;
    expect(
      SceneSchema.safeParse({ ...invalid, actorArtwork: undefined }).success,
    ).toBe(false);
  });
  for (const portrait of [false, true])
    for (const dark of [false, true]) {
      it(
        "keeps actors and last states stable at the scene boundary: " +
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
            const captions = scene.narration
              .split(/(?<=[.!?])\s+/)
              .map((text, i) => ({
                id: "cue-" + i,
                text,
                startMs: i * 2500,
                endMs: (i + 1) * 2500,
              }));
            const durationInFrames = captions.length * 75;
            const windows = stateSequenceWindows(
              scene.conceptualDetail,
              captions,
              30,
              durationInFrames,
            );
            return {
              windows,
              markup: renderToStaticMarkup(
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
          const last = render(1, 224).markup;
          const { markup: opening, windows } = render(2, 0);
          const positions = (s: string) =>
            s.match(
              /data-board-actor="[^"]+" data-board-x="[^"]+" data-board-y="[^"]+"/g,
            );
          expect(positions(last)).toHaveLength(2);
          expect(positions(opening)).toEqual(positions(last));
          expect(opening).toContain('data-board-current="Completed"');
          expect(opening).toContain('data-board-current="Finished"');
          expect(opening).not.toContain('data-board-current="Pending"');
          const next = render(2, windows[0]!.startFrame).markup;
          expect(next).toContain('data-board-current="Pending"');
          expect(next).toContain('data-board-previous="Completed"');
          expect(next).not.toContain('data-board-current="In flight"');
          expect(render(2, windows[1]!.startFrame).markup).toContain(
            'data-board-current="In flight"',
          );
        },
      );
    }
  it("supports three actors in a different narrative and artwork family", () => {
    const scene = SceneSchema.parse(cachePackage.authoredStoryboard.scenes[0]);
    if (
      scene.type !== "diagram" ||
      !("objectVersion" in scene.props) ||
      scene.conceptualDetail?.kind !== "state-sequence-v1" ||
      !scene.actorArtwork
    )
      throw Error();
    scene.conceptualDetail.presentation = "mechanism-board-v1";
    scene.props.nodes.push({
      id: "reader",
      label: "Storefront",
      kind: "browser",
    });
    scene.props.edges.push({ from: "cache-copy", to: "reader" });
    scene.actorArtwork.nodes.push(
      actorArtworkSelection("reader", "tabler:device-desktop"),
    );
    scene.conceptualDetail.rows.push({
      nodeId: "reader",
      cells: [
        { text: "Shows available", tone: "neutral" },
        { text: "Still available", tone: "pending" },
      ],
    });
    const valid = SceneSchema.parse(scene);
    if (valid.type !== "diagram") throw Error();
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
            scene: valid,
            theme: ThemeSchema.parse(baseTheme),
            format,
            frame,
            seed: 42,
            durationInFrames: 300,
            captions,
            contentViewport: authoredContentViewport(valid, format),
          }),
        );
      expect(render(0).match(/data-board-actor=/g)).toHaveLength(3);
      expect(render(0)).not.toContain('data-board-current="Sold out"');
      expect(render(299)).toContain('data-board-current="Sold out"');
      expect(render(299)).toContain('data-board-current="Still available"');
    }
  });
});
