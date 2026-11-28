import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { CreativeBriefSchema, ThemeSchema } from "@framepilot/schemas";
import {
  createPool,
  testDatabaseUrl,
  migrate,
  WorkflowService,
  leaseFor,
} from "./index.ts";

async function main() {
  const url = loadRuntimeConfig().databaseUrl;
  if (!url) throw new Error("DATABASE_URL missing.");
  const pool = createPool(testDatabaseUrl(url));
  try {
    const db = await pool.query<{ name: string }>(
      "SELECT current_database() AS name",
    );
    assert.equal(db.rows[0]?.name, "framepilot_test");
    const applied = await migrate(pool);
    assert.deepEqual(await migrate(pool), []);
    const root = findWorkspaceRoot();
    const brief = CreativeBriefSchema.parse(
      JSON.parse(
        await readFile(resolve(root, "examples/creative-brief.json"), "utf8"),
      ),
    );
    const theme = ThemeSchema.parse(
      JSON.parse(await readFile(resolve(root, "examples/theme.json"), "utf8")),
    );
    const svc = new WorkflowService(pool);
    const { projectId, revisionId } = await svc.create(
      "Workflow checks",
      brief,
      theme,
    );
    await assert.rejects(svc.approve(revisionId, 1));
    await assert.rejects(svc.submit(revisionId, "prepare-media"));
    await assert.rejects(svc.submit(revisionId, "render"));
    const initial = await svc.submit(revisionId, "generate-storyboard", 1);
    await assert.rejects(svc.submit(revisionId, "generate-storyboard"));
    const claim = {
      workerId: "workflow-smoke",
      projectId,
      kinds: ["generate-storyboard"] as const,
    };
    const job = await svc.queue.claim(claim);
    assert.equal(job?.id, initial.jobId);
    await assert.rejects(
      svc.queue.complete(leaseFor(job!), async (client) => {
        await client.query(
          "UPDATE workflow_runs SET generation_result=$2 WHERE revision_id=$1",
          [revisionId, JSON.stringify({ invalid: true })],
        );
        throw new Error("Deliberate publication failure");
      }),
    );
    assert.equal((await svc.queue.get(initial.jobId))?.status, "running");
    assert.equal((await svc.get(revisionId)).generationResult, null);
    await svc.queue.fail(leaseFor(job!), "PERMANENT_FAILURE", false);
    const retry = await svc.submit(revisionId, "generate-storyboard", 1);
    assert.notEqual(retry.jobId, initial.jobId);
    assert.equal((await svc.get(revisionId)).generation?.id, retry.jobId);
    await svc.queue.cancelQueued(retry.jobId);
    console.log(
      JSON.stringify(
        {
          status: "verified",
          applied,
          repeatMigration: [],
          projectId,
          revisionId,
          illegalTransitions: true,
          duplicateSubmission: true,
          atomicPublicationRollback: true,
          stageRetry: true,
        },
        null,
        2,
      ),
    );
  } finally {
    await pool.end();
  }
}
main().catch((error: unknown) => {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "";
  console.error(
    "Workflow verification failed." +
      (/^[A-Z0-9_]{1,20}$/.test(code) ? " Code: " + code : ""),
  );
  process.exitCode = 1;
});
