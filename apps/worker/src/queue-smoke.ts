import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { CreativeBriefSchema, type JobInput } from "@framepilot/schemas";
import {
  createPool,
  testDatabaseUrl,
  migrate,
  ProjectLifecycle,
  DurableJobQueue,
  leaseFor,
  repositories,
  LeaseLostError,
} from "@framepilot/storage";

function launch(projectId: string) {
  const child = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      fileURLToPath(new URL("./index.ts", import.meta.url)),
      "--test-smoke",
      projectId,
    ],
    { stdio: "inherit" },
  );
  const exited = new Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
  }>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
  return { child, exited };
}
async function waitFor<T>(
  read: () => Promise<T>,
  check: (value: T) => boolean,
  timeoutMs = 15000,
): Promise<T> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const value = await read();
    if (check(value)) return value;
    await sleep(50);
  }
  throw new Error("Verification wait expired.");
}
async function main() {
  const url = loadRuntimeConfig().databaseUrl;
  if (!url) throw new Error("DATABASE_URL missing.");
  const pool = createPool(testDatabaseUrl(url)),
    otherPool = createPool(testDatabaseUrl(url));
  let child: ChildProcess | undefined;
  try {
    const db = await pool.query<{ name: string }>(
      "SELECT current_database() AS name",
    );
    assert.equal(db.rows[0]?.name, "framepilot_test");
    const applied = await migrate(pool);
    assert.deepEqual(await migrate(pool), []);
    const brief = CreativeBriefSchema.parse(
      JSON.parse(
        await readFile(
          resolve(findWorkspaceRoot(), "examples/creative-brief.json"),
          "utf8",
        ),
      ),
    );
    const service = new ProjectLifecycle(pool);
    const { project, draft } = await service.createProject(
      "Queue smoke",
      brief,
    );
    const input: JobInput = {
      schemaVersion: 1,
      kind: "prepare-media",
      projectId: project.id,
      revisionId: draft.revision.id,
    };
    const q = new DurableJobQueue(pool),
      other = new DurableJobQueue(otherPool);
    const options = {
      workerId: randomUUID(),
      projectId: project.id,
      kinds: ["prepare-media"] as const,
      leaseMs: 1000,
    };
    const first = await q.enqueue(input, 2);
    const second = await q.enqueue(input, 1);
    const results = await Promise.all([
      q.claim(options),
      other.claim({ ...options, workerId: randomUUID() }),
    ]);
    const claimed = results.filter((job) => job !== undefined);
    assert.equal(claimed.length, 1);
    const active = claimed[0]!;
    // Ordering is by available_at, created_at, then id; the inserts are sequential.
    const remaining = active.id === first.id ? second : first;
    assert.equal(await other.claim(options), undefined);
    const token = leaseFor(active);
    await q.progress(token, 40);
    assert.equal((await other.get(active.id))?.progress, 40);
    await assert.rejects(
      q.complete({ id: active.id, token: randomUUID() }),
      LeaseLostError,
    );
    await assert.rejects(
      repositories(pool).jobs.updateStatus(active.id, "running", "completed"),
    );
    // A publication error must roll back both the completion and its writes.
    // Extend only this isolated test lease to avoid a timing-sensitive failure.
    await q.heartbeat(token, 10000);
    const publicationError = new Error("Intentional test publication failure");
    await assert.rejects(
      q.complete(token, async (client, job) => {
        assert.equal(job.status, "completed");
        await client.query("UPDATE projects SET title=$2 WHERE id=$1", [
          project.id,
          "Uncommitted publication",
        ]);
        throw publicationError;
      }),
      (error: unknown) => error === publicationError,
    );
    const rolledBack = await other.get(active.id);
    assert.equal(rolledBack?.status, "running");
    assert.equal(rolledBack?.progress, 40);
    assert.equal(rolledBack?.leaseToken, token.token);
    assert.equal(
      (await repositories(otherPool).projects.get(project.id))?.title,
      "Queue smoke",
    );
    await q.complete(token, async (client) => {
      await client.query("UPDATE projects SET title=$2 WHERE id=$1", [
        project.id,
        "Committed publication",
      ]);
    });
    assert.equal(
      (await repositories(otherPool).projects.get(project.id))?.title,
      "Committed publication",
    );
    await assert.rejects(q.complete(token), LeaseLostError);
    assert.equal((await other.get(active.id))?.progress, 100);
    assert.equal((await q.cancelQueued(remaining.id)).status, "cancelled");

    // Active cancellation retains the slot and fences all writes.
    const cancel = await q.enqueue(input, 2);
    const inFlight = await q.claim(options);
    assert.equal(inFlight?.id, cancel.id);
    const cancelLease = leaseFor(inFlight!);
    const requested = await other.requestCancel(cancel.id);
    assert.equal(requested.status, "running");
    assert.ok(requested.cancelRequestedAt);
    assert.equal(await other.claim(options), undefined);
    assert.ok((await q.heartbeat(cancelLease, 1000)).cancelRequestedAt);
    await assert.rejects(q.complete(cancelLease), LeaseLostError);
    await assert.rejects(q.progress(cancelLease, 90), LeaseLostError);
    await assert.rejects(
      q.withLease(cancelLease, async () => undefined),
      LeaseLostError,
    );
    assert.equal(
      (await q.acknowledgeCancellation(cancelLease))?.status,
      "cancelled",
    );
    assert.equal(await q.acknowledgeCancellation(cancelLease), undefined);
    assert.deepEqual(
      (await q.events(cancel.id)).map((e) => e.event),
      ["queued", "claimed", "cancel-requested", "cancelled"],
    );
    const cancelExpired = await q.enqueue(input, 2);
    const heldCancel = await q.claim(options);
    assert.equal(heldCancel?.id, cancelExpired.id);
    await other.requestCancel(cancelExpired.id);
    await sleep(1100);
    assert.equal(await q.claim(options), undefined);
    assert.equal((await q.get(cancelExpired.id))?.status, "cancelled");
    assert.equal((await q.get(cancelExpired.id))?.attempt, 1);
    // A real worker observes the request on heartbeat and stops its handler.
    const cancelWorker = await q.enqueue(input, 2);
    const cancelling = launch(project.id);
    child = cancelling.child;
    await waitFor(
      () => other.get(cancelWorker.id),
      (job) => job?.status === "running" && job.progress === 10,
    );
    await other.requestCancel(cancelWorker.id);
    const cancelled = await waitFor(
      () => q.get(cancelWorker.id),
      (job) => job?.status === "cancelled",
    );
    const cancelledExit = await cancelling.exited;
    child = undefined;
    assert.equal(cancelledExit.code, 0);
    assert.equal(cancelled?.attempt, 1);
    assert.equal(cancelled?.progress, 10);

    const retry = await q.enqueue(input, 2);
    const attempt1 = await q.claim(options);
    assert.equal(attempt1?.id, retry.id);
    assert.equal(
      (await q.fail(leaseFor(attempt1!), "HANDLER_FAILED", true)).status,
      "queued",
    );
    assert.equal(await q.claim(options), undefined);
    await sleep(1100);
    const attempt2 = await other.claim(options);
    assert.equal(attempt2?.attempt, 2);
    assert.equal(
      (await other.fail(leaseFor(attempt2!), "HANDLER_FAILED", true)).status,
      "failed",
    );

    const expired = await q.enqueue(input, 1);
    const finalLease = await q.claim(options);
    assert.equal(finalLease?.id, expired.id);
    await sleep(1100);
    await assert.rejects(
      q.heartbeat(leaseFor(finalLease!), 1000),
      LeaseLostError,
    );
    assert.equal(await other.claim(options), undefined);
    assert.equal((await q.get(expired.id))?.status, "failed");
    assert.equal((await q.get(expired.id))?.errorCode, "LEASE_EXPIRED");

    // Real worker subprocess: kill it after it has persisted progress and renewed its lease.
    const crash = await q.enqueue(input, 2);
    const running = launch(project.id);
    child = running.child;
    const held = await waitFor(
      () => other.get(crash.id),
      (job) => job?.status === "running" && job.progress === 10,
    );
    const oldLease = leaseFor(held!);
    await waitFor(
      () => other.get(crash.id),
      (job) => !!job?.heartbeatAt && job.heartbeatAt !== held?.heartbeatAt,
    );
    child.kill("SIGKILL");
    const killed = await running.exited;
    child = undefined;
    assert.equal(killed.signal, "SIGKILL");
    const abandoned = await q.get(crash.id);
    assert.equal(abandoned?.status, "running");
    assert.equal(abandoned?.progress, 10);
    assert.equal(abandoned?.attempt, 1);
    // No manual row edits: wait for the real lease to expire.
    await sleep(1700);
    await assert.rejects(q.complete(oldLease), LeaseLostError);
    const resumed = launch(project.id);
    child = resumed.child;
    const finished = await waitFor(
      () => q.get(crash.id),
      (job) => job?.status === "completed",
    );
    const exit = await resumed.exited;
    child = undefined;
    assert.equal(exit.code, 0);
    assert.equal(finished?.attempt, 2);
    assert.equal(finished?.progress, 100);
    await assert.rejects(other.progress(oldLease, 50), LeaseLostError);
    console.log(
      JSON.stringify(
        {
          status: "verified",
          database: "framepilot_test",
          applied,
          repeatMigration: [],
          projectId: project.id,
          jobId: crash.id,
          attempt: finished?.attempt,
          progress: finished?.progress,
          exclusiveClaim: true,
          globalSlot: true,
          heartbeat: true,
          staleTokenRejected: true,
          publicationRollback: true,
          atomicPublication: true,
          retryExhaustion: true,
          expiredFinalAttempt: true,
          queuedCancellation: true,
          runningCancellation: true,
          cancellationFencing: true,
          cancellationLeaseExpiry: true,
          workerCancellation: true,
          durableEvents: true,
          workerKilled: true,
          workerRestartRecovery: true,
        },
        null,
        2,
      ),
    );
  } finally {
    if (child) child.kill("SIGKILL");
    await Promise.all([pool.end(), otherPool.end()]);
  }
}
main().catch((error: unknown) => {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "";
  console.error(
    "Queue verification failed." +
      (/^[A-Z0-9_]{1,20}$/.test(code) ? " Code: " + code : ""),
  );
  process.exitCode = 1;
});
