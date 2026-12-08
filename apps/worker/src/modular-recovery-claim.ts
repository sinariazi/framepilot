import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { realpath, lstat } from "node:fs/promises";
import { IdSchema } from "@framepilot/schemas";
import { transaction } from "@framepilot/storage";
import {
  assessInterruptedModularGeneration,
  type AcceptedRecord,
} from "./modular-recovery-assessment.ts";

type Pool = Parameters<typeof transaction>[0];
export type RecoveryConsent = {
  sourceJobId: string;
  evidenceSha256: string;
  remainingNanoUsd: number;
  authorized: true;
};

// Trusted operator boundary only, not a public API. The data root is supplied
// by the server, not a request path. This reserves exactly one intent and
// cannot transmit or enqueue a job. Before any future spending, execution must
// additionally fence the lease, reconcile all continuation ledgers, and verify
// that no detached continuation already consumed this original allowance.
export async function claimModularRecovery(
  pool: Pool,
  dataRoot: string,
  consent: RecoveryConsent,
) {
  assert.equal(
    process.env.FRAMEPILOT_ENABLE_MODULAR_RECOVERY_AUTHORIZATION,
    "1",
    "Recovery authorization is disabled.",
  );
  assert.equal(consent.authorized, true);
  const sourceJobId = IdSchema.parse(consent.sourceJobId);
  assert.match(consent.evidenceSha256, /^[a-f0-9]{64}$/);
  assert(
    Number.isSafeInteger(consent.remainingNanoUsd) &&
      consent.remainingNanoUsd > 0,
  );
  const root = await realpath(resolve(dataRoot));
  const parent = join(root, "hosted-modular-generation");
  assert.equal(await realpath(parent), parent);
  const directory = join(parent, sourceJobId);
  assert.equal(await realpath(directory), directory);
  assert((await lstat(directory)).isDirectory());
  return transaction(pool, async (client) => {
    // Same workflow lock used by normal submit, followed by the revision.
    const source = await client.query<{
      input: unknown;
      project_id: string;
      revision_id: string;
      edit_version: number;
    }>(
      `
      SELECT j.input,j.project_id,j.revision_id,r.edit_version
      FROM workflow_runs w JOIN jobs j ON w.generation_job_id=j.id AND w.project_id=j.project_id AND w.revision_id=j.revision_id
      JOIN revisions r ON r.id=j.revision_id AND r.project_id=j.project_id
      WHERE j.id=$1 AND j.kind='generate-storyboard' AND j.queue_managed AND j.status='failed'
        AND j.attempt=1 AND j.max_attempts=1 AND j.finished_at IS NOT NULL AND j.cancel_requested_at IS NULL
        AND j.lease_token IS NULL AND j.lease_expires_at IS NULL
        AND r.status='draft' AND r.storyboard IS NULL AND r.brief=j.input->'brief'
        AND w.generation_version=r.edit_version AND w.manifest_id IS NULL AND w.export_id IS NULL
        AND w.media_job_id IS NULL AND w.render_job_id IS NULL
      FOR UPDATE OF w,r
    `,
      [sourceJobId],
    );
    assert.equal(
      source.rowCount,
      1,
      "Recovery source is no longer the current terminal draft.",
    );
    const row = source.rows[0]!;
    const existing = await client.query(
      "SELECT 1 FROM modular_recovery_claims WHERE revision_id=$1 OR source_job_id=$2",
      [row.revision_id, sourceJobId],
    );
    assert.equal(existing.rowCount, 0, "Recovery intent already exists.");
    const records = await client.query<AcceptedRecord>(
      `
      SELECT episode_index,stage,sha256,payload FROM modular_generation_records
      WHERE job_id=$1 AND project_id=$2 AND revision_id=$3 AND edit_version=$4 ORDER BY episode_index,stage
    `,
      [sourceJobId, row.project_id, row.revision_id, row.edit_version],
    );
    const total = await client.query(
      "SELECT count(*)::int AS count FROM modular_generation_records WHERE job_id=$1",
      [sourceJobId],
    );
    assert.equal(total.rows[0]?.count, records.rows.length);
    const assessment = await assessInterruptedModularGeneration(
      directory,
      sourceJobId,
      row.input,
      records.rows,
    );
    assert.equal(assessment.projectId, row.project_id);
    assert.equal(assessment.revisionId, row.revision_id);
    assert.equal(
      assessment.evidenceSha256,
      consent.evidenceSha256,
      "Recovery evidence changed.",
    );
    assert.equal(
      assessment.unreservedNanoUsd,
      consent.remainingNanoUsd,
      "Recovery allowance changed.",
    );
    assert(
      assessment.allIncompleteEpisodesHaveAttempts &&
        assessment.completedEpisodes < assessment.episodes.length,
    );
    const id = randomUUID();
    await client.query(
      `
      INSERT INTO modular_recovery_claims(id,source_job_id,project_id,revision_id,edit_version,evidence_sha256,original_cap_nano_usd,prior_reserved_nano_usd,unknown_reserved_nano_usd,remaining_nano_usd)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    `,
      [
        id,
        sourceJobId,
        row.project_id,
        row.revision_id,
        row.edit_version,
        assessment.evidenceSha256,
        assessment.originalCapNanoUsd,
        assessment.totals.reservedNanoUsd,
        assessment.totals.unknownReservedNanoUsd,
        assessment.unreservedNanoUsd,
      ],
    );
    return {
      id,
      sourceJobId,
      projectId: row.project_id,
      revisionId: row.revision_id,
      editVersion: row.edit_version,
      evidenceSha256: assessment.evidenceSha256,
      originalCapNanoUsd: assessment.originalCapNanoUsd,
      priorReservedNanoUsd: assessment.totals.reservedNanoUsd,
      unknownReservedNanoUsd: assessment.totals.unknownReservedNanoUsd,
      remainingNanoUsd: assessment.unreservedNanoUsd,
      executionAuthorized: false as const,
      newHostedRequests: 0 as const,
    };
  });
}
