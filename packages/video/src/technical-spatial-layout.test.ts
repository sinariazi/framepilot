import { describe, expect, it, vi } from "vitest";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ObjectDiagramVisual } from "./ObjectDiagramVisual.tsx";
import {
  bindArchitectureArtwork,
  bindChoreography,
  effectiveScene,
  resolveTechnicalContinuity,
  TECHNICAL_CONTINUITY_VERSION,
  TECHNICAL_TOPOLOGY_VERSION,
  TECHNICAL_ENTRANCE_VERSION,
  TECHNICAL_LIFECYCLE_VERSION,
  TECHNICAL_DISCONNECT_VERSION,
  TECHNICAL_CAUSAL_VERSION,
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

// Static markup tests do not mount a Remotion Composition. Substitute only
// the image-loading boundary; keep the real SVG, layout, state evaluator,
// asset URL selection and all assertions. Real image loading and media output
// belong to the existing browser/render acceptance, not this unit test.
vi.mock("remotion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("remotion")>();
  return {
    ...actual,
    Img: ({ src, alt, style }: ComponentProps<typeof actual.Img>) =>
      createElement("img", { src, alt, style }),
  };
});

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

describe("caption-anchored technical entrances", () => {
  function animatedFixture(format: VideoFormat) {
    let manifest = fixture(format);
    // Rebind the existing test-only graph in order, preserving its frozen
    // geometry and using explicit caption anchors rather than inferred time.
    for (const [i, entry] of manifest.scenes.entries()) {
      // Remove only the selected binding before editing its caption source.
      if (i === 1 || i === 3) {
        const captions = structuredClone(entry.captions);
        const narration =
          i === 1
            ? "Server 3 is added."
            : "Server 4 joins and receives traffic.";
        captions[0]!.text = narration;
        if (i === 1) captions[0]!.startMs = 300;
        manifest = VideoManifestSchema.parse({
          ...manifest,
          scenes: manifest.scenes.map((item) =>
            item.scene.id === entry.scene.id
              ? {
                  ...item,
                  choreography: undefined,
                  captions,
                  scene: { ...item.scene, narration },
                }
              : item,
          ),
        });
      }
      const anchor = { startCaptionId: "cue", endCaptionId: "cue" };
      const cues =
        i === 0
          ? [{ ...anchor, type: "state", nodeId: "a", status: "failed" }]
          : i === 1
            ? [{ ...anchor, type: "enter", nodeId: "c" }]
            : i === 2
              ? [{ ...anchor, type: "highlight", nodeId: "b" }]
              : [
                  { ...anchor, type: "enter", nodeId: "d" },
                  { ...anchor, type: "packet", edge: "lb:d" },
                ];
      manifest = bindChoreography(
        manifest,
        entry.scene.id,
        { cues },
        {
          origin: "creator",
          continuity: TECHNICAL_ENTRANCE_VERSION,
        },
      );
    }
    return manifest;
  }

  it.each(formats)(
    "evaluates new nodes at measured anchors without repositioning survivors at $width px",
    (format) => {
      const manifest = animatedFixture(format);
      const states = resolveTechnicalContinuity(manifest.scenes).starts;
      const spatial = technicalSpatialLayout(manifest);
      expect([...spatial.values()].map((item) => item.entranceTargets)).toEqual(
        [[], ["c"], [], ["d"]],
      );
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
      const first = engines[0]!.at(59);
      const scaled = engines[1]!;
      expect(scaled.at(0).nodes.find((node) => node.id === "c")?.opacity).toBe(
        0,
      );
      const beforeEntrance = scaled.at(8);
      expect(
        beforeEntrance.nodes.find((node) => node.id === "c")?.opacity,
      ).toBe(0);
      expect(
        scaled.at(8).edges.find((edge) => edge.id === "lb:c")?.opacity,
      ).toBe(0);
      expect(
        scaled.at(9).nodes.find((node) => node.id === "c")?.opacity,
      ).toBeCloseTo(1 / 51);
      expect(scaled.at(59).nodes.find((node) => node.id === "c")?.opacity).toBe(
        1,
      );
      expect(scaled.at(0).nodes.find((node) => node.id === "a")).toMatchObject({
        status: "failed",
        opacity: 1,
        rect: first.nodes.find((node) => node.id === "a")!.rect,
      });
      for (const frame of [0, 9, 59]) {
        expect(
          scaled.at(frame).nodes.find((node) => node.id === "lb")?.rect,
        ).toEqual(first.nodes.find((node) => node.id === "lb")?.rect);
        expect(
          scaled.at(frame).edges.find((edge) => edge.id === "lb:b")?.points,
        ).toEqual(first.edges.find((edge) => edge.id === "lb:b")?.points);
      }
      const replacement = engines[3]!;
      expect(
        replacement.at(29).nodes.find((node) => node.id === "d")?.opacity,
      ).toBe(1);
      expect(
        replacement.at(29).edges.find((edge) => edge.id === "lb:d")?.packet,
      ).toBeNull();
      expect(
        replacement.at(30).edges.find((edge) => edge.id === "lb:d")?.packet
          ?.progress,
      ).toBe(0);
      expect(
        replacement.at(59).edges.find((edge) => edge.id === "lb:d")?.packet
          ?.progress,
      ).toBe(1);
      expect(
        replacement.at(30).nodes.find((node) => node.id === "d")?.status,
      ).toBeUndefined();
      expect(
        replacement.at(30).nodes.find((node) => node.id === "d")?.rect,
      ).toEqual(first.nodes.find((node) => node.id === "a")?.rect);
      expect(replacement.at(0).nodes.some((node) => node.id === "a")).toBe(
        false,
      );
      expect(scaled.at(8)).toEqual(beforeEntrance);
      const split = splitIllustratedNarration(manifest, "burned-in");
      expect(technicalSpatialLayout(split.narration)).toEqual(spatial);
    },
  );

  it("fails closed if the renderer is not supplied with measured entrance targets", () => {
    const manifest = animatedFixture(formats[0]!);
    const entry = manifest.scenes[1]!;
    const scene = effectiveScene(entry);
    if (scene.type !== "diagram") throw Error("Unexpected fixture");
    const states = resolveTechnicalContinuity(manifest.scenes).starts;
    const input = {
      diagram: scene.props,
      plan: entry.choreography!.objectAnimation.plan,
    };
    expect(() =>
      compileObjectAnimation(
        input,
        manifest.format,
        entry.durationInFrames,
        states.get(scene.id),
      ),
    ).toThrow("fixed visible nodes");
    const spatial = technicalSpatialLayout(manifest).get(scene.id)!;
    expect(() =>
      compileObjectAnimation(
        input,
        manifest.format,
        entry.durationInFrames,
        states.get(scene.id),
        { ...spatial, entranceTargets: [] },
      ),
    ).toThrow("Only newly introduced technical nodes");
  });
});

