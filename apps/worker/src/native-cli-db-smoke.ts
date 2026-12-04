import assert from "node:assert/strict";
import { realpath } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { LocalAssetStore, verifyStoredIllustration } from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import { IdSchema } from "@framepilot/schemas";
import {
  AssetRepository,
  createPool,
  migrate,
  NativeWorkloadReservation,
} from "@framepilot/storage";
import {
  nativeReservationToken,
  nativeRunnerConfig,
} from "./native-illustration-runner.ts";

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
    ((command === "prepare" || reservationCommand) &&
      process.argv.length === 3) ||
      (command === "verify" && process.argv.length === 4),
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
      assert.equal(result.rows[0]?.count, "0");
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
