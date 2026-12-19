import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement, type ComponentProps } from "react";
import {
  AUTHORED_ARTWORK_VISUAL_POLICY,
  AUTHORED_NATIVE_VISUAL_POLICY,
  BUNDLED_ARTWORK_V1,
  SceneSchema,
  SceneWireSchema,
  artworkSelection,
  artworkSequenceWindows,
  getAuthoredStoryboardJsonSchema,
  getStoryboardJsonSchema,
  productionVisualIssue,
  VideoManifestSchema,
  type Scene,
} from "@framepilot/schemas";
import typography from "../../../examples/registry/typography.json";
import whiteboard from "../../../examples/registry/whiteboard.json";
import { bundledArtwork } from "./BundledArtwork.ts";
import { ArtworkSequenceVisual } from "./ArtworkSequenceVisual.tsx";
import { validateNarratedManifest } from "./contracts.ts";
import { selectNarratedRender } from "./narrated-illustration-contracts.ts";

vi.mock("remotion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("remotion")>();
  return {
    ...actual,
    Img: (props: ComponentProps<typeof actual.Img>) =>
      createElement("img", props),
  };
});

const scene = SceneSchema.parse({
  id: "artwork",
  type: "artwork-sequence",
  estimatedDurationSec: 8,
  narration: "The client sends a request. The server reads a database.",
  props: {
    version: 1,
    title: "Request and data",
    introduction: "Follow a request",
    phases: [
      {
        phrase: "client sends a request",
        summary: "Client request",
        detail: "An application sends a request",
        assets: [artworkSelection("fluent:desktop-computer", "Client")],
      },
      {
        phrase: "server reads a database",
        summary: "Read stored data",
        detail: "Server reads data through its database connection",
        relationship: "Server reads stored data",
        assets: [
          artworkSelection("tabler:server", "Server"),
          artworkSelection("tabler:database", "Database"),
        ],
      },
    ],
  },
}) as Extract<Scene, { type: "artwork-sequence" }>;
const captions = [
  { id: "c1", text: "The client sends a request.", startMs: 1000, endMs: 4000 },
  {
    id: "c2",
    text: "The server reads a database.",
    startMs: 4000,
    endMs: 8000,
  },
];
const manifest = VideoManifestSchema.parse(typography.manifest);
const brief = {
  topic: "Architecture",
  targetDurationSec: 60,
  documentaryVisualPolicy: AUTHORED_ARTWORK_VISUAL_POLICY,
} as const;