describe("caption-anchored technical lifecycle", () => {
  function lifecycleFixture(format: VideoFormat) {
    const source = fixture(format);
    const narration = [
      "Server 1 fails.",
      "Server 3 joins. Connect it and forward a request. Remove Server 1.",
      "Server 2 remains.",
      "Server 4 joins. Connect it and forward a request.",
    ];
    let manifest = VideoManifestSchema.parse({
      ...source,
      scenes: source.scenes.map((entry, i) => ({
        ...entry,
        choreography: undefined,
        scene: { ...entry.scene, narration: narration[i]! },
        captions: [
          {
            ...entry.captions[0]!,
            startMs: i === 1 ? 200 : 0,
            text: narration[i]!,
          },
        ],
      })),
    });
    const anchor = { startCaptionId: "cue", endCaptionId: "cue" };
    const cues = [
      [{ ...anchor, type: "state", nodeId: "a", status: "failed" }],
      [
        { ...anchor, type: "enter", nodeId: "c" },
        { ...anchor, type: "draw", edge: "lb:c" },
        { ...anchor, type: "packet", edge: "lb:c" },
        { ...anchor, type: "exit", nodeId: "a" },
      ],
      [{ ...anchor, type: "highlight", nodeId: "b" }],
      [
        { ...anchor, type: "enter", nodeId: "d" },
        { ...anchor, type: "draw", edge: "lb:d" },
        { ...anchor, type: "packet", edge: "lb:d" },
      ],
    ];
    for (const [i, entry] of manifest.scenes.entries()) {
      manifest = bindChoreography(
        manifest,
        entry.scene.id,
        { cues: cues[i]! },
        {
          origin: "creator",
          continuity: TECHNICAL_LIFECYCLE_VERSION,
        },
      );
    }
    return manifest;
  }

  it.each(formats)(
    "retains geometry while evaluating entrances, draws, packets and exits at $width px",
    (format) => {
      const manifest = lifecycleFixture(format);
      const before = structuredClone(manifest);
      const states = resolveTechnicalContinuity(manifest.scenes).starts;
      const spatial = technicalSpatialLayout(manifest);
      expect(spatial.get("scene-1")?.lifecycle).toEqual({
        exitTargets: ["a"],
        drawTargets: ["lb:c"],
      });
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
      const [enter, draw, packet, exit] =
        manifest.scenes[1]!.choreography!.objectAnimation.plan.events;
      const engine = engines[1]!;
      const node = (frame: number, id: string) =>
        engine.at(frame).nodes.find((node) => node.id === id);
      const edge = (frame: number, id: string) =>
        engine.at(frame).edges.find((edge) => edge.id === id);
      expect(node(0, "c")?.opacity).toBe(0);
      expect(node(0, "a")).toMatchObject({ status: "failed", opacity: 1 });
      expect(node(enter!.endFrame - 1, "c")?.opacity).toBe(1);
      expect(edge(draw!.startFrame - 1, "lb:c")).toMatchObject({
        progress: 0,
        opacity: 0,
        packet: null,
      });
      expect(edge(draw!.startFrame, "lb:c")?.progress).toBeGreaterThan(0);
      expect(edge(draw!.endFrame - 1, "lb:c")).toMatchObject({
        progress: 1,
        packet: null,
      });
      expect(edge(packet!.startFrame, "lb:c")?.packet?.progress).toBe(0);
      expect(edge(packet!.endFrame - 1, "lb:c")?.packet?.progress).toBe(1);
      expect(node(exit!.startFrame - 1, "a")?.opacity).toBe(1);
      expect(node(exit!.startFrame, "a")?.opacity).toBeLessThan(1);
      expect(edge(exit!.startFrame, "lb:a")?.opacity).toBe(
        node(exit!.startFrame, "a")?.opacity,
      );
      expect(node(exit!.endFrame - 1, "a")?.opacity).toBe(0);
      expect(edge(exit!.endFrame - 1, "lb:a")?.opacity).toBe(0);
      const first = engines[0]!.at(59);
      const after = engines[2]!.at(0);
      for (const frame of [
        0,
        enter!.startFrame,
        draw!.startFrame,
        packet!.startFrame,
        exit!.startFrame,
        59,
      ]) {
        expect(node(frame, "lb")?.rect).toEqual(
          first.nodes.find((node) => node.id === "lb")?.rect,
        );
        expect(edge(frame, "lb:b")?.points).toEqual(
          first.edges.find((edge) => edge.id === "lb:b")?.points,
        );
      }
      expect(after.nodes.some((node) => node.id === "a")).toBe(false);
      expect(after.nodes.find((node) => node.id === "c")?.rect).toEqual(
        node(59, "c")?.rect,
      );
      expect(
        engines[3]!.at(59).nodes.find((node) => node.id === "d"),
      ).toMatchObject({
        opacity: 1,
        rect: first.nodes.find((node) => node.id === "a")!.rect,
      });
      expect(
        engines[3]!.at(59).nodes.find((node) => node.id === "d")?.status,
      ).toBeUndefined();
      const snapshot = engine.at(draw!.startFrame);
      engine.at(59);
      expect(engine.at(draw!.startFrame)).toEqual(snapshot);
      expect(
        technicalSpatialLayout(
          splitIllustratedNarration(manifest, "burned-in").narration,
        ),
      ).toEqual(spatial);
      expect(manifest).toEqual(before);
    },
  );

  it("fails closed when the frame evaluator lacks the derived lifecycle permissions", () => {
    const manifest = lifecycleFixture(formats[0]!);
    const entry = manifest.scenes[1]!;
    const scene = effectiveScene(entry);
    if (scene.type !== "diagram") throw Error("Unexpected fixture");
    const states = resolveTechnicalContinuity(manifest.scenes).starts;
    const spatial = technicalSpatialLayout(manifest).get(scene.id)!;
    const input = {
      diagram: scene.props,
      plan: entry.choreography!.objectAnimation.plan,
    };
    expect(() =>
      compileObjectAnimation(
        input,
        manifest.format,
        entry.durationInFrames,
        states.get(scene.id),
        {
          ...spatial,
          lifecycle: undefined,
        },
      ),
    ).toThrow("fixed visible nodes");
    expect(() =>
      compileObjectAnimation(
        input,
        manifest.format,
        entry.durationInFrames,
        states.get(scene.id),
        {
          ...spatial,
          lifecycle: { exitTargets: [], drawTargets: ["lb:c"] },
        },
      ),
    ).toThrow("Only departing technical nodes");
  });
});

