import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ObjectDiagramPropsSchema,
  SceneSchema,
  StoryboardSchema,
  VideoManifestSchema,
  type VideoFormat,
} from "@framepilot/schemas";
import { compileBrandRenderPlan, compileSilentTimeline } from "@framepilot/timeline";
import agent from "../../../examples/object-diagram-agent.json";
import legacyFixture from "../../../examples/registry/diagram.json";
import { brandFixtureProps } from "./brand-fixture.ts";
import { brandCompositionInputs } from "./brand-composition-contracts.ts";
import { DiagramVisual } from "./DiagramScene.tsx";
import { validateRenderManifest } from "./contracts.ts";

const props = ObjectDiagramPropsSchema.parse(agent);
const formats: VideoFormat[] = [
  { width: 1920, height: 1080, fps: 30 },
  { width: 1080, height: 1920, fps: 30 },
];
const preset = brandFixtureProps.plan.preset;

function fixture(format: VideoFormat) {
  return StoryboardSchema.parse({
    schemaVersion: 1,
    title: "Architecture",
    themeId: preset.theme.id,
    format,
    scenes: [
      {
        id: "semantic",
        type: "diagram",
        estimatedDurationSec: 3,
        narration: "The agent calls a tool.",
        props,
      },
    ],
  });
}

describe("versioned semantic diagram integration", () => {
  it.each(formats)("retains exact props through timeline and brand projection", (format) => {
    const board = fixture(format);
    const original = structuredClone(board);
    const content = compileSilentTimeline(board, preset.theme, {
      manifestId: "manifest",
      projectId: "project",
      revisionId: "revision",
      componentVersion: "0.1.0",
      seed: 42,
    });
    const parsed = validateRenderManifest(content);
    const plan = compileBrandRenderPlan(parsed, preset);
    const projected = brandCompositionInputs(plan).visuals;
    const entry = projected.scenes[0]!;
    expect(entry.scene).toEqual(board.scenes[0]);
    expect(entry.durationInFrames).toBe(90);
    expect(board).toEqual(original);
    if (entry.scene.type !== "diagram") throw Error("Unexpected scene type");
    const markup = renderToStaticMarkup(
      createElement(DiagramVisual, {
        scene: entry.scene,
        theme: projected.theme,
        format,
        seed: projected.seed,
        durationInFrames: entry.durationInFrames,
        frame: 89,
      }),
    );
    expect(markup).toContain('data-object-diagram="1"');
    expect(markup).toContain('data-diagram-node="agent"');
    expect(markup).toContain('data-diagram-group="runtime"');
  });

  it("preserves the unversioned legacy manifest and renderer branch", () => {
    const manifest = validateRenderManifest(legacyFixture.manifest);
    const entry = manifest.scenes[0]!;
    if (entry.scene.type !== "diagram") throw Error("Unexpected scene type");
    expect(VideoManifestSchema.parse(manifest)).toEqual(manifest);
    expect(entry.scene.props).not.toHaveProperty("objectVersion");
    const markup = renderToStaticMarkup(
      createElement(DiagramVisual, {
        scene: entry.scene,
        theme: manifest.theme,
        format: manifest.format,
        seed: manifest.seed,
        durationInFrames: entry.durationInFrames,
        frame: entry.durationInFrames - 1,
      }),
    );
    expect(markup).not.toContain("data-object-diagram");
    expect(markup).toContain("marker");
  });

  it.each([
    { objectVersion: 2 },
    { groups: [] },
    { edges: [{ from: "agent", to: "missing" }] },
    { layout: "radial" },
  ])("rejects malformed semantic props at the scene boundary", (patch) => {
    const scene = fixture(formats[0]!).scenes[0]!;
    expect(
      SceneSchema.safeParse({
        ...scene,
        props: { ...props, ...patch },
      }).success,
    ).toBe(false);
  });
});
