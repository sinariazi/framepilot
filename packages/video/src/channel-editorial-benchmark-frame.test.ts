import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { VisualPlanningSourceV1 } from "@framepilot/schemas";
import {
  editorialBenchmarkVideos,
  compileBenchmarkScene,
} from "../../../apps/worker/src/channel-editorial-benchmark-fixtures.ts";
import { ChannelSemanticVisualFrame } from "./ChannelSemanticVisualFrame.tsx";

describe("authored multi-scene benchmark renderer", () => {
  for (const video of editorialBenchmarkVideos) {
    for (const scene of video.scenes) {
      for (const format of [
        { width: 1920, height: 1080, fps: 30 },
        { width: 1080, height: 1920, fps: 30 },
      ]) {
        it(`renders ${video.id}/${scene.id}/${format.width} at every cue`, () => {
          const source: VisualPlanningSourceV1 = {
            version: 1,
            revisionId: "benchmark-render-test",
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
          const props = compileBenchmarkScene(video, scene, source);
          const render = (frame: number) =>
            renderToStaticMarkup(
              createElement(ChannelSemanticVisualFrame, {
                ...props,
                format,
                frame,
                captionMode: "burned-in",
              }),
            );
          for (const [i, cue] of scene.cues.entries()) {
            const frame = i * 90 + 10;
            const markup = render(frame);
            expect(markup).toContain('data-semantic-editorial="1"');
            expect(markup).toContain(
              `data-editorial-shot="${cue.shot?.shot ?? "wide"}"`,
            );
            if (cue.layout !== "default")
              expect(markup).toContain(`data-editorial-layout="${cue.layout}"`);
            else expect(markup).not.toContain("data-editorial-layout=");
            expect(markup.match(/data-editorial-object=/g)).toHaveLength(
              scene.objects.length,
            );
            if (cue.appearance?.kind === "person") {
              expect(markup).toContain(
                `data-expression="${cue.appearance.expression}"`,
              );
              if (cue.deskAction) {
                expect(markup).toContain(
                  `data-editorial-desk-action="${cue.deskAction}"`,
                );
                expect(markup).toContain(
                  `data-editorial-authored-pose="${cue.appearance.pose}"`,
                );
                expect(markup).toContain('data-pose="neutral"');
              } else
                expect(markup).toContain(`data-pose="${cue.appearance.pose}"`);
            }
            const top = Number(
              markup.match(/data-editorial-title-bottom="([^"]+)"/)?.[1],
            );
            const objects = Array.from(
              markup.matchAll(/data-editorial-object-top="([^"]+)"/g),
              (m) => Number(m[1]),
            );
            expect(objects).toHaveLength(scene.objects.length);
            expect(Math.min(...objects)).toBeGreaterThan(top);
            expect(render(frame)).toEqual(markup);
          }
        });
      }
    }
  }
});
