import assert from "node:assert/strict";
import { mkdir, realpath, rename, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { LocalAssetStore } from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  AssetRepository,
  createPool,
  migrate,
  transaction,
} from "@framepilot/storage";
import { NativeIllustrationService } from "./native-illustration.ts";

const sourceId = "1f092c92-1571-41a6-be90-b164f79f71f6";
const sourceHash =
  "97529a4e3cf4c1bf7eefb5b02e09dc449f59af6885f4f33f418044aea4b55488";

async function main() {
  const root = await realpath(resolve(findWorkspaceRoot(), "tmp/fp036"));
  const arg = process.env.FP036_TARGET;
  const connection = process.env.FP036_DATABASE_URL;
  const nonce = process.env.FP036_DATABASE_NONCE;
  assert(arg && connection && nonce, "Explicit disposable database required.");
  assert.match(nonce, /^[a-f0-9]{16}$/);
  const target = await realpath(arg);
  assert.equal(dirname(target), root);
  assert.match(basename(target), /^registration-db-verification-[a-zA-Z0-9]+$/);
  const name = "fp036_" + nonce;
  const url = new URL(connection);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.username, name);
  assert.equal(url.pathname, "/" + name);
  assert.match(url.password, /^[a-f0-9]{48}$/);
  assert(Number(url.port) >= 1024 && url.port !== "5433");
  assert(!url.search && !url.hash);

  const data = resolve(target, "data");
  await mkdir(data, { mode: 0o700 });
  const source = await LocalAssetStore.create(
    resolve(root, "receipt-verification-VCARquzW", "data"),
  );
  const receipt = await source.readIllustration(sourceId);
  const loaded = await source.read(sourceId);
  assert.equal(receipt.asset.sha256, sourceHash);
  assert.deepEqual(loaded.asset, receipt.asset);
  const store = await LocalAssetStore.create(data);
  const copy = async () => {
    const asset = await store.put(loaded.bytes, {
      kind: "image",
      mimeType: "image/png",
      width: receipt.evidence.width,
      height: receipt.evidence.height,
      provenance: receipt.asset.provenance,
    });
    assert.notEqual(asset.id, sourceId);
    return store.recordIllustration({ asset, evidence: receipt.evidence });
  };

  const pool = createPool(connection);
  const otherPool = createPool(connection);
  try {
    for (const db of [pool, otherPool]) {
      const identity = await db.query<{ name: string; role: string }>(
        "SELECT current_database() AS name, current_user AS role",
      );
      assert.deepEqual(identity.rows, [{ name, role: name }]);
    }
    const empty = await pool.query<{ count: string }>(
      "SELECT count(*) FROM pg_tables WHERE schemaname='public'",
    );
    assert.equal(empty.rows[0]?.count, "0");
    assert.deepEqual(
      await migrate(pool),
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    );
    assert.deepEqual(await migrate(otherPool), []);

    const repo = new AssetRepository(pool);
    const other = new AssetRepository(otherPool);
    const noInference = {
      async generateAndStore(): Promise<never> {
        throw new Error("Inference forbidden during registration acceptance.");
      },
    };
    const ffmpeg = process.env.FP036_FFMPEG_PATH ?? "ffmpeg";
    const service = new NativeIllustrationService(
      store,
      repo,
      noInference,
      ffmpeg,
    );
    const competing = new NativeIllustrationService(
      store,
      other,
      noInference,
      ffmpeg,
    );
    const count = async () =>
      Number(
        (await pool.query<{ count: string }>("SELECT count(*) FROM assets"))
          .rows[0]?.count,
      );

    const first = await copy();
    assert.equal(await count(), 0);
    await assert.rejects(
      service.register(first.asset.id, "f".repeat(64)),
      /digest mismatch/,
    );
    assert.equal(await count(), 0);
    // Two independent connections compete on the same unique key.
    const registered = await Promise.all([
      service.register(first.asset.id, sourceHash),
      competing.register(first.asset.id, sourceHash),
    ]);
    for (const result of registered)
      assert.deepEqual(result, { asset: first.asset, receipt: first });
    assert.equal(await count(), 1);
    assert.deepEqual(await other.get(first.asset.id), first.asset);
    const before = await pool.query(
      "SELECT xmin::text AS version, metadata FROM assets WHERE id=$1",
      [first.asset.id],
    );
    await service.register(first.asset.id, sourceHash);
    await assert.rejects(
      other.registerIllustration({
        ...first,
        asset: { ...first.asset, createdAt: "2000-01-01T00:00:00Z" },
      }),
      /identity conflict/,
    );
    assert.deepEqual(
      (
        await otherPool.query(
          "SELECT xmin::text AS version, metadata FROM assets WHERE id=$1",
          [first.asset.id],
        )
      ).rows,
      before.rows,
    );
    console.log("PASS: concurrent registration, exact retry, no row update.");

    const second = await copy();
    const rollback = new Error("Intentional registration rollback");
    await assert.rejects(
      transaction(pool, async (client) => {
        const repository = new AssetRepository(client);
        await repository.registerIllustration(second);
        assert.equal(await other.get(second.asset.id), undefined);
        throw rollback;
      }),
      (error: unknown) => error === rollback,
    );
    assert.equal(await other.get(second.asset.id), undefined);
    assert.equal(await count(), 1);
    assert.deepEqual(await store.readIllustration(second.asset.id), second);
    await service.register(second.asset.id, sourceHash);
    assert.equal(await count(), 2);
    console.log("PASS: real rollback and receipt-backed recovery.");

    const third = await copy();
    const path = resolve(store.root, third.asset.id, "generation.json");
    const held = resolve(target, "held-receipt.json");
    await rename(path, held);
    try {
      await assert.rejects(service.register(third.asset.id, sourceHash), {
        code: "NOT_FOUND",
      });
      assert.equal(await other.get(third.asset.id), undefined);
      assert.equal(await count(), 2);
    } finally {
      await rename(held, path);
    }
    assert.deepEqual(await store.readIllustration(third.asset.id), third);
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
      const rows = await pool.query<{ count: string }>(
        "SELECT count(*) FROM " + table,
      );
      assert.equal(rows.rows[0]?.count, "0");
    }
    await writeFile(
      resolve(target, "registration-outcome.json"),
      JSON.stringify(
        {
          passed: true,
          migrationsApplied: 12,
          concurrentRegistrationAttempts: 2,
          registeredAssets: 2,
          unchangedExistingRow: true,
          conflictingIdentityRejected: true,
          rollbackVerified: true,
          receiptRecoveryVerified: true,
          missingReceiptRejected: true,
          wrongDigestRejected: true,
          registeredJobs: 0,
          inferencePerformed: false,
          livePublicationQualified: false,
          deploymentAuthorized: false,
        },
        null,
        2,
      ) + "\n",
      { flag: "wx", mode: 0o600 },
    );
    console.log("FP-036 ISOLATED POSTGRESQL REGISTRATION VERIFIED");
  } finally {
    await Promise.all([pool.end(), otherPool.end()]);
  }
}

main().catch((error: unknown) => {
  // Do not expose connection URLs or credentials in qualification output.
  console.error(
    error instanceof Error ? error.message : "Registration failed.",
  );
  process.exitCode = 1;
});