describe("pinned artwork production contract", () => {
  it("verifies every actual SVG byte against its pinned SHA-256", () => {
    expect(BUNDLED_ARTWORK_V1.assets).toHaveLength(28);
    for (const asset of BUNDLED_ARTWORK_V1.assets) {
      const artwork = bundledArtwork(asset.id, asset.sha256);
      expect(createHash("sha256").update(artwork.svg).digest("hex")).toBe(
        asset.sha256,
      );
      expect(decodeURIComponent(artwork.src.split(",")[1]!)).toBe(artwork.svg);
    }
    expect(() =>
      artworkSelection("fluent:magnifying-glass", "Search"),
    ).toThrow();
    expect(() => artworkSelection("fluent:light-bulb", "Idea")).toThrow();
    expect(() => bundledArtwork("tabler:server", "0".repeat(64))).toThrow();
  });
  it("isolates new external authoring from historical and provider contracts", () => {
    expect(SceneWireSchema.safeParse(scene).success).toBe(false);
    expect(JSON.stringify(getStoryboardJsonSchema())).not.toContain(
      "artwork-sequence",
    );
    expect(JSON.stringify(getAuthoredStoryboardJsonSchema())).toContain(
      "artwork-sequence",
    );
    expect(productionVisualIssue(brief, [{ scene }])).toBeUndefined();
    expect(
      productionVisualIssue(
        { ...brief, documentaryVisualPolicy: AUTHORED_NATIVE_VISUAL_POLICY },
        [{ scene }],
      ),
    ).toContain("require");
    const legacy = SceneSchema.parse(whiteboard.manifest.scenes[0]!.scene);
    expect(
      productionVisualIssue(
        { ...brief, documentaryVisualPolicy: AUTHORED_NATIVE_VISUAL_POLICY },
        [{ scene: legacy }],
      ),
    ).toBeUndefined();
    expect(
      productionVisualIssue(brief, [{ scene: legacy }, { scene }]),
    ).toContain("Legacy sketch");
    expect(
      productionVisualIssue(brief, [{ scene: manifest.scenes[0]!.scene }]),
    ).toContain("one third");
    expect(
      productionVisualIssue(brief, [
        { scene },
        { scene: { ...scene, id: "repeated" } },
      ]),
    ).toContain("repeat");
  });
  it("rejects fake hashes, generic repetitiveness, and unmatched phrases", () => {
    const bad = structuredClone(scene);
    bad.props.phases[0]!.assets[0]!.sha256 = "0".repeat(64);
    expect(SceneSchema.safeParse(bad).success).toBe(false);
    const repeated = structuredClone(scene);
    repeated.props.phases[1]!.assets = repeated.props.phases[0]!.assets;
    delete repeated.props.phases[1]!.relationship;
    expect(SceneSchema.safeParse(repeated).success).toBe(false);
    const absent = structuredClone(scene);
    absent.props.phases[1]!.phrase = "missing phrase";
    expect(SceneSchema.safeParse(absent).success).toBe(false);
  });
  it("uses the same strict narrated manifest for preview/export and holds a missing cue", () => {
    const fixture = structuredClone(manifest);
    fixture.durationInFrames = 240;
    fixture.assets = [
      {
        schemaVersion: 1,
        id: "audio-1",
        sha256: "a".repeat(64),
        sizeBytes: 384044,
        createdAt: "2026-12-19T00:00:00Z",
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: 8000,
        provenance: { source: "built-in" },
      },
    ];
    fixture.scenes = [
      {
        scene,
        startFrame: 0,
        durationInFrames: 240,
        audioAssetId: "audio-1",
        audioDurationMs: 8000,
        assetIds: [],
        captions,
        transition: { type: "cut" },
      },
    ];
    expect(
      validateNarratedManifest(fixture, "burned-in").scenes[0]!.scene,
    ).toEqual(scene);
    expect(
      selectNarratedRender(fixture, "sidecar").manifest.scenes[0]!.scene,
    ).toEqual(scene);
    fixture.scenes[0]!.captions = captions.slice(0, 1);
    expect(() => validateNarratedManifest(fixture, "burned-in")).toThrow(
      "Caption anchor absent",
    );
  });
  it("uses measured caption windows and refuses unmeasured anchors", () => {
    expect(artworkSequenceWindows(scene.props, captions, 30, 240)).toEqual([
      { startFrame: 30, endFrame: 120 },
      { startFrame: 120, endFrame: 240 },
    ]);
    expect(() =>
      artworkSequenceWindows(scene.props, captions.slice(0, 1), 30, 240),
    ).toThrow();
  });
  it.each([
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ] as const)(
    "renders exact selected artwork and changes phase in $width x $height",
    (format) => {
      const render = (frame: number) =>
        renderToStaticMarkup(
          createElement(ArtworkSequenceVisual, {
            scene,
            theme: manifest.theme,
            format,
            durationInFrames: 240,
            seed: 1,
            captions,
            frame,
          }),
        );
      const first = render(60),
        second = render(140);
      expect(first).toContain('data-artwork-id="fluent:desktop-computer"');
      expect(first).not.toContain('data-artwork-id="tabler:database"');
      expect(second).toContain('data-artwork-id="tabler:server"');
      expect(second).toContain('data-artwork-id="tabler:database"');
      expect(second).not.toContain('data-artwork-id="fluent:desktop-computer"');
    },
  );
});
