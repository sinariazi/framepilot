import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { findWorkspaceRoot } from "@framepilot/runtime";
import { CreativeBriefSchema, ThemeSchema } from "@framepilot/schemas";
import {
  createPool,
  leaseFor,
  migrate,
  NativeWorkloadReservation,
  WorkflowService,
} from "@framepilot/storage";

async function main() {
  const root = findWorkspaceRoot();
  const nonce = process.env.FP036_DATABASE_NONCE;
  const connection = process.env.DATABASE_URL;
  const arg = process.env.FP036_TARGET;
  assert(process.env.FP036_COORDINATION_QUALIFICATION === "1");
  assert(nonce && connection && arg);
  assert.match(nonce, /^[a-f0-9]{16}$/);
  const target = await realpath(arg);
  assert.equal(dirname(target), await realpath(resolve(root, "tmp/fp036")));
  assert.match(basename(target), /^publication-verification-[a-zA-Z0-9_-]+$/);
  const url = new URL(connection);
  const name = "fp036_" + nonce;
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.username, name);
  assert.equal(url.pathname, "/" + name);
  assert.match(url.password, /^[a-f0-9]{48}$/);
  assert(Number(url.port) >= 1024 && url.port !== "5433");
  assert(!url.search && !url.hash);

  const first = createPool(connection);
  const second = createPool(connection);
  const third = createPool(connection);
  let firstClosed = false;
  let secondClosed = false;
  try {
    for (const pool of [first, second, third]) {
      assert.deepEqual(
        (
          await pool.query(
            "SELECT current_database() AS name,current_user AS role",
          )
        ).rows,
        [{ name, role: name }],
      );
    }
    assert.equal(
      (
        await first.query(
          "SELECT count(*) FROM pg_tables WHERE schemaname='public'",
        )
      ).rows[0]?.count,
      "0",
    );
    assert.deepEqual(
      await migrate(first),
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    );
    assert.deepEqual(await migrate(second), []);
    const a = new NativeWorkloadReservation(first);
    const b = new NativeWorkloadReservation(second);
    const tokens = [randomUUID(), randomUUID()];
    await assert.rejects(a.assertOwned(tokens[0]!), /ownership mismatch/);
    const acquired = await Promise.all([
      a.tryAcquire(tokens[0]!),
      b.tryAcquire(tokens[1]!),
    ]);
    assert.equal(acquired.filter(Boolean).length, 1);
    const owner = tokens[acquired[0] ? 0 : 1]!;
    const wrong = tokens[acquired[0] ? 1 : 0]!;
    // Close the winning connection pool before exercising the reservation.
    // The persistent row must survive session shutdown regardless of winner.
    if (acquired[0]) {
      await first.end();
      firstClosed = true;
    } else {
      await second.end();
      secondClosed = true;
    }
    const c = new NativeWorkloadReservation(third);
    assert.equal(await c.tryAcquire(owner), false);
    await c.assertOwned(owner);
    await assert.rejects(c.assertOwned(wrong), /ownership mismatch/);
    await assert.rejects(c.release(wrong), /ownership mismatch/);
    const service = new WorkflowService(third);
    const brief = CreativeBriefSchema.parse(
      JSON.parse(
        await readFile(resolve(root, "examples/creative-brief.json"), "utf8"),
      ),
    );
    const theme = ThemeSchema.parse(
      JSON.parse(await readFile(resolve(root, "examples/theme.json"), "utf8")),
    );
    const { projectId, revisionId } = await service.create(
      "Native coordination qualification",
      brief,
      theme,
    );
    const submitted = await service.submit(
      revisionId,
      "generate-storyboard",
      1,
    );
    const claim = {
      workerId: randomUUID(),
      projectId,
      kinds: ["generate-storyboard"] as const,
      workflowOnly: true,
    };
    assert.equal(await service.queue.claim(claim), undefined);
    const waiting = await service.queue.get(submitted.jobId);
    assert.equal(waiting?.status, "queued");
    assert.equal(waiting?.attempt, 0);
    await c.assertOwned(owner);
    assert.equal(await c.tryAcquire(randomUUID()), false);
    await c.release(owner);
    await assert.rejects(c.assertOwned(owner), /ownership mismatch/);
    await assert.rejects(c.release(owner), /ownership mismatch/);
    assert.equal(await c.tryAcquire(randomUUID()), false);
    const job = await service.queue.claim(claim);
    assert(job && job.id === submitted.jobId);
    assert.equal(job.attempt, 1);
    assert.equal(await c.tryAcquire(randomUUID()), false);
    await service.queue.fail(leaseFor(job), "PERMANENT_FAILURE", false);
    const final = randomUUID();
    assert.equal(await c.tryAcquire(final), true);
    assert.equal(await service.queue.claim(claim), undefined);
    await c.release(final);
    assert.equal(
      (await third.query("SELECT count(*) FROM native_workload_reservation"))
        .rows[0]?.count,
      "0",
    );
    assert.equal(
      (
        await third.query(
          "SELECT count(*) FROM jobs WHERE status IN ('queued','running')",
        )
      ).rows[0]?.count,
      "0",
    );
    await writeFile(
      resolve(target, "coordination-outcome.json"),
      JSON.stringify(
        {
          passed: true,
          migrationsApplied: 12,
          concurrentReservations: 2,
          successfulReservations: 1,
          survivedSessionClose: true,
          wrongOwnerRejected: true,
          ownershipAssertionVerified: true,
          ownershipRetainedWithQueuedWork: true,
          ownershipRejectedAfterRelease: true,
          deferredJobAttempt: 0,
          queuedAndRunningBlockNative: true,
          claimResumedAfterRelease: true,
          finalReservations: 0,
          additionalInference: false,
          deploymentAuthorized: false,
        },
        null,
        2,
      ) + "\n",
      { flag: "wx" },
    );
    console.log(
      "PASS: Real PostgreSQL native reservation and managed queue exclusion.",
    );
  } finally {
    if (!firstClosed) await first.end();
    if (!secondClosed) await second.end();
    await third.end();
  }
}
main().catch((error: unknown) => {
  console.error(
    error instanceof assert.AssertionError
      ? error.message
      : "Native coordination qualification failed.",
  );
  process.exitCode = 1;
});
