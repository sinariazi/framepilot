import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { artifactHash, checkedCacheKey } from "./cache.ts";
import { repositories } from "./repositories.ts";
import type { PoolClient } from "pg";
import {
  JobInputSchema,
  standardTechnicalArtworkRequired,
  standardTechnicalArtworkIssue,
  AssetSchema,
  DEFAULT_NARRATION_SETTINGS,
  type CreativeBrief,
  type Asset,
  type JobInput,
  type Storyboard,
  type VideoManifest,
} from "@framepilot/schemas";

// This is a conservative structural/editorial screen, not factual verification
// or a professional audiovisual quality verdict.
export function automaticStoryboardIssues(board: Storyboard, brief?: CreativeBrief): string[] {
  const issues: string[] = [];
  if (brief && standardTechnicalArtworkRequired(brief)) {
    const issue = standardTechnicalArtworkIssue(board.scenes.map(scene => ({ scene })));
    if (issue) issues.push(issue);
  }
  if (board.scenes.some((scene) => !scene.narration.trim()))
    issues.push("Missing narration");
  if (
    board.scenes.every(
      (scene) => scene.type === "typography" || scene.type === "quote",
    )
  )
    issues.push("No explanatory visual");
  if (
    board.scenes.some(
      (scene) => scene.type === "line-chart" || scene.type === "bar-chart",
    )
  )
    issues.push("Chart values require human review");
  if (
    board.scenes.some(
      (scene) => scene.type === "quote" && scene.props.mode === "quotation",
    )
  )
    issues.push("Attributed quotation requires human review");
  return issues;
}

export function automaticDurationWithin(
  targetSec: number,
  manifest: Pick<VideoManifest, "format" | "durationInFrames">,
): boolean {
  return (
    Math.abs(manifest.durationInFrames / manifest.format.fps - targetSec) <=
    Math.max(2, targetSec * 0.1)
  );
}

// Called only inside create/queue completion transactions, so the stage pointer
// and its durable job are committed together. Never replaces existing stages.
export async function enqueueAutomaticStage(
  client: PoolClient,
  input: JobInput,
) {
  const parsed = JobInputSchema.parse(input);
  const column =
    parsed.kind === "generate-storyboard"
      ? "generation_job_id"
      : parsed.kind === "prepare-media"
        ? "media_job_id"
        : parsed.kind === "render"
          ? "render_job_id"
          : undefined;
  if (
    !column ||
    !("automaticPrivateExport" in parsed) ||
    !parsed.automaticPrivateExport
  )
    throw Error("Invalid automatic private stage");
  const jobId = randomUUID();
  await client.query(
    "INSERT INTO jobs(id,project_id,revision_id,kind,input,queue_managed,max_attempts) VALUES ($1,$2,$3,$4,$5,true,$6)",
    [
      jobId,
      parsed.projectId,
      parsed.revisionId,
      parsed.kind,
      JSON.stringify(parsed),
      parsed.kind === "generate-storyboard" ? 1 : 3,
    ],
  );
  await client.query(
    "INSERT INTO workflow_jobs(job_id,revision_id) VALUES ($1,$2)",
    [jobId, parsed.revisionId],
  );
  const updated = await client.query(
    "UPDATE workflow_runs SET " +
      column +
      "=$2,updated_at=now() WHERE revision_id=$1 AND " +
      column +
      " IS NULL",
    [parsed.revisionId, jobId],
  );
  if (updated.rowCount !== 1) throw Error("Automatic stage already exists");
  return jobId;
}

export interface AutomaticPreparedSpeech {
  fingerprint: string;
  key: string;
  record: {
    schemaVersion: 1;
    sceneId: string;
    narrationHash: string;
    provider: string;
    language: string;
    voiceId: string;
    speed: number;
    asset: Extract<Asset, { kind: "audio" }>;
    elapsedMs: number;
  };
}

export interface AutomaticNarrationPreparation {
  speech: readonly AutomaticPreparedSpeech[];
  finalFrames: number;
  withinTarget: boolean;
}

// Recompute the same integer audio frame boundaries independently from the
// accepted record durations. No changes to the immutable storyboard lifecycle.
export function validateAutomaticPreparation(
  board: Storyboard,
  brief: CreativeBrief,
  preparation: AutomaticNarrationPreparation,
) {
  if (preparation.speech.length !== board.scenes.length)
    throw Error("Automatic speech roster differs");
  let idealMs = 0;
  let frames = 0;
  for (const [index, scene] of board.scenes.entries()) {
    const entry = preparation.speech[index]!;
    const record = entry.record;
    const asset = AssetSchema.parse(record.asset);
    const narrationHash = createHash("sha256")
      .update(scene.narration)
      .digest("hex");
    if (
      asset.kind !== "audio" ||
      asset.mimeType !== "audio/wav" ||
      asset.provenance.source !== "generated" ||
      asset.provenance.provider !== record.provider ||
      record.provider !== "kokoro-onnx-v1.0" ||
      record.schemaVersion !== 1 ||
      record.sceneId !== scene.id ||
      record.narrationHash !== narrationHash ||
      record.language !== brief.language ||
      record.voiceId !== DEFAULT_NARRATION_SETTINGS.voiceId ||
      record.speed !== DEFAULT_NARRATION_SETTINGS.speed ||
      !Number.isSafeInteger(record.elapsedMs) ||
      record.elapsedMs < 0 ||
      !/^[a-f0-9]{64}$/.test(entry.fingerprint) ||
      checkedCacheKey(entry.key) !==
        artifactHash({
          version: 1,
          kind: "speech",
          sceneId: scene.id,
          narration: scene.narration,
          language: record.language,
          voiceId: record.voiceId,
          speed: record.speed,
          provider: record.provider,
          fingerprint: entry.fingerprint,
        })
    )
      throw Error("Automatic speech binding differs");
    const fps = board.format.fps;
    const total =
      asset.durationMs + (index === board.scenes.length - 1 ? 0 : 250);
    idealMs += total;
    frames = Math.max(
      frames +
        Math.max(
          Math.ceil((asset.durationMs * fps) / 1000),
          Math.floor((total * fps) / 1000),
        ),
      Math.ceil((idealMs * fps) / 1000),
    );
  }
  if (
    frames !== preparation.finalFrames ||
    automaticDurationWithin(brief.targetDurationSec, {
      format: board.format,
      durationInFrames: frames,
    }) !== preparation.withinTarget
  )
    throw Error("Automatic measured duration binding differs");
}

// Only call inside the fenced generation publication transaction. Failed
// publication rolls back both registration and cache writes. No job pointer
// or approved revision is changed here.
export async function persistAutomaticPreparation(
  client: PoolClient,
  projectId: string,
  preparation: AutomaticNarrationPreparation,
) {
  const repo = repositories(client);
  for (const { key, record } of preparation.speech) {
    const asset = AssetSchema.parse(record.asset);
    const existing = await repo.assets.get(asset.id);
    if (existing && !isDeepStrictEqual(existing, asset))
      throw Error("Automatic speech asset metadata conflict");
    if (!existing) await repo.assets.create(asset);
    await client.query(
      "INSERT INTO artifact_cache(project_id,kind,cache_key,record,record_sha256) VALUES ($1,'speech',$2,$3,$4) ON CONFLICT(project_id,kind,cache_key) DO UPDATE SET record=excluded.record,record_sha256=excluded.record_sha256,updated_at=now()",
      [projectId, key, JSON.stringify(record), artifactHash(record)],
    );
  }
}