describe("caption-anchored route disconnection", () => {
  function disconnectedFixture(format: VideoFormat) {
    const source = fixture(format);
    const narration = [
      "Server 1 fails. A final request goes to Server 2. Disconnect that route.",
      "Server 3 joins and receives traffic.",
      "Server 2 remains.",
      "Server 4 joins and receives traffic.",
    ];
    let manifest = VideoManifestSchema.parse({
      ...source,
      scenes: source.scenes.map((entry, i) => {
        const scene = entry.scene;
        if (scene.type !== "diagram" || !("objectVersion" in scene.props))
          throw Error("Unexpected fixture");
        return {
          ...entry,
          choreography: undefined,
          scene: {
            ...scene,
            narration: narration[i]!,
            props: {
              ...scene.props,
              edges:
                i === 0
                  ? scene.props.edges
                  : scene.props.edges.filter((edge) => edge.to !== "b"),
            },
          },
          captions: [{ ...entry.captions[0]!, text: narration[i]! }],
        };
      }),
    });
    const anchor = { startCaptionId: "cue", endCaptionId: "cue" };
    const cues = [
      [
        { ...anchor, type: "state", nodeId: "a", status: "failed" },
        { ...anchor, type: "packet", edge: "lb:b" },
        { ...anchor, type: "disconnect", edge: "lb:b" },
      ],
      [
        { ...anchor, type: "enter", nodeId: "c" },
        { ...anchor, type: "packet", edge: "lb:c" },
      ],
      [{ ...anchor, type: "highlight", nodeId: "b" }],
      [
        { ...anchor, type: "enter", nodeId: "d" },
        { ...anchor, type: "packet", edge: "lb:d" },
      ],
    ];
    for (const [i, entry] of manifest.scenes.entries()) {
      manifest = bindChoreography(
        manifest,
        entry.scene.id,
        { cues: cues[i]! },
        {
          origin: "creator",
          continuity: TECHNICAL_DISCONNECT_VERSION,
        },
      );
    }
    return manifest;
  }

  it.each(formats)(
    "removes only the selected route at its measured anchor at $width px",
    (format) => {
      const manifest = disconnectedFixture(format);
      const before = structuredClone(manifest);
      const states = resolveTechnicalContinuity(manifest.scenes).starts;
      const spatial = technicalSpatialLayout(manifest);
      expect(spatial.get("scene-0")?.lifecycle?.disconnectTargets).toEqual([
        "lb:b",
      ]);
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
      const engine = engines[0]!;
      const start = engine.at(0);
      const route = (frame: number) =>
        engine.at(frame).edges.find((edge) => edge.id === "lb:b")!;
      expect(route(20).packet?.progress).toBe(0);
      expect(route(39).packet?.progress).toBe(1);
      expect(route(39).progress).toBe(1);
      expect(route(40)).toMatchObject({ progress: 0.95, packet: null });
      expect(route(50).progress).toBeLessThan(route(40).progress);
      expect(route(59)).toMatchObject({
        progress: 0,
        opacity: 0,
        packet: null,
      });
      for (const frame of [20, 39, 40, 50, 59]) {
        const current = engine.at(frame);
        for (const id of ["lb", "b"]) {
          expect(current.nodes.find((node) => node.id === id)).toMatchObject({
            opacity: 1,
            rect: start.nodes.find((node) => node.id === id)!.rect,
          });
        }
        expect(current.edges.find((edge) => edge.id === "lb:a")).toMatchObject({
          progress: 1,
          opacity: 1,
          blocked: true,
          points: start.edges.find((edge) => edge.id === "lb:a")!.points,
        });
        expect(route(frame).points).toEqual(route(0).points);
      }
      const next = engines[1]!.at(0);
      expect(next.edges.some((edge) => edge.id === "lb:b")).toBe(false);
      expect(next.nodes.find((node) => node.id === "b")).toMatchObject({
        opacity: 1,
        rect: start.nodes.find((node) => node.id === "b")!.rect,
      });
      expect(next.nodes.find((node) => node.id === "a")?.status).toBe("failed");
      const snapshot = route(40);
      engine.at(59);
      expect(route(40)).toEqual(snapshot);
      expect(
        technicalSpatialLayout(
          splitIllustratedNarration(manifest, "burned-in").narration,
        ),
      ).toEqual(spatial);
      expect(manifest).toEqual(before);
    },
  );

  it("fails closed when the derived route permission is missing", () => {
    const manifest = disconnectedFixture(formats[0]!);
    const entry = manifest.scenes[0]!;
    const scene = effectiveScene(entry);
    if (scene.type !== "diagram") throw Error("Unexpected fixture");
    const states = resolveTechnicalContinuity(manifest.scenes).starts;
    const spatial = technicalSpatialLayout(manifest).get(scene.id)!;
    const input = {
      diagram: scene.props,
      plan: entry.choreography!.objectAnimation.plan,
    };
    expect(() =>
      compileObjectAnimation(
        input,
        manifest.format,
        entry.durationInFrames,
        states.get(scene.id),
        {
          ...spatial,
          lifecycle: {
            exitTargets: [],
            drawTargets: [],
            disconnectTargets: [],
          },
        },
      ),
    ).toThrow("Only departing routes");
  });
});

