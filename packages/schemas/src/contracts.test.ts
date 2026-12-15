import type { VideoManifest } from "./index.ts";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AssetSchema,
  CreativeBriefSchema,
  CreateProjectRequestSchema,
  productionVisualBrief,
  productionVisualIssue,
  FIGURE_ACTIONS,
  FIGURE_ACTION_POSES,
  JobInputSchema,
  LIMITS,
  ProjectRevisionSchema,
  SceneSchema,
  ScriptSchema,
  StoryboardSchema,
  ThemeSchema,
  VideoManifestSchema,
  getScriptJsonSchema,
  getStoryboardJsonSchema,
} from "./index.ts";

const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      new URL(`../../../examples/${name}.json`, import.meta.url),
      "utf8",
    ),
  );
const storyboard = () => StoryboardSchema.parse(fixture("storyboard"));
const theme = () => ThemeSchema.parse(fixture("theme"));
const scene = () => storyboard().scenes[0]!;
const brief = () =>
  CreativeBriefSchema.parse({
    schemaVersion: 1,
    topic: "Consistency",
    audience: "General audience",
    tone: "educational",
    language: "en",
    targetDurationSec: 30,
    format: storyboard().format,
    themeId: "minimal-ink",
  });
const timestamp = "2026-11-28T09:00:00Z";
const asset = () =>
  AssetSchema.parse({
    schemaVersion: 1,
    id: "audio-1",
    kind: "audio",
    mimeType: "audio/wav",
    durationMs: 4000,
    sha256: "a".repeat(64),
    sizeBytes: 1024,
    createdAt: timestamp,
    provenance: { source: "generated", provider: "fixture" },
  });
const manifest = (): VideoManifest => ({
  schemaVersion: 1,
  id: "manifest-1",
  projectId: "project-1",
  revisionId: "revision-1",
  title: "Consistency",
  format: storyboard().format,
  theme: theme(),
  durationInFrames: 300,
  componentVersion: "0.1.0",
  seed: 42,
  assets: [asset()],
  scenes: [
    {
      scene: scene(),
      startFrame: 0,
      durationInFrames: 150,
      audioAssetId: "audio-1",
      audioDurationMs: 4000,
      assetIds: [],
      captions: [
        { id: "cue-1", startMs: 0, endMs: 4000, text: "Small actions matter." },
      ],
      transition: { type: "cut" },
    },
    {
      scene: { ...scene(), id: "second" },
      startFrame: 150,
      durationInFrames: 150,
      assetIds: [],
      captions: [],
      transition: { type: "fade", durationFrames: 12 },
    },
  ],
});

