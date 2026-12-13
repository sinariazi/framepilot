import { describe, expect, it } from "vitest";
import {
  bindArchitectureArtwork,
  bindChoreography,
  effectiveScene,
  resolveTechnicalContinuity,
  TECHNICAL_CONTINUITY_VERSION,
  TECHNICAL_TOPOLOGY_VERSION,
  VideoManifestSchema,
  type VideoFormat,
} from "@framepilot/schemas";
import { technicalSpatialLayout } from "./technical-spatial-layout.ts";
import {
  diagramRectsOverlap,
  diagramRectContains,
  layoutObjectDiagram,
  segmentCrossesDiagramRect,
} from "./object-diagram-layout.ts";
import { compileObjectAnimation } from "./object-animation-engine.ts";
import { splitIllustratedNarration } from "./narrated-illustration-contracts.ts";
import theme from "../../../examples/theme.json";

const formats: VideoFormat[] = [
  { width: 1920, height: 1080, fps: 30 },
  { width: 1080, height: 1920, fps: 30 },
];

function fixture(
  format: VideoFormat = formats[0]!,
  boundary?: "legacy" | "rename" | "layout",
) {
  const rosters = [
    ["lb", "a", "b"],
    ["lb", "a", "b", "c"],
    ["lb", "b", "c"],
    ["lb", "b", "c", "d"],
  ];
  const assets = rosters.map((_, i) => ({
    schemaVersion: 1,
    id: "audio-" + i,
    kind: "audio",
    mimeType: "audio/wav",
    durationMs: 2000,
    sizeBytes: 96044,
    sha256: "a".repeat(64),
    createdAt: "2026-12-13T00:00:00Z",
    provenance: { source: "generated" },
  }));
  const narrations = [
    "Server 1 fails.",
    "Server 3 is added.",
    "Server 1 is removed.",
    "Server 4 receives traffic.",
  ];
  const scenes = rosters.map((ids, i) => ({
    scene: {
      id: "scene-" + i,
      type: "diagram",
      estimatedDurationSec: 2,
      narration: narrations[i]!,
      props: {
        objectVersion: 1,
        title: i === 1 ? "Scaling the service to meet demand" : "Architecture",
        layout: boundary === "layout" && i >= 1 ? "vertical" : "horizontal",
        animation: "flow",
        nodes: ids.map((id) => ({
          id,
          label:
            id === "lb"
              ? "Load Balancer"
              : boundary === "rename" && i >= 1 && id === "b"
                ? "Server 9"
                : "Server " + ("abcd".indexOf(id) + 1),
          kind: id === "lb" ? "api" : "server",
        })),
        groups: [],
        edges: ids.slice(1).map((to) => ({ from: "lb", to })),
      },
    },
    startFrame: i * 60,
    durationInFrames: 60,
    audioAssetId: assets[i]!.id,
    audioDurationMs: 2000,
    captions: [{ id: "cue", startMs: 0, endMs: 2000, text: narrations[i]! }],
    assetIds: [],
    transition: { type: "cut" },
  }));
  let manifest = VideoManifestSchema.parse({
    schemaVersion: 1,
    id: "manifest",
    projectId: "project",
    revisionId: "revision",
    componentVersion: "0.1.0",
    title: "Architecture",
    seed: 42,
    theme,
    format,
    assets,
    scenes,
    durationInFrames: 240,
  });
  for (const [i, entry] of scenes.entries()) {
    manifest = bindArchitectureArtwork(manifest, entry.scene.id, 2);
    const anchor = { startCaptionId: "cue", endCaptionId: "cue" };
    const cue =
      i === 0
        ? { ...anchor, type: "state", nodeId: "a", status: "failed" }
        : i === 3
          ? { ...anchor, type: "packet", edge: "lb:d" }
          : { ...anchor, type: "highlight", nodeId: "b" };
    manifest = bindChoreography(
      manifest,
      entry.scene.id,
      { cues: [cue] },
      {
        origin: "creator",
        continuity:
          boundary === "legacy" && i === 1
            ? TECHNICAL_CONTINUITY_VERSION
            : TECHNICAL_TOPOLOGY_VERSION,
      },
    );
  }
  return manifest;
}

