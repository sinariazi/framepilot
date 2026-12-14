import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  createPool,
  migrate,
  testDatabaseUrl,
  WorkflowService,
} from "@framepilot/storage";
import {
  claimModularRecovery,
  type RecoveryConsent,
} from "./modular-recovery-claim.ts";

const sourceJobId = "f8d9fef5-3848-467e-b24a-5f0096336472";
async function main() {
  assert.deepEqual(process.argv.slice(2), ["--isolated-claim-only"]);
  const raw = process.env.FRAMEPILOT_RECOVERY_CLAIM_TEST_DATABASE_URL;
  assert(raw);
  const url = new URL(raw);
  assert.equal(url.hostname, "127.0.0.1");
  assert(Number(url.port) > 1024 && Number(url.port) !== 5433);
  const pool = createPool(testDatabaseUrl(raw));
  try {
    const db = await pool.query("SELECT current_database() AS name");
    assert.equal(db.rows[0]?.name, "framepilot_test");
    assert.deepEqual(await migrate(pool), [19, 20, 21, 22, 23, 24, 25]);
    assert.deepEqual(await migrate(pool), []);
    const original = await pool.query("SELECT * FROM jobs WHERE id=$1", [
      sourceJobId,
    ]);
    assert.equal(original.rows[0]?.status, "failed");
    const rows = await pool.query(
      "SELECT * FROM modular_generation_records WHERE job_id=$1 ORDER BY episode_index,stage",
      [sourceJobId],
    );
    assert.equal(rows.rowCount, 51);
    const data = join(
      findWorkspaceRoot(),
      "tmp",
      "fp059-real-modular-0DXaaaaD",
      "data",
    );
    const consent: RecoveryConsent = {
      sourceJobId,
      evidenceSha256:
        "67bb238f75ed27c1b9fc4992df3cfcd3ebea8e8b54ae5f02280ee4f1029695cb",
      remainingNanoUsd: 634369920,
      authorized: true,
    };
    const request = (value: RecoveryConsent = consent) =>
      claimModularRecovery(pool, data, value);
    // Qualification simulates consent on a restored database only. The real
    // detached continuation already spent part of this historical allowance.
    // No claim made here can authorize additional real inference.
    process.env.FRAMEPILOT_ENABLE_MODULAR_RECOVERY_AUTHORIZATION = "0";
    await assert.rejects(request(), /disabled/);
    process.env.FRAMEPILOT_ENABLE_MODULAR_RECOVERY_AUTHORIZATION = "1";
    await assert.rejects(
      request({ ...consent, evidenceSha256: "0".repeat(64) }),
      /evidence changed/,
    );
    await assert.rejects(
      request({ ...consent, remainingNanoUsd: consent.remainingNanoUsd + 1 }),
      /allowance changed/,
    );
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM modular_recovery_claims",
        )
      ).rows[0]?.n,
      0,
    );
    const concurrent = await Promise.allSettled([request(), request()]);
    const successes = concurrent.filter((item) => item.status === "fulfilled");
    assert.equal(successes.length, 1);
    const claim = successes[0]!.value;
    assert.equal(claim.executionAuthorized, false);
    assert.equal(claim.originalCapNanoUsd, 750000000);
    assert.equal(claim.priorReservedNanoUsd, 115630080);
    assert.equal(claim.unknownReservedNanoUsd, 2088960);
    assert.equal(claim.remainingNanoUsd, 634369920);
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM modular_recovery_claims",
        )
      ).rows[0]?.n,
      1,
    );
    await assert.rejects(request(), /intent already exists/);
    await assert.rejects(
      pool.query(
        "UPDATE modular_recovery_claims SET remaining_nano_usd=1 WHERE id=$1",
        [claim.id],
      ),
      { code: "23514" },
    );
    await assert.rejects(
      pool.query("DELETE FROM modular_recovery_claims WHERE id=$1", [claim.id]),
      { code: "23514" },
    );
    await assert.rejects(pool.query("TRUNCATE modular_recovery_claims"), {
      code: "23514",
    });
    const service = new WorkflowService(pool);
    await assert.rejects(
      service.submit(claim.revisionId, "generate-storyboard", 1),
      /recovery intent already exists/i,
    );
    assert.deepEqual(
      (await pool.query("SELECT * FROM jobs WHERE id=$1", [sourceJobId])).rows,
      original.rows,
    );
    assert.deepEqual(
      (
        await pool.query(
          "SELECT * FROM modular_generation_records WHERE job_id=$1 ORDER BY episode_index,stage",
          [sourceJobId],
        )
      ).rows,
      rows.rows,
    );
    const revision = await service.get(claim.revisionId);
    assert.equal(revision.generation?.id, sourceJobId);
    assert.equal(revision.generation?.status, "failed");
    assert.equal(revision.revision.status, "draft");
    assert(!revision.revision.storyboard);
    assert.equal(revision.exportId, null);
    const report = {
      ...claim,
      status: "verified-isolated-claim",
      migration: 23,
      concurrentClaimsAccepted: 1,
      negativeChecks: 8,
      sourceJobUnchanged: true,
      originalRecordsUnchanged: true,
      liveRecoveryIntegrated: false,
      simulationOnly: true,
    };
    const output = process.env.FRAMEPILOT_RECOVERY_CLAIM_REPORT;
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
    error instanceof Error
      ? error.message
      : "Recovery claim qualification failed.",
  );
  process.exitCode = 1;
});