describe("storyboard contract", () => {
  it("validates the committed legacy five-scene example", () => {
    expect(storyboard().scenes.map((item) => item.type)).toEqual([
      "typography",
      "stick-figure",
      "diagram",
      "line-chart",
      "bar-chart",
    ]);
  });
  it("rejects unsupported schema versions", () => {
    expect(
      StoryboardSchema.safeParse({ ...storyboard(), schemaVersion: 2 }).success,
    ).toBe(false);
  });
  it("rejects duplicate scene IDs", () => {
    const value = storyboard();
    value.scenes.push(value.scenes[0]!);
    expect(StoryboardSchema.safeParse(value).success).toBe(false);
  });
  it("rejects unsupported types and arbitrary executable properties", () => {
    expect(
      SceneSchema.safeParse({ ...scene(), type: "custom-jsx" }).success,
    ).toBe(false);
    expect(
      SceneSchema.safeParse({
        ...scene(),
        props: { headline: "Test", animation: "fade-up", code: "eval('test')" },
      }).success,
    ).toBe(false);
  });
  it("rejects wrong props for a valid scene type", () => {
    expect(
      SceneSchema.safeParse({ ...scene(), props: { animation: "fade-up" } })
        .success,
    ).toBe(false);
  });
  it("rejects excessive scene counts, duration and text", () => {
    expect(
      StoryboardSchema.safeParse({
        ...storyboard(),
        scenes: Array.from({ length: LIMITS.maxScenes + 1 }, (_, i) => ({
          ...scene(),
          id: `s-${i}`,
        })),
      }).success,
    ).toBe(false);
    expect(
      StoryboardSchema.safeParse({
        ...storyboard(),
        scenes: Array.from({ length: 16 }, (_, i) => ({
          ...scene(),
          id: `s-${i}`,
          estimatedDurationSec: 120,
        })),
      }).success,
    ).toBe(false);
    expect(
      SceneSchema.safeParse({
        ...scene(),
        narration: "x".repeat(LIMITS.maxNarrationChars + 1),
      }).success,
    ).toBe(false);
  });
  it("rejects malformed identifiers and unsupported dimensions", () => {
    expect(SceneSchema.safeParse({ ...scene(), id: "../secret" }).success).toBe(
      false,
    );
    expect(
      StoryboardSchema.safeParse({
        ...storyboard(),
        format: { width: 99999, height: 1080, fps: 30 },
      }).success,
    ).toBe(false);
  });
  it("accepts portrait format", () => {
    expect(
      StoryboardSchema.safeParse({
        ...storyboard(),
        format: { width: 1080, height: 1920, fps: 30 },
      }).success,
    ).toBe(true);
  });
  it("accepts trusted actions and preserves legacy figures", () => {
    const figure = storyboard().scenes.find(
      (item) => item.type === "stick-figure",
    )!;
    expect(SceneSchema.parse(figure)).toEqual(figure);
    for (const action of FIGURE_ACTIONS) {
      expect(
        SceneSchema.safeParse({
          ...figure,
          props: {
            ...figure.props,
            action,
            pose: FIGURE_ACTION_POSES[action],
            animation: "idle",
          },
        }).success,
      ).toBe(true);
    }
  });
  it("rejects unsupported actions and incompatible action poses or motion", () => {
    const figure = storyboard().scenes.find(
      (item) => item.type === "stick-figure",
    )!;
    for (const patch of [
      { action: "flying" },
      { action: "reading", pose: "standing", animation: "idle" },
      { action: "watering", pose: "standing", animation: "walk" },
      { action: "waving", pose: "sitting", animation: "idle" },
      { action: "presenting", pose: "standing", animation: "gesture" },
    ]) {
      expect(
        SceneSchema.safeParse({
          ...figure,
          props: { ...figure.props, ...patch },
        }).success,
      ).toBe(false);
    }
  });
  it("rejects dangling diagram edges", () => {
    const diagram = storyboard().scenes.find(
      (item) => item.type === "diagram",
    )!;
    expect(
      SceneSchema.safeParse({
        ...diagram,
        props: { ...diagram.props, edges: [{ from: "action", to: "missing" }] },
      }).success,
    ).toBe(false);
  });
  it("rejects duplicate diagram nodes and duplicate edges", () => {
    const diagram = storyboard().scenes.find(
      (item) => item.type === "diagram",
    )!;
    expect(
      SceneSchema.safeParse({
        ...diagram,
        props: {
          ...diagram.props,
          nodes: [...diagram.props.nodes, diagram.props.nodes[0]],
        },
      }).success,
    ).toBe(false);
    expect(
      SceneSchema.safeParse({
        ...diagram,
        props: {
          ...diagram.props,
          edges: [...diagram.props.edges, diagram.props.edges[0]],
        },
      }).success,
    ).toBe(false);
  });
  it("preserves legacy charts without injecting metadata and validates explicit provenance", () => {
    const chart = storyboard().scenes.find(
      (item) => item.type === "line-chart",
    )!;
    expect(SceneSchema.parse(chart)).toEqual(chart);
    expect(chart.props).not.toHaveProperty("provenance");
    for (const provenance of ["illustrative", "creator-provided"]) {
      expect(
        SceneSchema.safeParse({
          ...chart,
          props: { ...chart.props, provenance },
        }).success,
      ).toBe(true);
    }
    expect(
      SceneSchema.safeParse({
        ...chart,
        props: { ...chart.props, provenance: "verified" },
      }).success,
    ).toBe(false);
  });
  it("rejects mismatched chart labels and animations", () => {
    const chart = storyboard().scenes.find(
      (item) => item.type === "line-chart",
    )!;
    expect(
      SceneSchema.safeParse({
        ...chart,
        props: { ...chart.props, labels: ["A", "B"] },
      }).success,
    ).toBe(false);
    expect(
      SceneSchema.safeParse({
        ...chart,
        props: { ...chart.props, animation: "grow-bars" },
      }).success,
    ).toBe(false);
  });
  it("exports serializable structural JSON Schemas", () => {
    const schema = getStoryboardJsonSchema();
    expect(schema.type).toBe("object");
    expect(schema.additionalProperties).toBe(false);
    expect(JSON.stringify(schema)).toContain("stick-figure");
    expect(JSON.stringify(getScriptJsonSchema())).toContain("segments");
  });
});

