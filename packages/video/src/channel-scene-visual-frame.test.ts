import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { channelSceneFixture } from "../../storage/src/channel-scene-artifacts.fixture.ts";
import { ChannelSceneVisualFrame } from "./ChannelSceneVisualFrame.tsx";

describe("frozen profile scene frame", () => {
  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ] as const) {
    it("uses the frozen palette and ordered actions at " + format.width, () => {
      const { artifact } = channelSceneFixture();
      artifact.format = format;
      const render = (frame: number) =>
        renderToStaticMarkup(
          createElement(ChannelSceneVisualFrame, {
            artifact,
            frame,
            captionMode: "burned-in",
          }),
        );
      expect(render(0)).toContain('data-channel-version="1"');
      expect(render(0)).toContain(artifact.profileSnapshot.theme.background);
      expect(render(0)).toContain(artifact.profileSnapshot.theme.accent);
      expect(render(0)).toContain("A packet is lost.");
      expect(render(29)).toContain('data-transfer="lost"');
      expect(render(30)).toContain('data-automatic-action="wait"');
      expect(render(45)).toContain('data-automatic-action="send"');
      expect(render(45)).toContain("Wait, then retry.");
      expect(render(45)).toBe(render(45));
      expect(() => render(60)).toThrow(/Invalid illustrated story frame/);
    });
  }

  it("omits burned-in text in sidecar mode and rejects version drift", () => {
    const { artifact } = channelSceneFixture();
    const render = () =>
      renderToStaticMarkup(
        createElement(ChannelSceneVisualFrame, {
          artifact,
          frame: 0,
          captionMode: "sidecar",
        }),
      );
    expect(render()).not.toContain("A packet is lost.");
    artifact.profileSnapshot.revision++;
    expect(render).toThrow(/identity or version mismatch/);
  });
});
