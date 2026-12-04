import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  realpath,
  rename,
  rmdir,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { once } from "node:events";
import { basename, dirname, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { findWorkspaceRoot } from "@framepilot/runtime";
import { CreativeBriefSchema, ThemeSchema } from "@framepilot/schemas";
import {
  createPool,
  inspectNativeWorkload,
  leaseFor,
  migrate,
  NativeWorkloadReservation,
  WorkflowService,
} from "@framepilot/storage";
import { runWorker } from "./worker.ts";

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

  const args = process.argv.slice(2);
  assert(
    args.length === 0 || (args.length === 1 && args[0] === "--crash-owner"),
  );
  if (args[0] === "--crash-owner") {
    const token = process.env.FP036_CRASH_OWNER_TOKEN;
    assert(token && /^[a-f0-9-]{36}$/.test(token));
    const pool = createPool(connection);
    try {
      assert.deepEqual(
        (
          await pool.query(
            "SELECT current_database() AS name,current_user AS role",
          )
        ).rows,
        [{ name, role: name }],
      );
      const reservation = new NativeWorkloadReservation(pool);
      assert.equal(await reservation.tryAcquire(token), true);
      await reservation.assertOwned(token);
      const temporary = resolve(target, "crash-owner-ready.tmp");
      await writeFile(
        temporary,
        JSON.stringify({ acquired: true, pid: process.pid }) + "\n",
        { flag: "wx" },
      );
      await rename(temporary, resolve(target, "crash-owner-ready.json"));
      // The parent deliberately terminates this owned process. No native
      // provider or inference is started; never release in this branch.
      await sleep(60_000);
      throw new Error("Crash owner was not terminated by its supervisor.");
    } finally {
      await pool.end();
    }
  }

  const statusReports: unknown[] = [];
  const statusCli = async () => {
    // No ambient token/model configuration is passed to the actual CLI.
    const result = await promisify(execFile)(
      process.execPath,
      [
        "--import",
        "tsx",
        fileURLToPath(new URL("./native-illustration-cli.ts", import.meta.url)),
        "status",
      ],
      {
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          TMPDIR: process.env.TMPDIR,
          FP_NATIVE_ILLUSTRATION_ENABLED: "1",
          FP_NATIVE_DATABASE_URL: connection,
          FP_NATIVE_DATA_DIR: resolve(target, "data"),
        },
        timeout: 15_000,
      },
    );
    assert.equal(result.stderr, "");
    const report = JSON.parse(result.stdout);
    assert.deepEqual(Object.keys(report).sort(), [
      "advisoryOnly",
      "generationLock",
      "status",
      "workload",
    ]);
    assert.deepEqual(Object.keys(report.workload).sort(), [
      "acquiredAt",
      "queuedJobs",
      "runningJobs",
      "state",
    ]);
    assert.equal(report.status, "native-workload-status");
    assert.equal(report.advisoryOnly, true);
    assert.equal(report.generationLock, "absent");
    statusReports.push(report);
    return report.workload;
  };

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
    assert.deepEqual(await statusCli(), {
      state: "schema-unavailable",
      queuedJobs: null,
      runningJobs: null,
      acquiredAt: null,
    });
    assert.deepEqual(
      await migrate(first),
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    );
    assert.deepEqual(await migrate(second), []);
    assert.deepEqual(await inspectNativeWorkload(third), {
      state: "idle",
      queuedJobs: 0,
      runningJobs: 0,
      acquiredAt: null,
    });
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
    const reserved = await statusCli();
    assert.equal(reserved.state, "reserved");
    assert.equal(reserved.queuedJobs, 1);
    assert.equal(reserved.runningJobs, 0);
    assert.equal(typeof reserved.acquiredAt, "string");
    assert(Number.isFinite(Date.parse(reserved.acquiredAt)));
    assert(!JSON.stringify(reserved).includes(owner));
    assert.deepEqual(reserved, await inspectNativeWorkload(third));
    assert.equal(await c.tryAcquire(randomUUID()), false);
    await c.release(owner);
    assert.deepEqual(await inspectNativeWorkload(third), {
      state: "busy",
      queuedJobs: 1,
      runningJobs: 0,
      acquiredAt: null,
    });
    await assert.rejects(c.assertOwned(owner), /ownership mismatch/);
    await assert.rejects(c.release(owner), /ownership mismatch/);
    assert.equal(await c.tryAcquire(randomUUID()), false);
    const job = await service.queue.claim(claim);
    assert(job && job.id === submitted.jobId);
    assert.equal(job.attempt, 1);
    assert.deepEqual(await inspectNativeWorkload(third), {
      state: "busy",
      queuedJobs: 0,
      runningJobs: 1,
      acquiredAt: null,
    });
    assert.equal(await c.tryAcquire(randomUUID()), false);
    await service.queue.fail(leaseFor(job), "PERMANENT_FAILURE", false);
    const final = randomUUID();
    assert.equal(await c.tryAcquire(final), true);
    assert.equal(await service.queue.claim(claim), undefined);
    await c.release(final);

    // Separate owner process: prove a real abrupt exit leaves the durable
    // reservation intact. Recovery here is private and deliberately bounded:
    // the only owner process is our own child, and no provider was started.
    const crashToken = randomUUID();
    await writeFile(
      resolve(target, "crash-owner-token.txt"),
      crashToken + "\n",
      { flag: "wx", mode: 0o600 },
    );
    const child = spawn(
      process.execPath,
      ["--import", "tsx", fileURLToPath(import.meta.url), "--crash-owner"],
      {
        env: { ...process.env, FP036_CRASH_OWNER_TOKEN: crashToken },
        stdio: "ignore",
      },
    );
    const exited = new Promise<{
      code: number | null;
      signal: NodeJS.Signals | null;
    }>((done) => {
      child.once("exit", (code, signal) => done({ code, signal }));
      child.once("error", () => done({ code: null, signal: null }));
    });
    try {
      const deadline = Date.now() + 15_000;
      let ready: { acquired: boolean; pid: number } | undefined;
      while (Date.now() < deadline) {
        try {
          ready = JSON.parse(
            await readFile(resolve(target, "crash-owner-ready.json"), "utf8"),
          );
          break;
        } catch (error) {
          if (
            !(error instanceof Error) ||
            !("code" in error) ||
            error.code !== "ENOENT"
          )
            throw error;
          assert.equal(child.exitCode, null);
          assert.equal(child.signalCode, null);
          await sleep(50);
        }
      }
      assert.deepEqual(ready, { acquired: true, pid: child.pid });
      await c.assertOwned(crashToken);
      const recoveryProject = await service.create(
        "Private native owner crash qualification",
        brief,
        theme,
      );
      const recoveryJob = await service.submit(
        recoveryProject.revisionId,
        "generate-storyboard",
        1,
      );
      const recoveryClaim = {
        ...claim,
        projectId: recoveryProject.projectId,
      };
      assert.equal(await service.queue.claim(recoveryClaim), undefined);
      assert.equal((await service.queue.get(recoveryJob.jobId))?.attempt, 0);
      assert.equal(child.kill("SIGKILL"), true);
      const death = await exited;
      assert.deepEqual(death, { code: null, signal: "SIGKILL" });
      await c.assertOwned(crashToken);
      await assert.rejects(c.release(randomUUID()), /ownership mismatch/);
      assert.equal(await c.tryAcquire(randomUUID()), false);
      assert.equal(await service.queue.claim(recoveryClaim), undefined);
      const deferred = await service.queue.get(recoveryJob.jobId);
      assert(deferred);
      assert.equal(deferred.status, "queued");
      assert.equal(deferred.attempt, 0);
      // Explicit release only after observing our owned child's actual exit.
      // No production recovery operation or arbitrary PID is accepted here.
      await c.release(crashToken);
      await assert.rejects(c.assertOwned(crashToken), /ownership mismatch/);
      let calls = 0;
      await runWorker(
        service.queue,
        {
          "generate-storyboard": async ({ job, progress }) => {
            assert.equal(job.id, recoveryJob.jobId);
            assert.equal(job.attempt, 1);
            calls++;
            await progress(50);
          },
        },
        {
          workerId: randomUUID(),
          projectId: recoveryProject.projectId,
          workflowOnly: true,
          once: true,
          signal: new AbortController().signal,
        },
      );
      const recovered = await service.queue.get(recoveryJob.jobId);
      assert(recovered);
      assert.equal(recovered.status, "completed");
      assert.equal(recovered.attempt, 1);
      assert.equal(recovered.progress, 100);
      assert.equal(calls, 1);
      const events = await service.queue.events(recoveryJob.jobId);
      assert.equal(events.filter((e) => e.event === "claimed").length, 1);
      assert.equal(events.filter((e) => e.event === "completed").length, 1);
      await writeFile(
        resolve(target, "crash-recovery-outcome.json"),
        JSON.stringify(
          {
            passed: true,
            ownerKilled: true,
            survivedOwnerCrash: true,
            wrongOwnerRejected: true,
            queueDeferredAfterCrash: true,
            explicitReleaseAfterOwnedExit: true,
            workerCompletedAfterRelease: true,
            deferredAttempt: deferred.attempt,
            finalAttempt: recovered.attempt,
            handlerCalls: calls,
            additionalInference: false,
            productionDeploymentAuthorized: false,
          },
          null,
          2,
        ) + "\n",
        { flag: "wx" },
      );
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
        await exited;
      }
    }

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
    assert.deepEqual(await statusCli(), {
      state: "idle",
      queuedJobs: 0,
      runningJobs: 0,
      acquiredAt: null,
    });
    // Exercise the real operator commands against this disposable schema.
    // No model configuration is supplied and no native generation is invoked.
    const operatorCli = async (args: string[], enabled = true) => {
      const result = await promisify(execFile)(
        process.execPath,
        [
          "--import",
          "tsx",
          fileURLToPath(
            new URL("./native-illustration-cli.ts", import.meta.url),
          ),
          ...args,
        ],
        {
          env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            TMPDIR: process.env.TMPDIR,
            FP_NATIVE_ILLUSTRATION_ENABLED: "1",
            FP_NATIVE_OPERATOR_ENABLED: enabled ? "1" : "0",
            FP_NATIVE_DATABASE_URL: connection,
            FP_NATIVE_DATA_DIR: resolve(target, "data"),
          },
          timeout: 15_000,
        },
      );
      assert.equal(result.stderr, "");
      return JSON.parse(result.stdout);
    };
    const refusal = (error: unknown) =>
      error instanceof Error &&
      "code" in error &&
      error.code === 1 &&
      "stdout" in error &&
      error.stdout === "";
    const ownerFile = resolve(target, "operator-owner.json");
    const wrongFile = resolve(target, "operator-wrong-owner.json");
    const releaseArgs = ["release", ownerFile, "--confirm-native-stopped"];
    await assert.rejects(operatorCli(["reserve", ownerFile], false), refusal);
    assert.deepEqual(await operatorCli(["reserve", ownerFile]), {
      status: "native-reservation-acquired",
    });
    const ownerBytes = await readFile(ownerFile);
    await assert.rejects(operatorCli(["reserve", ownerFile]), refusal);
    assert.deepEqual(await readFile(ownerFile), ownerBytes);
    await assert.rejects(operatorCli(["reserve", wrongFile]), refusal);
    await assert.rejects(
      operatorCli(["release", wrongFile, "--confirm-native-stopped"]),
      refusal,
    );
    await assert.rejects(operatorCli(["release", ownerFile]), refusal);
    const operatorProject = await service.create(
      "Private operator reservation qualification",
      brief,
      theme,
    );
    const operatorJob = await service.submit(
      operatorProject.revisionId,
      "generate-storyboard",
      1,
    );
    const operatorClaim = {
      ...claim,
      projectId: operatorProject.projectId,
    };
    assert.equal(await service.queue.claim(operatorClaim), undefined);
    const lockPath = resolve(target, "data/.native-illustration.lock");
    await mkdir(lockPath);
    try {
      await assert.rejects(operatorCli(releaseArgs), refusal);
    } finally {
      await rmdir(lockPath);
    }
    const listener = createServer((socket) => socket.destroy());
    try {
      listener.listen(8188, "127.0.0.1");
      await once(listener, "listening");
      await assert.rejects(operatorCli(releaseArgs), refusal);
    } finally {
      if (listener.listening) {
        const closed = once(listener, "close");
        listener.close();
        await closed;
      }
    }
    assert.equal(await service.queue.claim(operatorClaim), undefined);
    const operatorDeferred = await service.queue.get(operatorJob.jobId);
    assert(operatorDeferred);
    assert.equal(operatorDeferred.status, "queued");
    assert.equal(operatorDeferred.attempt, 0);
    assert.deepEqual(await operatorCli(releaseArgs), {
      status: "native-reservation-released",
    });
    assert.deepEqual(await readFile(ownerFile), ownerBytes);
    await assert.rejects(operatorCli(releaseArgs), refusal);
    const claimedOperatorJob = await service.queue.claim(operatorClaim);
    assert(claimedOperatorJob && claimedOperatorJob.id === operatorJob.jobId);
    assert.equal(claimedOperatorJob.attempt, 1);
    await service.queue.fail(
      leaseFor(claimedOperatorJob),
      "PERMANENT_FAILURE",
      false,
    );
    assert.deepEqual(await inspectNativeWorkload(third), {
      state: "idle",
      queuedJobs: 0,
      runningJobs: 0,
      acquiredAt: null,
    });
    await writeFile(
      resolve(target, "operator-reservation-outcome.json"),
      JSON.stringify(
        {
          passed: true,
          explicitOptInRequired: true,
          durableOwnerRecord: true,
          duplicateRecordRejected: true,
          competingReservationRejected: true,
          wrongOwnerRejected: true,
          missingShutdownConfirmationRejected: true,
          generationLockBlockedRelease: true,
          listenerBlockedRelease: true,
          deferredAttempt: operatorDeferred.attempt,
          exactReleaseVerified: true,
          repeatReleaseRejected: true,
          resumedAttempt: claimedOperatorJob.attempt,
          finalReservations: 0,
          additionalInference: false,
          productionDeploymentAuthorized: false,
        },
        null,
        2,
      ) + "\n",
      { flag: "wx" },
    );
    await writeFile(
      resolve(target, "native-status-reports.json"),
      JSON.stringify(statusReports, null, 2) + "\n",
      { flag: "wx" },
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
          ownerCrashRecoveryVerified: true,
          nativeStatusCliVerified: true,
          operatorReservationCliVerified: true,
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