describe("persistent technical spatial projection", () => {
  it.each(formats)(
    "retains screen geometry and shared routes at $width px",
    (format) => {
      const manifest = fixture(format);
      const before = structuredClone(manifest);
      const spatial = technicalSpatialLayout(manifest);
      expect([...spatial.values()].map((item) => item.slots)).toEqual([
        [0, 1, 2],
        [0, 1, 2, 3],
        [0, 2, 3],
        [0, 2, 3, 1],
      ]);
      const layouts = manifest.scenes.map((entry) => {
        const scene = effectiveScene(entry);
        if (scene.type !== "diagram" || !("objectVersion" in scene.props))
          throw new Error("Unexpected fixture");
        return layoutObjectDiagram(
          scene.props,
          format,
          "animated",
          spatial.get(scene.id),
        );
      });
      const first = layouts[0]!;
      for (const [i, layout] of layouts.entries()) {
        expect(layout.scale).toBe(first.scale);
        expect(layout.nodes.map((node) => node.id)).toEqual(
          ["lb", "a", "b", "c", "d"].filter((id) =>
            [
              ["lb", "a", "b"],
              ["lb", "a", "b", "c"],
              ["lb", "b", "c"],
              ["lb", "b", "c", "d"],
            ][i]!.includes(id),
          ),
        );
        for (const node of layout.nodes) {
          expect(
            diagramRectContains(
              { x: 0, y: 0, width: layout.width, height: layout.height },
              node.rect,
            ),
          ).toBe(true);
          for (const other of layout.nodes.filter(
            (other) => other.id !== node.id,
          ))
            expect(diagramRectsOverlap(node.rect, other.rect)).toBe(false);
        }
        for (const edge of layout.edges)
          for (const node of layout.nodes.filter(
            (node) => node.id !== edge.from && node.id !== edge.to,
          ))
            expect(
              edge.points
                .slice(1)
                .some((point, index) =>
                  segmentCrossesDiagramRect(
                    edge.points[index]!,
                    point,
                    node.rect,
                  ),
                ),
            ).toBe(false);
        for (const id of ["lb", "b"]) {
          expect(layout.nodes.find((node) => node.id === id)?.rect).toEqual(
            first.nodes.find((node) => node.id === id)?.rect,
          );
        }
        expect(layout.edges.find((edge) => edge.id === "lb:b")?.points).toEqual(
          first.edges.find((edge) => edge.id === "lb:b")?.points,
        );
      }
      expect(layouts[3]!.nodes.find((node) => node.id === "d")?.rect).toEqual(
        first.nodes.find((node) => node.id === "a")?.rect,
      );
      expect(technicalSpatialLayout(manifest)).toEqual(spatial);
      expect(manifest).toEqual(before);
    },
  );

  it.each(formats)(
    "projects inherited status and stable packet geometry through frame evaluation at $width px",
    (format) => {
      const manifest = fixture(format);
      const states = resolveTechnicalContinuity(manifest.scenes).starts;
      const spatial = technicalSpatialLayout(manifest);
      const engines = manifest.scenes.map((entry) => {
        const scene = effectiveScene(entry);
        if (scene.type !== "diagram") throw Error("Unexpected fixture");
        return compileObjectAnimation(
          {
            diagram: scene.props,
            plan: entry.choreography!.objectAnimation.plan,
          },
          format,
          entry.durationInFrames,
          states.get(scene.id),
          spatial.get(scene.id),
        );
      });
      const previous = engines[0]!.at(59);
      const next = engines[1]!.at(0);
      expect(next.nodes.find((node) => node.id === "a")).toMatchObject({
        status: "failed",
        rect: previous.nodes.find((node) => node.id === "a")!.rect,
      });
      expect(
        next.nodes.find((node) => node.id === "c")?.status,
      ).toBeUndefined();
      expect(next.edges.find((edge) => edge.id === "lb:a")?.blocked).toBe(true);
      expect(
        engines[3]!.at(20).edges.find((edge) => edge.id === "lb:d")?.packet,
      ).toBeTruthy();
      expect(
        engines[3]!.at(0).nodes.find((node) => node.id === "d")?.status,
      ).toBeUndefined();
      expect(engines[1]!.at(0)).toEqual(next);
      const split = splitIllustratedNarration(manifest, "burned-in");
      expect(technicalSpatialLayout(split.narration)).toEqual(spatial);
      expect(technicalSpatialLayout(split.visuals).size).toBe(0);
    },
  );

  it.each(["legacy", "rename", "layout"] as const)(
    "does not bridge a %s boundary",
    (boundary) => {
      const spatial = technicalSpatialLayout(fixture(formats[0]!, boundary));
      expect(spatial.has("scene-0")).toBe(false);
      if (boundary === "legacy") expect(spatial.has("scene-1")).toBe(false);
      expect(spatial.has("scene-2")).toBe(true);
    },
  );

  it("rejects duplicated, missing and out-of-range slot assignments", () => {
    const manifest = fixture();
    const scene = effectiveScene(manifest.scenes[0]!);
    if (scene.type !== "diagram") throw Error("Unexpected fixture");
    const spatial = technicalSpatialLayout(manifest).get(scene.id)!;
    for (const slots of [
      [0, 0, 1],
      [0, 1],
      [0, 1, 99],
    ])
      expect(() =>
        layoutObjectDiagram(scene.props, manifest.format, "animated", {
          ...spatial,
          slots,
        }),
      ).toThrow("Invalid derived technical spatial slots");
  });
});