describe("script, brief, assets and project contracts", () => {
  it("rejects duplicate script segment IDs", () => {
    const segment = { id: "intro", heading: "Intro", narration: "Hello." };
    expect(
      ScriptSchema.safeParse({
        schemaVersion: 1,
        title: "Test",
        language: "en",
        segments: [segment, segment],
      }).success,
    ).toBe(false);
  });
  it("rejects excessive brief duration", () => {
    expect(
      CreativeBriefSchema.safeParse({ ...brief(), targetDurationSec: 1801 })
        .success,
    ).toBe(false);
  });
  it("rejects untrusted asset paths and mismatched MIME types", () => {
    expect(
      AssetSchema.safeParse({ ...asset(), path: "../../private" }).success,
    ).toBe(false);
    expect(
      AssetSchema.safeParse({ ...asset(), mimeType: "text/html" }).success,
    ).toBe(false);
  });
  it("requires approved revisions to contain an approved storyboard", () => {
    const revision = {
      schemaVersion: 1,
      id: "r1",
      projectId: "p1",
      revisionNumber: 1,
      status: "approved",
      brief: brief(),
      createdAt: timestamp,
    };
    expect(ProjectRevisionSchema.safeParse(revision).success).toBe(false);
    expect(
      ProjectRevisionSchema.safeParse({
        ...revision,
        storyboard: storyboard(),
        approvedAt: timestamp,
      }).success,
    ).toBe(true);
  });
  it("requires the revision storyboard format and theme to match its brief", () => {
    expect(
      ProjectRevisionSchema.safeParse({
        schemaVersion: 1,
        id: "r1",
        projectId: "p1",
        revisionNumber: 1,
        status: "draft",
        brief: brief(),
        storyboard: { ...storyboard(), themeId: "other" },
        createdAt: timestamp,
      }).success,
    ).toBe(false);
  });
  it("requires render jobs to reference a frozen manifest ID", () => {
    const job = {
      schemaVersion: 1,
      projectId: "p1",
      revisionId: "r1",
      kind: "render",
    };
    expect(JobInputSchema.safeParse(job).success).toBe(false);
    expect(JobInputSchema.safeParse({ ...job, manifestId: "m1" }).success).toBe(
      true,
    );
  });
});

describe("render manifest contract", () => {
  it("validates contiguous silent and narrated scenes", () => {
    expect(VideoManifestSchema.safeParse(manifest()).success).toBe(true);
  });
  it("rejects frame gaps and incorrect total duration", () => {
    const value = manifest();
    value.scenes[1]!.startFrame = 151;
    expect(VideoManifestSchema.safeParse(value).success).toBe(false);
    expect(
      VideoManifestSchema.safeParse({ ...manifest(), durationInFrames: 301 })
        .success,
    ).toBe(false);
  });
  it("rejects missing audio and mismatched measured duration", () => {
    expect(
      VideoManifestSchema.safeParse({ ...manifest(), assets: [] }).success,
    ).toBe(false);
    const value = manifest();
    value.scenes[0]!.audioDurationMs = 3000;
    expect(VideoManifestSchema.safeParse(value).success).toBe(false);
  });
  it("rejects overlapping and out-of-bounds captions", () => {
    const value = manifest();
    value.scenes[0]!.captions.push({
      id: "cue-2",
      startMs: 3500,
      endMs: 4500,
      text: "Overlap",
    });
    expect(VideoManifestSchema.safeParse(value).success).toBe(false);
  });
  it("rejects a fade longer than its scene", () => {
    const value = manifest();
    value.scenes[1]!.durationInFrames = 5;
    value.durationInFrames = 155;
    value.scenes[1]!.transition = { type: "fade", durationFrames: 12 };
    expect(VideoManifestSchema.safeParse(value).success).toBe(false);
  });
});

describe("cartoon style isolation", () => {
  const original = brief();
  const styled = productionVisualBrief({
    ...original,
    visualStyle: "psychology-cartoon-v1",
  });
  const cartoonTheme = {
    ...theme(),
    visualStyle: "psychology-cartoon-v1" as const,
  };
  const request = { title: "Cartoon", brief: styled, theme: cartoonTheme };
  it("requires matching immutable style and fixed illustrated visual family", () => {
    expect(styled.visualSources).toEqual(["illustrated-storytelling"]);
    expect(CreateProjectRequestSchema.safeParse(request).success).toBe(true);
    expect(
      CreateProjectRequestSchema.safeParse({ ...request, theme: theme() })
        .success,
    ).toBe(false);
    expect(
      CreateProjectRequestSchema.safeParse({ ...request, brief: original })
        .success,
    ).toBe(false);
    expect(
      CreativeBriefSchema.safeParse({
        ...styled,
        visualSources: ["technical-artwork"],
      }).success,
    ).toBe(false);
    expect(
      CreativeBriefSchema.safeParse({ ...styled, targetDurationSec: 900 })
        .success,
    ).toBe(false);
    expect(
      CreativeBriefSchema.safeParse({
        ...styled,
        topic: "How a load balancer handles an unhealthy backend",
      }).success,
    ).toBe(false);
    expect(productionVisualIssue(styled, [{ scene: scene() }])).toContain(
      "Cartoon staging mismatch",
    );
  });
  it("preserves historical payloads without an implicit style marker", () => {
    expect(ThemeSchema.parse(theme())).toEqual(theme());
    expect(ThemeSchema.parse(theme())).not.toHaveProperty("visualStyle");
    expect(CreativeBriefSchema.parse(original)).not.toHaveProperty(
      "visualStyle",
    );
  });
});
