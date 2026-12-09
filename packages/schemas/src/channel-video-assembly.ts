import { z } from "zod";
import { ChannelProfileRefV1Schema } from "./channel-profile.ts";
import {
  FormatSchema,
  FrameDurationSchema,
  FrameIndexSchema,
  IdSchema,
  LIMITS,
  TimestampSchema,
} from "./primitives.ts";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const samples = z
  .number()
  .int()
  .nonnegative()
  .max(LIMITS.maxVideoSeconds * 24000);

export const ChannelVideoSceneReferenceV1Schema = z.strictObject({
  sceneId: IdSchema,
  id: IdSchema,
  narrationReceiptSha256: digest,
  directorSha256: digest,
  sceneSha256: digest,
});

const timelineEntry = ChannelVideoSceneReferenceV1Schema.extend({
  startFrame: FrameIndexSchema,
  durationInFrames: FrameDurationSchema,
  audioAssetId: IdSchema,
  audioSha256: digest,
  captionSha256: digest,
  audioStartSample: samples,
  audioSamples: samples.min(1),
  silenceSamples: samples,
});

// A cut-only timeline. Scene-relative caption timing remains in the exact
// authenticated artifact. No implicit transitions, intro/outro or music.
export const ChannelVideoManifestV1Schema = z
  .strictObject({
    version: z.literal(1),
    kind: z.literal("channel-video-cut"),
    projectId: IdSchema,
    revisionId: IdSchema,
    revisionSha256: digest,
    profile: ChannelProfileRefV1Schema,
    profileSha256: digest,
    editVersion: z.number().int().positive(),
    format: FormatSchema,
    audioSampleRate: z.literal(24000),
    captionMode: z.enum(["burned-in", "sidecar"]),
    durationInFrames: FrameDurationSchema,
    totalAudioSamples: samples.min(1),
    scenes: z.array(timelineEntry).min(1).max(LIMITS.maxScenes),
  })
  .superRefine((manifest, ctx) => {
    const samplesPerFrame = 24000 / manifest.format.fps;
    let offset = 0;
    const scenes = new Set<string>();
    const artifacts = new Set<string>();
    for (const [index, scene] of manifest.scenes.entries()) {
      if (
        scenes.has(scene.sceneId) ||
        artifacts.has(scene.id) ||
        scene.startFrame !== offset ||
        scene.audioStartSample !== offset * samplesPerFrame ||
        scene.durationInFrames >
          LIMITS.maxSceneSeconds * manifest.format.fps ||
        scene.audioSamples + scene.silenceSamples !==
          scene.durationInFrames * samplesPerFrame ||
        scene.silenceSamples >= samplesPerFrame + 24
      )
        ctx.addIssue({
          code: "custom",
          path: ["scenes", index],
          message: "Invalid or noncontiguous channel scene timing.",
        });
      scenes.add(scene.sceneId);
      artifacts.add(scene.id);
      offset += scene.durationInFrames;
    }
    if (
      offset !== manifest.durationInFrames ||
      offset > LIMITS.maxVideoSeconds * manifest.format.fps ||
      manifest.totalAudioSamples !== offset * samplesPerFrame
    )
      ctx.addIssue({
        code: "custom",
        path: ["durationInFrames"],
        message: "Channel video duration or sample count mismatch.",
      });
  });

export const ChannelVideoApprovalV1Schema = z.strictObject({
  version: z.literal(1),
  kind: z.literal("channel-video-editorial-approval"),
  manifestSha256: digest,
  manifest: ChannelVideoManifestV1Schema,
  approvedBy: IdSchema,
  approvedAt: TimestampSchema,
});

export type ChannelVideoManifestV1 = z.infer<
  typeof ChannelVideoManifestV1Schema
>;
export type ChannelVideoSceneReferenceV1 = z.infer<
  typeof ChannelVideoSceneReferenceV1Schema
>;
