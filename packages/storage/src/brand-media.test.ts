import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  BrandPresetSchema,
  BrandRenderPlanSchema,
  JobInputSchema,
  ProjectRevisionSchema,
  VideoManifestSchema,
  resolveBrandTiming,
} from "@framepilot/schemas";
import presetInput from "../../../examples/brand-preset.json" with { type: "json" };
import briefInput from "../../../examples/creative-brief.json" with { type: "json" };
import videoInput from "../../../examples/video-fixture-props.json" with { type: "json" };
import { artifactHash } from "./cache.ts";
import { matchBrandMediaCheckpoints } from "./brand-media.ts";

function fixture() {
  const preset = BrandPresetSchema.parse(presetInput);
  const scene = {
    ...videoInput.manifest.scenes[0]!.scene,
    narration: "A measured narration.",
  };
  const asset = {
    schemaVersion: 1,
    id: "fixture-audio",
    kind: "audio",
    mimeType: "audio/wav",
    durationMs: 2000,
    sizeBytes: 96044,
    sha256: "a".repeat(64),
    createdAt: "2026-12-04T10:00:00.000Z",
    provenance: { source: "built-in" },
  };
  const cues = [
    { id: "cue-1", startMs: 0, endMs: 2000, text: scene.narration },
  ];
  const content = VideoManifestSchema.parse({
    ...videoInput.manifest,
    theme: preset.theme,
    assets: [asset],
    scenes: [
      {
        ...videoInput.manifest.scenes[0],
        scene,
        audioAssetId: asset.id,
        audioDurationMs: asset.durationMs,
        captions: cues,
      },
    ],
  });
  const plan = BrandRenderPlanSchema.parse({
    schemaVersion: 1,
    kind: "brand-render-plan",
    content,
    preset,
    ...resolveBrandTiming(content, preset),
  });
  const revision = ProjectRevisionSchema.parse({
    schemaVersion: 1,
    id: content.revisionId,
    projectId: content.projectId,
    revisionNumber: 1,
    status: "approved",
    brief: { ...briefInput, themeId: preset.theme.id },
    storyboard: {
      schemaVersion: 1,
      title: content.title,
      themeId: preset.theme.id,
      format: content.format,
      scenes: [scene],
    },
    createdAt: asset.createdAt,
    approvedAt: asset.createdAt,
  });
  const job = JobInputSchema.parse({
    schemaVersion: 1,
    projectId: revision.projectId,
    revisionId: revision.id,
    kind: "prepare-brand-media",
    presetId: preset.theme.id,
    presetVersion: preset.revision,
    presetSha256: artifactHash(preset),
    narrationSettings: { voiceId: "af_sarah", speed: 1 },
  });
  if (job.kind !== "prepare-brand-media") throw new Error("Wrong fixture job.");
  const narrationHash = createHash("sha256")
    .update(scene.narration)
    .digest("hex");
  const common = {
    schemaVersion: 1,
    sceneId: scene.id,
    narrationHash,
    language: briefInput.language,
  };
  const row = {
    scene_id: scene.id,
    speech: { ...common, ...job.narrationSettings, asset },
    captions: {
      ...common,
      audioAssetId: asset.id,
      audioSha256: asset.sha256,
      audioDurationMs: asset.durationMs,
      cues,
    },
  };
  return { plan, revision, job, row };
}

describe("branded media checkpoint binding", () => {
  it("accepts exact registered narration, settings and cues", () => {
    const { plan, revision, job, row } = fixture();
    expect(() =>
      matchBrandMediaCheckpoints(plan, revision, job, [row]),
    ).not.toThrow();
  });

  it("rejects missing, duplicate and unrelated scene checkpoints", () => {
    const { plan, revision, job, row } = fixture();
    for (const rows of [[], [row, row], [{ ...row, scene_id: "different" }]])
      expect(() =>
        matchBrandMediaCheckpoints(plan, revision, job, rows),
      ).toThrow();
  });

  it("rejects mismatched preset hash or historical version", () => {
    const { plan, revision, job, row } = fixture();
    for (const patch of [
      { presetSha256: "0".repeat(64) },
      { presetVersion: 2 },
      { revisionId: "another" },
    ])
      expect(() =>
        matchBrandMediaCheckpoints(plan, revision, { ...job, ...patch }, [row]),
      ).toThrow();
  });

  it("rejects stale voice, speed and narration records", () => {
    const { plan, revision, job, row } = fixture();
    for (const patch of [
      { speed: 1.15 },
      { voiceId: "af_heart" },
      { narrationHash: "0".repeat(64) },
      { language: "de" },
      { asset: { ...row.speech.asset, sha256: "b".repeat(64) } },
    ])
      expect(() =>
        matchBrandMediaCheckpoints(plan, revision, job, [
          { ...row, speech: { ...row.speech, ...patch } },
        ]),
      ).toThrow(/checkpoint differs/);
  });

  it("rejects changed audio identity and changed cue text", () => {
    const { plan, revision, job, row } = fixture();
    for (const patch of [
      { audioAssetId: "different" },
      { audioSha256: "b".repeat(64) },
      { audioDurationMs: 1000 },
      { cues: [{ ...row.captions.cues[0], text: "Changed" }] },
    ])
      expect(() =>
        matchBrandMediaCheckpoints(plan, revision, job, [
          { ...row, captions: { ...row.captions, ...patch } },
        ]),
      ).toThrow(/checkpoint differs/);
  });
});
