import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  getStoryboardJsonSchema,
  SceneSchema,
  SceneWireSchema,
  SceneProposalResultSchema,
  StoryboardSchema,
  VideoManifestSchema,
  type VideoFormat,
} from "@framepilot/schemas";
import {
  compileAudioTimeline,
  compileBrandRenderPlan,
  compileSilentTimeline,
  type VerifiedSceneAudio,
} from "@framepilot/timeline";
import agent from "../../../examples/object-diagram-agent.json";
import { brandFixtureProps } from "./brand-fixture.ts";
import { brandCompositionInputs } from "./brand-composition-contracts.ts";
import { DiagramVisual } from "./DiagramScene.tsx";

const preset = brandFixtureProps.plan.preset;
const formats: VideoFormat[] = [
  { width: 1920, height: 1080, fps: 30 },
  { width: 1080, height: 1920, fps: 30 },
];
const options = {
  manifestId: "manifest",
  projectId: "project",
  revisionId: "revision",
  componentVersion: "0.1.0",
  seed: 42,
};
const request = {
  id: "request",
  type: "packet",
  from: "browser",
  to: "api",
  startFrame: 10,
  endFrame: 40,
};
const scene = {
  id: "agent-scene",
  type: "diagram",
  estimatedDurationSec: 3,
  narration: "The browser sends a request.",
  props: agent,
  objectAnimation: {
    fps: 30,
    plan: { animationVersion: 1, durationInFrames: 90, events: [request] },
  },
};

function board(format: VideoFormat = formats[0]!) {
  return StoryboardSchema.parse({
    schemaVersion: 1,
    title: "Architecture",
    themeId: preset.theme.id,
    format,
    scenes: [scene],
  });
}

function audio(durationMs: number): VerifiedSceneAudio {
  return {
    sceneId: scene.id,
    pauseAfterMs: 0,
    asset: {
      schemaVersion: 1,
      id: "audio",
      kind: "audio",
      mimeType: "audio/wav",
      durationMs,
      sha256: "a".repeat(64),
      sizeBytes: 1000,
      createdAt: "2026-12-05T00:00:00Z",
      provenance: { source: "generated" },
    },
    captions: [
      { id: "cue", startMs: 0, endMs: durationMs, text: scene.narration },
    ],
  };
}

