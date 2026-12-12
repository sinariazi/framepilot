import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import {
  JobInputSchema,
  type JobInput,
  type Storyboard,
  type VideoManifest,
} from "@framepilot/schemas";

// This is a conservative structural/editorial screen, not factual verification
// or a professional audiovisual quality verdict.
export function automaticStoryboardIssues(board: Storyboard): string[] {
  const issues: string[] = [];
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
