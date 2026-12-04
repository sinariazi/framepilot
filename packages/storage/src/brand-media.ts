import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type {
  BrandRenderPlan,
  JobInput,
  ProjectRevision,
} from "@framepilot/schemas";

type BrandMediaJob = Extract<JobInput, { kind: "prepare-brand-media" }>;
type Checkpoint = { scene_id: string; speech: unknown; captions: unknown };

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Missing brand media checkpoint.");
  return value as Record<string, unknown>;
}

// The Worker verifies actual PCM bytes and caption records. The storage
// boundary additionally proves the frozen content matches those exact
// registered checkpoints and immutable submitted narration settings.
export function matchBrandMediaCheckpoints(
  plan: BrandRenderPlan,
  revision: ProjectRevision,
  job: BrandMediaJob,
  rows: readonly Checkpoint[],
) {
  const { content, preset } = plan;
  if (
    revision.status !== "approved" ||
    revision.id !== job.revisionId ||
    revision.projectId !== job.projectId ||
    content.revisionId !== job.revisionId ||
    content.projectId !== job.projectId ||
    preset.theme.id !== job.presetId ||
    preset.revision !== job.presetVersion ||
    rows.length !== content.scenes.length
  )
    throw new Error("Brand media checkpoint scope mismatch.");
  const byScene = new Map(rows.map((row) => [row.scene_id, row]));
  if (byScene.size !== rows.length)
    throw new Error("Duplicate brand media checkpoint.");
  const audioIds = new Set<string>();
  for (const entry of content.scenes) {
    const row = byScene.get(entry.scene.id);
    const asset = content.assets.find((a) => a.id === entry.audioAssetId);
    if (
      !row ||
      !asset ||
      asset.kind !== "audio" ||
      asset.mimeType !== "audio/wav" ||
      asset.durationMs !== entry.audioDurationMs ||
      !entry.captions.length ||
      entry.assetIds.length ||
      entry.illustration
    )
      throw new Error("Incomplete narrated brand checkpoint.");
    audioIds.add(asset.id);
    const speech = object(row.speech);
    const captions = object(row.captions);
    const hash = createHash("sha256")
      .update(entry.scene.narration)
      .digest("hex");
    if (
      speech.schemaVersion !== 1 ||
      captions.schemaVersion !== 1 ||
      speech.sceneId !== entry.scene.id ||
      captions.sceneId !== entry.scene.id ||
      speech.narrationHash !== hash ||
      captions.narrationHash !== hash ||
      speech.language !== revision.brief.language ||
      captions.language !== revision.brief.language ||
      speech.voiceId !== job.narrationSettings.voiceId ||
      speech.speed !== job.narrationSettings.speed ||
      !isDeepStrictEqual(speech.asset, asset) ||
      captions.audioAssetId !== asset.id ||
      captions.audioSha256 !== asset.sha256 ||
      captions.audioDurationMs !== asset.durationMs ||
      !isDeepStrictEqual(captions.cues, entry.captions)
    )
      throw new Error("Brand media checkpoint differs from frozen content.");
  }
  if (content.assets.length !== audioIds.size)
    throw new Error("Unused or unsupported brand media asset.");
}