describe("causal recovery across technical scenes", () => {
  function recoveryFixture(format: VideoFormat) {
    const source = fixture(format);
    const first = source.scenes[0]!;
    if (first.scene.type !== "diagram") throw Error("Unexpected fixture");
    const narrations = [
      "Server 1 fails and the gateway routes traffic to Server 2.",
      "The load balancer enters a trial and sends a limited probe to Server 1.",
      "The trial succeeds. Server 1 is ready again.",
      "Ordinary traffic resumes to Server 1.",
    ];
    let manifest = VideoManifestSchema.parse({
      ...source,
      scenes: source.scenes.map((entry, i) => ({
        ...entry,
        choreography: undefined,
        architectureArtwork: first.architectureArtwork,
        scene: {
          ...first.scene,
          id: entry.scene.id,
          narration: narrations[i]!,
        },
        captions: [{ ...entry.captions[0]!, text: narrations[i]! }],
      })),
    });
    const anchor = { startCaptionId: "cue", endCaptionId: "cue" };
    const cues = [
      [
        { ...anchor, type: "state", nodeId: "a", status: "failed" },
        { ...anchor, type: "packet", edge: "lb:b" },
      ],
      [
        { ...anchor, type: "state", nodeId: "lb", status: "trial" },
        { ...anchor, type: "probe", edge: "lb:a" },
      ],
      [
        { ...anchor, type: "state", nodeId: "lb", status: "succeeded" },
        { ...anchor, type: "state", nodeId: "a", status: "ready" },
      ],
      [{ ...anchor, type: "packet", edge: "lb:a" }],
    ];
    for (const [i, entry] of manifest.scenes.entries()) {
      manifest = bindChoreography(
        manifest,
        entry.scene.id,
        { cues: cues[i]! },
        {
          origin: "creator",
          continuity: TECHNICAL_CAUSAL_VERSION,
        },
      );
    }
    return manifest;
  }

  it.each(formats)(
    "renders the failure, redistribution, trial, result and resumed traffic independently at $width px",
    (format) => {
      const manifest = recoveryFixture(format);
      const original = structuredClone(manifest);
      const states = resolveTechnicalContinuity(manifest.scenes).starts;
      const spatial = technicalSpatialLayout(manifest);
      expect(states.get("scene-2")).toEqual([
        { nodeId: "a", status: "failed" },
        { nodeId: "lb", status: "trial", probeCompleted: true },
      ]);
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
      const failure = engines[0]!.at(40);
      expect(failure.edges.find((edge) => edge.id === "lb:a")).toMatchObject({
        blocked: true,
        packet: null,
      });
      expect(
        failure.edges.find((edge) => edge.id === "lb:b")?.packet,
      ).toBeTruthy();
      const waiting = engines[1]!.at(29);
      expect(waiting.nodes.find((node) => node.id === "lb")?.status).toBe(
        "trial",
      );
      expect(waiting.edges.find((edge) => edge.id === "lb:b")).toMatchObject({
        blocked: true,
        packet: null,
      });
      const probe = engines[1]!.at(59);
      const entry = manifest.scenes[1]!;
      const scene = effectiveScene(entry);
      if (scene.type !== "diagram") throw Error("Unexpected fixture");
      const diagram = scene.props;
      if (!("objectVersion" in diagram))
        throw Error("Expected semantic object diagram fixture");
      const markup = (frame: number) =>
        renderToStaticMarkup(
          createElement(ObjectDiagramVisual, {
            diagram,
            theme: manifest.theme,
            format,
            frame,
            durationInFrames: entry.durationInFrames,
            animationPlan: entry.choreography!.objectAnimation.plan,
            technicalState: states.get(scene.id),
            technicalSpatial: spatial.get(scene.id),
          }),
        );
      expect(markup(29)).not.toContain("data-object-packet");
      expect(markup(59)).toContain('data-packet-kind="probe"');
      expect(markup(59)).toContain('data-object-status="failed"');
      expect(
        probe.edges.find((edge) => edge.id === "lb:a")?.packet,
      ).toMatchObject({ kind: "probe", progress: 1 });
      expect(probe.nodes.find((node) => node.id === "a")?.status).toBe(
        "failed",
      );
      expect(probe.nodes.find((node) => node.id === "lb")?.status).toBe(
        "trial",
      );
      expect(
        engines[2]!.at(0).edges.find((edge) => edge.id === "lb:a")?.blocked,
      ).toBe(true);
      const ready = engines[2]!.at(59);
      expect(ready.nodes.find((node) => node.id === "a")?.status).toBe("ready");
      expect(ready.nodes.find((node) => node.id === "lb")?.status).toBe(
        "succeeded",
      );
      expect(
        engines[3]!.at(59).edges.find((edge) => edge.id === "lb:a")?.packet
          ?.progress,
      ).toBe(1);
      expect(
        engines[3]!.at(59).edges.find((edge) => edge.id === "lb:a")?.blocked,
      ).toBeUndefined();
      for (const frame of [failure, waiting, probe, ready, engines[3]!.at(0)]) {
        for (const node of frame.nodes)
          expect(node.rect).toEqual(
            failure.nodes.find((item) => item.id === node.id)?.rect,
          );
      }
      engines[1]!.at(0);
      expect(engines[1]!.at(59)).toEqual(probe);
      expect(manifest).toEqual(original);
    },
  );
});
