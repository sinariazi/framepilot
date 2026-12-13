import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  VideoManifestSchema,
  replaceSceneCaptions,
  type IllustratedChoreographyV1,
  type IllustratedCompositionV1,
  type VideoManifest,
} from "@framepilot/schemas";
import { illustratedContinuity } from "./illustrated-continuity.ts";
import { compileIllustratedMotionV1 } from "./illustrated-motion-v1.ts";
import { IllustratedCompositionVisualV1 } from "./IllustratedCompositionVisualV1.tsx";
import { layoutIllustratedCompositionV1 } from "./illustrated-layout-v1.ts";
import { splitIllustratedNarration } from "./narrated-illustration-contracts.ts";
import theme from "../../../examples/theme.json";

function fixture(): VideoManifest {
  const composition: IllustratedCompositionV1 = {
    version: 1,
    packVersion: 1,
    title: "Time and emotion",
    layout: "character-story",
    objects: [
      { id: "person", kind: "person", label: "Person" },
      { id: "clock", kind: "clock", label: "Time" },
    ],
    relationships: [{ from: "person", to: "clock" }],
  };
  const assets = Array.from({ length: 3 }, (_, i) => ({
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
  const scenes = assets.map((asset, i) => {
    const sceneId = "scene-" + i;
    const narration = [
      "The person feels relief as time passes.",
      "The waiting interval ends.",
      "Consider the result.",
    ][i]!;
    const captions = [
      { id: "a", startMs: 0, endMs: 1000, text: narration },
      { id: "b", startMs: 1000, endMs: 2000, text: "Consider this." },
    ];
    const anchor = { startCaptionId: "a", endCaptionId: "a" };
    const cues: IllustratedChoreographyV1["cues"] =
      i === 0
        ? [
            {
              ...anchor,
              id: "happy",
              objectId: "person",
              type: "appearance",
              appearance: {
                kind: "person",
                expression: "happy",
                pose: "neutral",
              },
            },
            {
              ...anchor,
              id: "running",
              objectId: "clock",
              type: "appearance",
              appearance: { kind: "clock", state: "running" },
            },
            { ...anchor, id: "pulse", objectId: "person", type: "pulse" },
          ]
        : i === 1
          ? [
              {
                id: "stop",
                objectId: "clock",
                startCaptionId: "b",
                endCaptionId: "b",
                type: "appearance",
                appearance: { kind: "clock", state: "idle" },
              },
            ]
          : [{ ...anchor, id: "focus", objectId: "person", type: "highlight" }];
    return {
      scene: {
        id: sceneId,
        type: "illustrated-composition",
        estimatedDurationSec: 2,
        narration,
        props: composition,
      },
      startFrame: i * 60,
      durationInFrames: 60,
      audioAssetId: asset.id,
      audioDurationMs: 2000,
      captions,
      assetIds: [],
      transition: { type: "cut" },
      illustratedMotion: {
        origin: "ai",
        model: "gemma4:12b",
        narration,
        promptVersion: "illustrated-motion-v1/compact-local-v1",
        timingPrecision: "caption-segment",
        continuity: "adjacent-identical-roster-v1",
        source: {
          version: 1,
          revisionId: "revision",
          sceneId,
          audioAssetId: asset.id,
          audioSha256: asset.sha256,
          audioDurationMs: 2000,
          fps: 30,
          durationInFrames: 60,
          captions,
          composition,
          cues,
        },
      },
    };
  });
  return VideoManifestSchema.parse({
    schemaVersion: 1,
    id: "manifest",
    projectId: "project",
    revisionId: "revision",
    title: "Continuity",
    format: { width: 1920, height: 1080, fps: 30 },
    theme,
    durationInFrames: 180,
    componentVersion: "0.1.0",
    seed: 42,
    assets,
    scenes,
  });
}
function motionAt(manifest: VideoManifest, index: number, frame: number) {
  const entry = manifest.scenes[index]!;
  return compileIllustratedMotionV1(
    entry.illustratedMotion!.source,
    illustratedContinuity(manifest).get(entry.scene.id),
  ).at(frame);
}

describe("versioned measured illustrated continuity", () => {
  it("carries terminal appearance and clock phase, not transient emphasis, deterministically", () => {
    const manifest = fixture();
    const before = structuredClone(manifest);
    const start = motionAt(manifest, 1, 0);
    expect(start[0]!.appearance).toEqual({
      kind: "person",
      expression: "happy",
      pose: "neutral",
    });
    expect(start[0]).toMatchObject({
      scale: 1,
      rotation: 0,
      shake: 0,
      emphasis: 0,
    });
    expect(start[1]).toMatchObject({
      appearance: { kind: "clock", state: "running" },
      clockAngle: 360,
    });
    expect(motionAt(manifest, 1, 30)[1]).toMatchObject({
      appearance: { kind: "clock", state: "idle" },
      clockAngle: 540,
    });
    expect(motionAt(manifest, 2, 0)[1]!.clockAngle).toBe(540);
    expect(motionAt(manifest, 2, 59)[1]!.clockAngle).toBe(540);
    expect(motionAt(manifest, 1, 0)).toEqual(start);
    expect(manifest).toEqual(before);
  });

  it("retains geometry in both formats and renders the inherited appearance at frame zero", () => {
    const manifest = fixture();
    const entry = manifest.scenes[1]!;
    const source = entry.illustratedMotion!.source;
    for (const format of [
      manifest.format,
      { width: 1080, height: 1920, fps: 30 } as const,
    ]) {
      expect(
        layoutIllustratedCompositionV1(source.composition, format),
      ).toEqual(
        layoutIllustratedCompositionV1(
          manifest.scenes[0]!.illustratedMotion!.source.composition,
          format,
        ),
      );
      const markup = renderToStaticMarkup(
        createElement(IllustratedCompositionVisualV1, {
          input: source.composition,
          format,
          theme: manifest.theme,
          choreography: source,
          frame: 0,
          initial: illustratedContinuity(manifest).get(entry.scene.id),
        }),
      );
      expect(markup).toContain('data-expression="happy"');
      expect(markup).toContain('data-state="running"');
    }
    const split = splitIllustratedNarration(manifest, "burned-in");
    expect(illustratedContinuity(split.narration)).toEqual(
      illustratedContinuity(manifest),
    );
  });

  it("honors explicit resets and carries only unspecified appearance", () => {
    const manifest = fixture();
    const entry = manifest.scenes[1]!;
    const scene = entry.scene;
    if (scene.type !== "illustrated-composition")
      throw Error("Invalid fixture");
    scene.props.objects[0]!.appearance = {
      kind: "person",
      expression: "sad",
      pose: "concerned",
    };
    entry.illustratedMotion!.source.composition = structuredClone(scene.props);
    const next = VideoManifestSchema.parse(manifest);
    expect(
      illustratedContinuity(next)
        .get(scene.id)
        ?.map((s) => s.id),
    ).toEqual(["clock"]);
    expect(motionAt(next, 1, 0)[0]!.appearance).toEqual(
      scene.props.objects[0]!.appearance,
    );
  });

  it("resets on unmarked historical bindings, changed labels and unrelated scenes", () => {
    for (const mode of ["legacy", "label", "interrupt"]) {
      const manifest = fixture();
      const entry = manifest.scenes[1]!;
      if (mode === "legacy") {
        delete entry.illustratedMotion!.continuity;
      } else if (mode === "label") {
        if (entry.scene.type !== "illustrated-composition")
          throw Error("Invalid fixture");
        entry.scene.props.objects[0]!.label = "Different person";
        entry.illustratedMotion!.source.composition = structuredClone(
          entry.scene.props,
        );
      } else {
        delete entry.illustratedMotion;
        entry.scene = {
          id: entry.scene.id,
          type: "typography",
          narration: entry.scene.narration,
          estimatedDurationSec: 2,
          props: { headline: "New section", animation: "fade-up" },
        };
      }
      const next = VideoManifestSchema.parse(manifest);
      expect(illustratedContinuity(next).size).toBe(0);
      expect(motionAt(next, 2, 0)[0]!.appearance).toBeUndefined();
    }
  });

  it("recalculates downstream clock phase from timing-only edits without rewriting other bindings", () => {
    const manifest = fixture();
    const entry = manifest.scenes[0]!;
    const captions = entry.captions.map((cue, i) =>
      i === 0 ? { ...cue, startMs: 500 } : cue,
    );
    const edited = replaceSceneCaptions(
      manifest,
      { expectedManifestId: manifest.id, sceneId: entry.scene.id, captions },
      "retimed",
    );
    expect(edited.scenes[1]).toEqual(manifest.scenes[1]);
    expect(motionAt(edited, 1, 0)[1]!.clockAngle).toBe(270);
    expect(motionAt(edited, 2, 0)[1]!.clockAngle).toBe(450);
    expect(motionAt(manifest, 2, 0)[1]!.clockAngle).toBe(540);
  });
});