describe("persistable object animation integration", () => {
  it.each(formats)(
    "retains explicit plans through both compositions",
    (format) => {
      const input = board(format);
      const before = structuredClone(input);
      const manifest = compileSilentTimeline(input, preset.theme, options);
      const restored = VideoManifestSchema.parse(
        JSON.parse(JSON.stringify(manifest)),
      );
      const branded = brandCompositionInputs(
        compileBrandRenderPlan(restored, preset),
      ).visuals;
      for (const entry of [restored.scenes[0]!, branded.scenes[0]!]) {
        expect(entry.scene).toEqual(input.scenes[0]);
        const diagramScene = entry.scene;
        if (diagramScene.type !== "diagram") throw Error("Expected diagram");
        const markup = (frame: number) =>
          renderToStaticMarkup(
            createElement(DiagramVisual, {
              scene: diagramScene,
              theme: preset.theme,
              format,
              seed: 42,
              durationInFrames: entry.durationInFrames,
              frame,
            }),
          );
        const first = markup(20);
        expect(first).toContain('data-object-packet="request"');
        expect(markup(40)).not.toContain("data-object-packet");
        expect(markup(20)).toBe(first);
      }
      expect(input).toEqual(before);
    },
  );

  it("preserves the provider wire contract and rejects model-authored plans", () => {
    expect(SceneSchema.parse(scene)).toEqual(scene);
    expect(SceneWireSchema.safeParse(scene).success).toBe(false);
    expect(JSON.stringify(getStoryboardJsonSchema())).not.toContain(
      '"objectAnimation"',
    );
    const unplanned = {
      id: scene.id,
      type: scene.type,
      estimatedDurationSec: scene.estimatedDurationSec,
      narration: scene.narration,
      props: scene.props,
    };
    expect(SceneSchema.parse(unplanned)).toEqual(unplanned);
    expect(SceneWireSchema.safeParse(unplanned).success).toBe(true);
  });

  it("rejects plans on legacy and non-diagram scenes", () => {
    const legacy = {
      title: "Legacy",
      layout: "horizontal",
      animation: "reveal",
      nodes: [{ id: "a", label: "Start" }],
      edges: [],
    };
    expect(SceneSchema.safeParse({ ...scene, props: legacy }).success).toBe(
      false,
    );
    expect(
      SceneSchema.safeParse({
        ...scene,
        type: "typography",
        props: { headline: "Text", animation: "fade-up" },
      }).success,
    ).toBe(false);
  });

  it.each([
    { events: [{ ...request, to: "missing" }] },
    { events: [{ ...request, endFrame: 91 }] },
    {
      events: [
        { ...request, id: "enter", type: "draw" },
        {
          ...request,
          id: "draw-again",
          type: "draw",
          startFrame: 40,
          endFrame: 60,
        },
      ],
    },
    {
      events: [
        request,
        {
          ...request,
          id: "late-draw",
          type: "draw",
          startFrame: 40,
          endFrame: 60,
        },
      ],
    },
    {
      events: [
        request,
        {
          id: "late-enter",
          type: "enter",
          nodeId: "api",
          startFrame: 40,
          endFrame: 50,
        },
      ],
    },
  ])("rejects invalid animation choreography before saving", ({ events }) => {
    expect(
      SceneSchema.safeParse({
        ...scene,
        objectAnimation: {
          ...scene.objectAnimation,
          plan: { ...scene.objectAnimation.plan, events },
        },
      }).success,
    ).toBe(false);
  });

  it("rejects frame rate changes at storyboard and manifest boundaries", () => {
    const input = board();
    expect(
      StoryboardSchema.safeParse({
        ...input,
        format: { ...input.format, fps: 60 },
      }).success,
    ).toBe(false);
    const manifest = compileSilentTimeline(input, preset.theme, options);
    expect(
      VideoManifestSchema.safeParse({
        ...manifest,
        format: { ...manifest.format, fps: 60 },
      }).success,
    ).toBe(false);
  });

  it("rejects resolved duration changes without stretching the plan", () => {
    const input = board();
    const manifest = compileSilentTimeline(input, preset.theme, options);
    expect(
      VideoManifestSchema.safeParse({
        ...manifest,
        durationInFrames: 91,
        scenes: [{ ...manifest.scenes[0], durationInFrames: 91 }],
      }).success,
    ).toBe(false);
    const changed = {
      ...input,
      scenes: [{ ...input.scenes[0], estimatedDurationSec: 4 }],
    };
    expect(() => compileSilentTimeline(changed, preset.theme, options)).toThrow(
      "Invalid compiled manifest",
    );
    expect(input.scenes[0]).toEqual(scene);
  });

  it("preserves a matching measured audio duration and rejects drift", () => {
    const input = board();
    const manifest = compileAudioTimeline(
      input,
      preset.theme,
      [audio(3000)],
      options,
    );
    expect(manifest.scenes[0]!.scene).toEqual(scene);
    expect(manifest.scenes[0]!.durationInFrames).toBe(90);
    expect(() =>
      compileAudioTimeline(input, preset.theme, [audio(3100)], options),
    ).toThrow("Animation plan must match resolved scene duration");
  });

  it("does not allow scene proposals to introduce or discard a plan", () => {
    const unplanned = {
      id: scene.id,
      type: scene.type,
      estimatedDurationSec: scene.estimatedDurationSec,
      narration: scene.narration,
      props: scene.props,
    };
    const metadata = {
      model: "fixture",
      promptVersion: "fixture",
      attempts: 1,
    };
    for (const [original, proposed] of [
      [scene, unplanned],
      [unplanned, scene],
      [scene, scene],
    ]) {
      expect(
        SceneProposalResultSchema.safeParse({ ...metadata, original, proposed })
          .success,
      ).toBe(false);
    }
  });
});
