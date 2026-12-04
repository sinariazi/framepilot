import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, realpath, rename, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { LocalAssetStore, verifyStoredIllustration } from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import { CreativeBriefSchema, IdSchema } from "@framepilot/schemas";
import {
  AssetRepository,
  createPool,
  DurableJobQueue,
  migrate,
  NativeWorkloadReservation,
  ProjectLifecycle,
} from "@framepilot/storage";
import {
  nativeReservationToken,
  nativeRunnerConfig,
} from "./native-illustration-runner.ts";
import { runWorker } from "./worker.ts";

async function main() {
  const config = nativeRunnerConfig(process.env);
  const nonce = process.env.FP036_DATABASE_NONCE;
  const arg = process.env.FP036_TARGET;
  assert(nonce && /^[a-f0-9]{16}$/.test(nonce) && arg);
  const name = "fp036_" + nonce;
  const url = new URL(config.databaseUrl);
  assert.equal(config.databaseName, name);
  assert.equal(config.databaseRole, name);
  assert.notEqual(url.port, "5433");
  assert.match(url.password, /^[a-f0-9]{48}$/);
  const target = await realpath(arg);
  assert.equal(
    dirname(target),
    await realpath(resolve(findWorkspaceRoot(), "tmp/fp036")),
  );
  assert.match(basename(target), /^native-cli-verification-[a-zA-Z0-9_-]+$/);
  assert.equal(await realpath(config.dataDir), resolve(target, "data"));
  const [command, id] = process.argv.slice(2);
  const reservationCommand =
    command === "reserve" ||
    command === "confirm-reservation" ||
    command === "release";
  assert(
    ((command === "prepare" ||
      command === "create-probe" ||
      reservationCommand) &&
      process.argv.length === 3) ||
      ((command === "verify" ||
        command === "probe-status" ||
        command === "run-probe") &&
        process.argv.length === 4),
  );
  const pool = createPool(config.databaseUrl);
  try {
    const identity = await pool.query(
      "SELECT current_database() AS name, current_user AS role",
    );
    assert.deepEqual(identity.rows, [{ name, role: name }]);
    if (command === "prepare") {
      const empty = await pool.query<{ count: string }>(
        "SELECT count(*) FROM pg_tables WHERE schemaname='public'",
      );
      assert.equal(empty.rows[0]?.count, "0");
      assert.deepEqual(
        await migrate(pool),
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      );
      assert.deepEqual(await migrate(pool), []);
      console.log("PASS: twelve migrations on disposable database.");
      return;
    }
    if (reservationCommand) {
      const token = nativeReservationToken(process.env);
      const reservation = new NativeWorkloadReservation(pool);
      if (command === "reserve") {
        assert.equal(await reservation.tryAcquire(token), true);
        await reservation.assertOwned(token);
        console.log("PASS: private native reservation acquired.");
      } else if (command === "confirm-reservation") {
        await reservation.assertOwned(token);
        console.log("PASS: private native reservation retained.");
      } else {
        assert.equal(process.env.FP036_NATIVE_SHUTDOWN_CONFIRMED, "1");
        await reservation.release(token);
        console.log("PASS: private native reservation released.");
      }
      return;
    }
    const queue = new DurableJobQueue(pool);
    const reservationCount = async () =>
      Number(
        (
          await pool.query<{ count: string }>(
            "SELECT count(*) FROM native_workload_reservation",
          )
        ).rows[0]?.count,
      );
    const readProbe = async (probeId: string) => {
      const job = await queue.get(IdSchema.parse(probeId));
      assert(job && job.input.kind === "prepare-media");
      assert.equal(job.maxAttempts, 1);
      const identity = await pool.query(
        "SELECT id,project_id,revision_id FROM jobs",
      );
      assert.deepEqual(identity.rows, [
        {
          id: job.id,
          project_id: job.input.projectId,
          revision_id: job.input.revisionId,
        },
      ]);
      return job;
    };
    if (command === "create-probe") {
      const reservation = new NativeWorkloadReservation(pool);
      await reservation.assertOwned(nativeReservationToken(process.env));
      for (const table of ["projects", "revisions", "jobs"]) {
        const count = await pool.query<{ count: string }>(
          "SELECT count(*) FROM " + table,
        );
        assert.equal(count.rows[0]?.count, "0");
      }
      const brief = CreativeBriefSchema.parse(
        JSON.parse(
          await readFile(
            resolve(findWorkspaceRoot(), "examples/creative-brief.json"),
            "utf8",
          ),
        ),
      );
      const { project, draft } = await new ProjectLifecycle(
        pool,
      ).createProject("Private native reservation probe", brief);
      const job = await queue.enqueue(
        {
          schemaVersion: 1,
          kind: "prepare-media",
          projectId: project.id,
          revisionId: draft.revision.id,
        },
        1,
      );
      console.log(JSON.stringify({ jobId: job.id, projectId: project.id }));
      return;
    }
    if (command === "probe-status" || command === "run-probe") {
      const probeId = IdSchema.parse(id);
      const job = await readProbe(probeId);
      if (command === "probe-status") {
        console.log(
          JSON.stringify({
            jobId: job.id,
            status: job.status,
            attempt: job.attempt,
            progress: job.progress,
            reservations: await reservationCount(),
          }),
        );
        return;
      }
      // Real runWorker/queue transactions in a separate process, but an
      // intentionally deterministic handler: no production media or LLM work.
      assert.equal(process.env.FP_NATIVE_WORKLOAD_TOKEN, undefined);
      assert.equal(job.status, "queued");
      assert.equal(job.attempt, 0);
      assert.equal(await reservationCount(), 1);
      const controller = new AbortController();
      const workerId = randomUUID();
      let blockedPolls = 0;
      let handlerCalls = 0;
      const deadline = Date.now() + 900_000;
      while (Date.now() < deadline) {
        await runWorker(
          queue,
          {
            "prepare-media": async ({ job, progress }) => {
              assert.equal(job.id, probeId);
              assert.equal(job.attempt, 1);
              assert.equal(await reservationCount(), 0);
              handlerCalls++;
              await progress(50);
            },
          },
          {
            workerId,
            projectId: job.input.projectId,
            once: true,
            signal: controller.signal,
          },
        );
        const current = await readProbe(probeId);
        if (current.status === "completed") {
          assert.equal(current.attempt, 1);
          assert.equal(current.progress, 100);
          assert.equal(handlerCalls, 1);
          assert(blockedPolls >= 1);
          assert.equal(await reservationCount(), 0);
          const events = await queue.events(probeId);
          assert.equal(events.filter((e) => e.event === "claimed").length, 1);
          assert.equal(
            events.filter((e) => e.event === "completed").length,
            1,
          );
          console.log(
            JSON.stringify({
              jobId: probeId,
              status: "completed",
              attempt: 1,
              progress: 100,
              blockedPolls,
              handlerCalls,
            }),
          );
          return;
        }
        assert.equal(current.status, "queued");
        assert.equal(current.attempt, 0);
        assert.equal(handlerCalls, 0);
        blockedPolls++;
        if (blockedPolls === 1) {
          assert.equal(await reservationCount(), 1);
          const temporary = resolve(target, "probe-blocked.tmp");
          await writeFile(
            temporary,
            JSON.stringify({
              jobId: probeId,
              status: "queued",
              attempt: 0,
              handlerCalls: 0,
              blockedPolls,
            }) + "\n",
            { flag: "wx" },
          );
          await rename(temporary, resolve(target, "probe-blocked.json"));
        }
        await sleep(250);
      }
      throw new Error("Private managed worker probe deadline expired.");
    }
    const assetId = IdSchema.parse(id);
    const store = await LocalAssetStore.create(config.dataDir);
    const receipt = await store.readIllustration(assetId);
    await verifyStoredIllustration(store, receipt.asset, config.ffmpegPath);
    const repo = new AssetRepository(pool);
    assert.deepEqual(await repo.get(assetId), receipt.asset);
    const discovery = await repo.listIllustrations(1);
    assert.deepEqual(discovery, { assets: [receipt.asset], nextCursor: null });
    assert.deepEqual(await repo.listIllustrations(1, assetId), {
      assets: [],
      nextCursor: null,
    });
    const row = await pool.query(
      "SELECT xmin::text AS version, id, sha256, metadata FROM assets",
    );
    assert.equal(row.rows.length, 1);
    assert.equal(row.rows[0]?.id, assetId);
    assert.equal(row.rows[0]?.sha256, receipt.asset.sha256);
    const probeId = process.env.FP036_NATIVE_PROBE_JOB_ID;
    if (probeId) {
      const probe = await readProbe(probeId);
      assert(
        (probe.status === "queued" && probe.attempt === 0) ||
          (probe.status === "completed" &&
            probe.attempt === 1 &&
            probe.progress === 100),
      );
    }
    for (const table of [
      "projects",
      "revisions",
      "jobs",
      "exports",
      "frozen_manifests",
      "workflow_runs",
      "render_attempts",
      "export_artifacts",
    ]) {
      const result = await pool.query<{ count: string }>(
        "SELECT count(*) FROM " + table,
      );
      const expected =
        probeId && ["projects", "revisions", "jobs"].includes(table) ? "1" : "0";
      assert.equal(result.rows[0]?.count, expected);
    }
    console.log(JSON.stringify({ receipt, discovery, row: row.rows[0] }));
  } finally {
    await pool.end();
  }
}

main().catch(() => {
  console.error("Native CLI database verification failed.");
  process.exitCode = 1;
});
