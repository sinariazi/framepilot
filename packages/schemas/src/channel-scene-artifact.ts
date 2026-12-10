import { z } from "zod";
import {
  APPROVED_HOSTED_MODELS,
  APPROVED_LOCAL_MODEL,
  LEGACY_HOSTED_GENERATION_IDENTITY,
  LEGACY_LOCAL_MODEL,
} from "./ai-models.ts";
import {
  ChannelProfileRefV1Schema,
  ChannelProfileV1Schema,
  compileChannelVisualPlanV1,
} from "./channel-profile.ts";
import { AssetSchema, NarrationSettingsSchema } from "./media.ts";
import { FormatSchema, IdSchema, LIMITS } from "./primitives.ts";
import { VisualPlanningSourceV1Schema } from "./visual-plan-v1.ts";
import { VisualPlanV2Schema } from "./visual-plan-v2.ts";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const model = z.enum([
  APPROVED_LOCAL_MODEL,
  LEGACY_LOCAL_MODEL,
  ...APPROVED_HOSTED_MODELS,
  LEGACY_HOSTED_GENERATION_IDENTITY.model,
]);
const nonnegative = z.number().finite().nonnegative();

export const ChannelScenePlanInputV1Schema = z.strictObject({
  version: z.literal(1),
  id: IdSchema,
  projectId: IdSchema,
  reference: ChannelProfileRefV1Schema,
  profileSha256: digest,
  source: VisualPlanningSourceV1Schema,
  narrationSettings: NarrationSettingsSchema,
  plan: VisualPlanV2Schema,
  // Explicitly distinguish test fixtures from actual director output.
  origin: z.enum([
    "qualification-fixture",
    "director-output",
    "replayed-qualification",
  ]),
  director: z.strictObject({
    promptVersion: z.enum([
      "illustrated-channel-director-1.0.0",
      "illustrated-director-2.0.0",
    ]),
    model,
    attempts: z.number().int().min(2).max(24),
    decisions: z
      .array(
        z.strictObject({
          captionId: IdSchema,
          model,
          attempt: z.union([z.literal(1), z.literal(2)]),
          choices: z.array(z.string().min(1).max(80)).min(1).max(3),
          metrics: z.strictObject({
            elapsedMs: nonnegative,
            serverTotalMs: nonnegative.optional(),
            loadMs: nonnegative.optional(),
            promptTokens: nonnegative.int().optional(),
            outputTokens: nonnegative.int().optional(),
            tokensPerSecond: nonnegative.optional(),
            attempts: z.literal(1),
            reasoningRemoved: z.boolean(),
          }),
        }),
      )
      .min(2)
      .max(12),
  }),
});

export const ChannelSceneArtifactV1Schema =
  ChannelScenePlanInputV1Schema.extend({
    profileSnapshot: ChannelProfileV1Schema,
    audioAsset: AssetSchema,
    format: FormatSchema,
    captionSha256: digest,
  });
export type ChannelSceneArtifactV1 = z.infer<
  typeof ChannelSceneArtifactV1Schema
>;

// Structural validation is not proof of actual speech synthesis or model
// execution. A later trusted media producer must establish that provenance.
export function compileChannelSceneArtifactV1(input: unknown) {
  const artifact = ChannelSceneArtifactV1Schema.parse(input);
  const { source, director, audioAsset, format, profileSnapshot, plan } =
    artifact;
  if (
    (artifact.origin === "replayed-qualification") !==
    (director.promptVersion === "illustrated-director-2.0.0")
  )
    throw new Error("Scene origin and director prompt identity mismatch.");
  const compiled = compileChannelVisualPlanV1(
    profileSnapshot,
    artifact.reference,
    source,
    plan,
  );
  if (
    audioAsset.kind !== "audio" ||
    audioAsset.id !== source.audioAssetId ||
    audioAsset.sha256 !== source.audioSha256 ||
    audioAsset.durationMs !== source.audioDurationMs ||
    format.fps !== source.fps ||
    source.durationInFrames > LIMITS.maxSceneSeconds * format.fps
  )
    throw new Error("Scene audio metadata or format mismatch.");
  if (
    artifact.narrationSettings.voiceId !==
      profileSnapshot.channel.narration.voiceId ||
    artifact.narrationSettings.speed !== profileSnapshot.channel.narration.speed
  )
    throw new Error("Scene narration settings differ from channel identity.");
  if (
    director.decisions.length !== source.captions.length ||
    director.attempts !==
      director.decisions.reduce((sum, item) => sum + item.attempt, 0)
  )
    throw new Error("Scene decision count or attempt history mismatch.");
  // The director assigns one identity per kind; otherwise kind-based raw
  // choices could not distinguish two objects of the same kind.
  if (
    new Set(plan.objects.map((object) => object.kind)).size !==
    plan.objects.length
  )
    throw new Error("Scene director object identity is ambiguous.");
  // The exact canonical action order must survive serialization. Do not
  // substitute an action to make a previously failed plan appear accepted.
  for (const [index, group] of plan.beats.entries()) {
    const decision = director.decisions[index]!;
    const expected = group.map((beat) => {
      const actor = plan.objects[beat.object]!.kind;
      const target =
        beat.target === null ? "" : ":" + plan.objects[beat.target]!.kind;
      return actor + ":" + beat.action + target;
    });
    if (
      decision.captionId !== source.captions[index]!.id ||
      decision.model !== director.model ||
      decision.choices.length !== expected.length ||
      expected.some((choice, i) => choice !== decision.choices[i])
    )
      throw new Error("Scene plan differs from recorded director decisions.");
  }
  return { artifact, compiled };
}
