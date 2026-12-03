import { describe, expect, it } from "vitest";
import { illustrationEditFixture } from "../../../packages/schemas/src/illustration-edit-fixture.ts";
import { replaceSceneIllustration } from "@framepilot/schemas";
import { selectNarratedRender } from "@framepilot/video/narrated-illustration-contracts";
import { replaceRegeneratedScene } from "./regenerated-scene.ts";

describe("illustrated media regeneration compatibility", () => {
  it("keeps frozen image references during caption-only regeneration", () => {
    const { manifest, request, image, audio } = illustrationEditFixture();
    if (audio.kind !== "audio") throw new Error("Missing audio fixture.");
    const source = replaceSceneIllustration(manifest, request, "bound", image);
    const next = replaceRegeneratedScene(
      source,
      request.sceneId,
      audio,
      [{ id: "cue", startMs: 0, endMs: 1000, text: "Updated caption." }],
      "regenerated",
      "captions",
    );
    expect(next.assets).toEqual(source.assets);
    expect(next.scenes[0]?.illustration).toEqual(
      source.scenes[0]?.illustration,
    );
    expect(next.durationInFrames).toBe(source.durationInFrames);
    expect(selectNarratedRender(next, "burned-in").compositionId).toBe(
      "FramePilotNarratedIllustrated",
    );
  });

  it("keeps illustration bindings when narration duration changes", () => {
    const { manifest, request, image, audio } = illustrationEditFixture();
    if (audio.kind !== "audio") throw new Error("Missing audio fixture.");
    const source = replaceSceneIllustration(manifest, request, "bound", image);
    const replacement = {
      ...audio,
      id: "replacement-audio",
      durationMs: 3000,
      sha256: "d".repeat(64),
    };
    const next = replaceRegeneratedScene(
      source,
      request.sceneId,
      replacement,
      [{ id: "cue", startMs: 0, endMs: 3000, text: "Narration fixture." }],
      "regenerated",
      "narration",
    );
    expect(next.assets).toEqual([image, replacement]);
    expect(next.scenes[0]?.illustration).toEqual(
      source.scenes[0]?.illustration,
    );
    expect(next.scenes[0]?.scene).toEqual(source.scenes[0]?.scene);
    expect(next.durationInFrames).toBe(90);
    expect(selectNarratedRender(next, "burned-in").compositionId).toBe(
      "FramePilotNarratedIllustrated",
    );
  });
});
