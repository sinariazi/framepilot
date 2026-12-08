import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { findWorkspaceRoot } from "@framepilot/runtime";
import { createPool, testDatabaseUrl } from "@framepilot/storage";
import {
  assessInterruptedModularGeneration,
  type AcceptedRecord,
} from "./modular-recovery-assessment.ts";

const jobId = "f8d9fef5-3848-467e-b24a-5f0096336472";
async function main() {
  assert.deepEqual(process.argv.slice(2), ["--inspect-restored-failed-job"]);
  const raw = process.env.FRAMEPILOT_RECOVERY_ASSESSMENT_TEST_DATABASE_URL;
  assert(raw, "Explicit restored test DB required.");
  const url = new URL(raw);
  assert.equal(url.hostname, "127.0.0.1");
  assert(Number(url.port) > 1024 && Number(url.port) !== 5433);
  const pool = createPool(testDatabaseUrl(raw));
  try {
    const client = await pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const db = await client.query(
        "SELECT current_database() AS name,current_setting('transaction_read_only') AS readonly",
      );
      assert.equal(db.rows[0]?.name, "framepilot_test");
      assert.equal(db.rows[0]?.readonly, "on");
      const result = await client.query<{
        input: unknown;
        project_id: string;
        revision_id: string;
        edit_version: number;
      }>(
        `
        SELECT j.input,j.project_id,j.revision_id,r.edit_version
        FROM jobs j JOIN workflow_runs w ON w.generation_job_id=j.id AND w.project_id=j.project_id AND w.revision_id=j.revision_id
        JOIN revisions r ON r.id=j.revision_id AND r.project_id=j.project_id
        WHERE j.id=$1 AND j.kind='generate-storyboard' AND j.queue_managed AND j.status='failed'
          AND j.attempt=1 AND j.max_attempts=1 AND j.finished_at IS NOT NULL AND j.cancel_requested_at IS NULL
          AND j.lease_token IS NULL AND j.lease_expires_at IS NULL
          AND r.status='draft' AND r.storyboard IS NULL AND r.brief=j.input->'brief'
          AND w.generation_version=r.edit_version AND w.manifest_id IS NULL AND w.export_id IS NULL
          AND w.media_job_id IS NULL AND w.render_job_id IS NULL
      `,
        [jobId],
      );
      assert.equal(
        result.rowCount,
        1,
        "Original terminal draft binding changed.",
      );
      const row = result.rows[0]!;
      const retained = await client.query<AcceptedRecord>(
        `
        SELECT episode_index,stage,sha256,payload FROM modular_generation_records
        WHERE job_id=$1 AND project_id=$2 AND revision_id=$3 AND edit_version=$4 ORDER BY episode_index,stage
      `,
        [jobId, row.project_id, row.revision_id, row.edit_version],
      );
      const all = await client.query(
        "SELECT count(*)::int AS count FROM modular_generation_records WHERE job_id=$1",
        [jobId],
      );
      assert.equal(all.rows[0]?.count, retained.rows.length);
      const source = join(
        findWorkspaceRoot(),
        "tmp",
        "fp059-real-modular-0DXaaaaD",
      );
      assert.deepEqual(
        retained.rows,
        JSON.parse(
          await readFile(join(source, "accepted-records.json"), "utf8"),
        ),
      );
      const directory = join(
        source,
        "data",
        "hosted-modular-generation",
        jobId,
      );
      const report = await assessInterruptedModularGeneration(
        directory,
        jobId,
        row.input,
        retained.rows,
      );
      assert.equal(report.projectId, row.project_id);
      assert.equal(report.revisionId, row.revision_id);
      assert.equal(report.acceptedRecords, 51);
      assert.equal(report.completedEpisodes, 2);
      assert.equal(report.originalCapNanoUsd, 750000000);
      assert.equal(report.totals.requests, 53);
      assert.equal(report.totals.unknownReservedNanoUsd, 2088960);
      assert.equal(report.unreservedNanoUsd, 634369920);
      const reject = async (records: AcceptedRecord[]) =>
        assert.rejects(
          assessInterruptedModularGeneration(
            directory,
            jobId,
            row.input,
            records,
          ),
        );
      await reject(retained.rows.slice(0, -1));
      await reject([...retained.rows, retained.rows[0]!]);
      await reject(
        retained.rows.map((record, i) =>
          i === 1 ? { ...record, sha256: "0".repeat(64) } : record,
        ),
      );
      await assert.rejects(
        assessInterruptedModularGeneration(
          directory,
          "different-job",
          row.input,
          retained.rows,
        ),
      );
      const final = {
        ...report,
        databaseReadOnly: true,
        negativeChecks: 4,
        restoredTestDatabase: true,
        liveRecoveryIntegrated: false,
      };
      const output = process.env.FRAMEPILOT_RECOVERY_ASSESSMENT_REPORT;
      assert(output);
      await writeFile(output, JSON.stringify(final, null, 2) + "\n", {
        flag: "wx",
        mode: 0o600,
      });
      console.log(JSON.stringify(final, null, 2));
    } finally {
      try {
        await client.query("ROLLBACK");
      } finally {
        client.release();
      }
    }
  } finally {
    await pool.end();
  }
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Recovery assessment failed.",
  );
  process.exitCode = 1;
});
