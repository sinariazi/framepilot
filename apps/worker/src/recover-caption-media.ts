// One existing failed approved revision; reuse the canonical queue, worker
// and resource gate. No reimport, synthetic audio, or automatic export.
import { randomUUID } from "node:crypto";
import { IdSchema } from "@framepilot/schemas";
import { hasCaptionRecovery } from "@framepilot/media";
import { loadRuntimeConfig } from "@framepilot/runtime";
import { createPool, WorkflowService } from "@framepilot/storage";
import { productionHandlers } from "./production.ts";
import { withHostResources } from "./host-resources.ts";
import { runWorker, PermanentJobError } from "./worker.ts";

async function main() {
  const [project, revision, ...extra] = process.argv.slice(2);
  if (extra.length) throw Error("Use project ID and revision ID only.");
  const projectId = IdSchema.parse(project);
  const revisionId = IdSchema.parse(revision);
  if (
    process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION !== "0" ||
    process.env.FRAMEPILOT_ENABLE_HOSTED_RECOVERY !== "0"
  )
    throw Error("Hosted generation and recovery must be disabled.");
  const config = loadRuntimeConfig();
  if (!config.databaseUrl) throw Error("DATABASE_URL missing.");
  const pool = createPool(config.databaseUrl);
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    const service = new WorkflowService(pool);
    const state = await service.get(revisionId);
    if (
      state.projectId !== projectId ||
      state.revision.status !== "approved" ||
      state.manifestId ||
      state.exportId ||
      !state.revision.storyboard ||
      state.media?.status !== "failed" ||
      state.automaticPrivateExport ||
      !state.narrationSettings ||
      !(await hasCaptionRecovery(config.dataDir, revisionId))
    )
      throw Error(
        "Expected an approved failed unfrozen revision with saved owner caption receipts.",
      );
    const active = await pool.query(
      "SELECT 1 FROM jobs WHERE queue_managed AND status IN ('queued','running') LIMIT 1",
    );
    if (active.rowCount)
      throw Error("Other jobs are queued or running. Wait until idle.");
    const handler = productionHandlers(service)["prepare-media"];
    if (!handler) throw Error("Canonical preparation handler unavailable.");
    const submitted = await service.submit(
      revisionId,
      "prepare-media",
      1,
      state.narrationSettings,
    );
    console.log(
      JSON.stringify({ event: "caption.recovery.submitted", ...submitted }),
    );
    await runWorker(
      service.queue,
      {
        "prepare-media": (context) => {
          if (
            context.job.id !== submitted.jobId ||
            context.job.input.revisionId !== revisionId ||
            context.job.input.kind !== "prepare-media" ||
            context.job.input.automaticPrivateExport
          )
            throw new PermanentJobError(
              "Unexpected job in scoped caption recovery.",
            );
          return withHostResources(config.dataDir, context, handler);
        },
      },
      {
        workerId: randomUUID(),
        projectId,
        workflowOnly: true,
        once: true,
        leaseMs: 90000,
        signal: shutdown.signal,
      },
    );
    const final = await service.get(revisionId);
    console.log(
      JSON.stringify({
        event: "caption.recovery.result",
        jobId: submitted.jobId,
        status: final.media?.status,
        preparedScenes: final.preparedScenes,
        manifestId: final.manifestId,
      }),
    );
    if (
      final.media?.id !== submitted.jobId ||
      final.media.status !== "completed" ||
      !final.manifestId
    )
      throw Error(
        "Media recovery did not complete. Inspect the structured Worker diagnostics above.",
      );
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    await pool.end();
  }
}
main().catch((error: unknown) => {
  console.error("Caption recovery stopped.");
  if (
    error instanceof Error &&
    [
      "Other jobs are queued or running. Wait until idle.",
      "Expected an approved failed unfrozen revision with saved owner caption receipts.",
      "Media recovery did not complete. Inspect the structured Worker diagnostics above.",
      "Hosted generation and recovery must be disabled.",
    ].includes(error.message)
  )
    console.error(error.message);
  process.exitCode = 1;
});
