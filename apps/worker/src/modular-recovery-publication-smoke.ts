import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  createPool,
  testDatabaseUrl,
  WorkflowService,
  leaseFor,
} from "@framepilot/storage";
import {
  enqueueRecoveredDraft,
  recoveredDraftCompletion,
  recoveryLedgerDigest,
} from "./modular-recovery-publication.ts";
import { requiresCalibratedSpeech } from "./documentary-pacing.ts";

const sourceJobId = "f8d9fef5-3848-467e-b24a-5f0096336472";
async function main() {
  assert.deepEqual(process.argv.slice(2), ["--isolated-offline-publication"]);
  const raw = process.env.FRAMEPILOT_RECOVERY_PUBLICATION_TEST_DATABASE_URL;
  assert(raw);
  const url = new URL(raw);
  assert.equal(url.hostname, "127.0.0.1");
  assert(Number(url.port) > 1024 && Number(url.port) !== 5433);
  const pool = createPool(testDatabaseUrl(raw));
  try {
    assert.equal(
      (await pool.query("SELECT current_database() AS name")).rows[0]?.name,
      "framepilot_test",
    );
    assert.equal(
      (
        await pool.query(
          "SELECT max(version)::int AS version FROM framepilot_migrations",
        )
      ).rows[0]?.version,
      23,
    );
    const root = findWorkspaceRoot();
    const source = join(
      root,
      "tmp",
      "fp059-real-modular-0DXaaaaD",
      "data",
      "hosted-modular-generation",
      sourceJobId,
    );
    // Replay uses a temporary writer lock; use a copy of the archived ledger
    // to keep the preserved evidence filesystem strictly read-only.
    const ledger = process.env.FRAMEPILOT_RECOVERY_PUBLICATION_TEST_LEDGER;
    assert(
      ledger,
      "Set the isolated copy of the archived continuation ledger.",
    );
    const expected = join(root, "tmp", "fp059-interrupted-preview-oqaI6BEY");
    const previous = await pool.query("SELECT * FROM jobs WHERE id=$1", [
      sourceJobId,
    ]);
    const records = await pool.query(
      "SELECT * FROM modular_generation_records WHERE job_id=$1 ORDER BY episode_index,stage",
      [sourceJobId],
    );
    assert.equal(records.rowCount, 51);
    const claim = (
      await pool.query(
        "SELECT * FROM modular_recovery_claims WHERE source_job_id=$1",
        [sourceJobId],
      )
    ).rows[0];
    assert(claim);
    const request = {
      claimId: String(claim.id),
      sourceManifestSha256:
        "1920899bdec9690720673140735afec98690a56580ea53dbd5c8f20f2668c000",
      ledgerSha256: await recoveryLedgerDigest(ledger),
      authorized: true as const,
    };
    const enqueue = () => enqueueRecoveredDraft(pool, source, ledger, request);
    process.env.FRAMEPILOT_ENABLE_OFFLINE_RECOVERY_PUBLICATION = "0";
    await assert.rejects(enqueue(), /disabled/);
    process.env.FRAMEPILOT_ENABLE_OFFLINE_RECOVERY_PUBLICATION = "1";
    await assert.rejects(
      enqueueRecoveredDraft(pool, source, ledger, {
        ...request,
        ledgerSha256: "0".repeat(64),
      }),
    );
    const queued = await enqueue();
    await assert.rejects(enqueue(), /no longer current/);
    const service = new WorkflowService(pool);
    assert(await service.isModularRecoveryPublicationJob(queued.jobId));
    const job = await service.queue.claim({
      workerId: "offline-recovery-qualification",
      kinds: ["generate-storyboard"],
      projectId: queued.projectId,
      workflowOnly: true,
      leaseMs: 300000,
    });
    assert(job && job.id === queued.jobId);
    const publish = recoveredDraftCompletion(job, source, ledger, request);
    const lease = leaseFor(job);
    await assert.rejects(
      service.queue.complete({ ...lease, token: "invalid-lease" }, publish),
    );
    await assert.rejects(
      service.queue.complete(lease, async (client, completed) => {
        await publish(client, completed);
        throw new Error("Injected publication rollback.");
      }),
      /Injected publication rollback/,
    );
    assert.equal((await service.queue.get(job.id))?.status, "running");
    assert(!(await service.get(queued.revisionId)).revision.storyboard);
    await service.queue.complete(lease, publish);
    const state = await service.get(queued.revisionId);
    assert.equal(state.generation?.status, "completed");
    assert.equal(state.generation?.id, queued.jobId);
    assert.equal(state.revision.status, "draft");
    assert.equal(state.revision.storyboard?.scenes.length, 64);
    assert.deepEqual(
      state.revision.storyboard,
      JSON.parse(
        await readFile(join(expected, "storyboard-for-review.json"), "utf8"),
      ),
    );
    assert.equal(state.exportId, null);
    assert.equal(state.media, null);
    assert(
      requiresCalibratedSpeech({
        promptVersion: state.provenance.promptVersion,
        generationResult: state.generationResult,
      }),
    );
    const result = state.generationResult as {
      recovery: {
        totals: {
          requests: number;
          reservedNanoUsd: number;
          unknownReservedNanoUsd: number;
        };
        newHostedRequests: number;
        billingReconciled: boolean;
      };
      editorialApproval: boolean;
    };
    assert.equal(result.recovery.totals.requests, 201);
    assert.equal(result.recovery.totals.reservedNanoUsd, 437329920);
    assert.equal(result.recovery.totals.unknownReservedNanoUsd, 2088960);
    assert.equal(result.recovery.newHostedRequests, 0);
    assert.equal(result.recovery.billingReconciled, false);
    assert.equal(result.editorialApproval, false);
    await assert.rejects(service.queue.complete(lease, publish));
    assert.deepEqual(
      (await pool.query("SELECT * FROM jobs WHERE id=$1", [sourceJobId])).rows,
      previous.rows,
    );
    assert.deepEqual(
      (
        await pool.query(
          "SELECT * FROM modular_generation_records WHERE job_id=$1 ORDER BY episode_index,stage",
          [sourceJobId],
        )
      ).rows,
      records.rows,
    );
    assert.equal(await recoveryLedgerDigest(ledger), request.ledgerSha256);
    const report = {
      status: "verified-offline-recovery-publication",
      jobId: job.id,
      sourceJobId,
      scenes: 64,
      episodes: 8,
      originalRecordsUnchanged: true,
      sourceJobUnchanged: true,
      leaseFenced: true,
      rollbackVerified: true,
      duplicateRejected: true,
      newHostedRequests: 0,
      editorialApproval: false,
      isolatedTest: true,
      ledgerSha256: request.ledgerSha256,
      totals: result.recovery.totals,
    };
    const output = process.env.FRAMEPILOT_RECOVERY_PUBLICATION_REPORT;
    assert(output);
    await writeFile(output, JSON.stringify(report, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await pool.end();
  }
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Offline publication failed.",
  );
  process.exitCode = 1;
});
