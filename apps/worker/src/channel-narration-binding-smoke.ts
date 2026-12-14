import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { LocalAssetStore, KOKORO_ID, WHISPER_ID } from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  artifactHash,
  ChannelNarrationBindingRepository,
  ChannelProfileRepository,
  createPool,
  migrate,
  repositories,
  transaction,
  WorkflowService,
} from "@framepilot/storage";
import { createChannelNarrationProducer } from "./channel-narration-producer.ts";
import { createChannelNarrationWorkflow } from "./channel-narration-workflow.ts";
import {
  profile,
  profileSha256,
  revision,
} from "./channel-narration-fixture.ts";

const receiptSha256 =
  "5c17aaacb133daddb8e116ce904f6a5f85cf4a9eb146c2994094a7c82f0d6f35";
const audioSha256 =
  "da63ea0d148c64f919a1e9bb2bc5167aaa19bcdbd83fd903c02974562dfa543d";
const scope = {
  projectId: revision.projectId,
  revisionId: revision.id,
  sceneId: "retry-explanation",
};

async function installPriorSchema(pool: ReturnType<typeof createPool>) {
  const directory = new URL(
    "../../../packages/storage/migrations/",
    import.meta.url,
  );
  const files = (await readdir(directory))
    .filter((name) => /^\d{3}_.*\.sql$/.test(name))
    .sort()
    .filter((name) => Number(name.slice(0, 3)) <= 21);
  assert.deepEqual(
    files.map((name) => Number(name.slice(0, 3))),
    Array.from({ length: 21 }, (_, i) => i + 1),
  );
  await transaction(pool, async (client) => {
    await client.query(
      "CREATE TABLE framepilot_migrations (version integer PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    for (const file of files) {
      const sql = await readFile(new URL(file, directory), "utf8");
      await client.query(sql);
      await client.query(
        "INSERT INTO framepilot_migrations(version,sha256) VALUES ($1,$2)",
        [
          Number(file.slice(0, 3)),
          createHash("sha256").update(sql).digest("hex"),
        ],
      );
    }
  });
}

async function main() {
  assert.deepEqual(process.argv.slice(2), ["--private-binding-smoke"]);
  const role = process.env.FP060_TEST_ROLE ?? "";
  const url = new URL(process.env.FP060_TEST_DATABASE_URL ?? "");
  assert.match(role, /^fp060_[a-f0-9]{16}$/);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert(Number(url.port) > 1024 && Number(url.port) !== 5433);
  assert.equal(url.username, role);
  assert.equal(url.pathname, "/" + role);
  assert.match(url.password, /^[a-f0-9]{48}$/);
  assert.equal(url.search + url.hash, "");

  const root = findWorkspaceRoot();
  const prior = await realpath(
    resolve(root, "tmp", "fp060-channel-local-narration-BNkgvtjM"),
  );
  const keyPath = join(prior, "private-receipt.key");
  const info = await lstat(keyPath);
  assert(info.isFile() && info.nlink === 1 && info.size === 32);
  assert.equal(info.mode & 0o077, 0);
  const key = await readFile(keyPath);
  const journal = join(prior, "receipts");
  const store = await LocalAssetStore.create(join(prior, "isolated-store"));
  let providerCalls = 0;
  async function forbidden(): Promise<never> {
    providerCalls++;
    throw new Error("New provider execution is prohibited.");
  }
  const producer = createChannelNarrationProducer({
    store,
    speech: { id: KOKORO_ID, synthesize: forbidden },
    captions: { id: WHISPER_ID, align: forbidden },
    fingerprints: forbidden,
  });
  const pool = createPool(url.toString());
  try {
    assert.deepEqual(
      (
        await pool.query(
          "SELECT current_database() AS name,current_user AS role",
        )
      ).rows,
      [{ name: role, role }],
    );
    assert.equal(
      (
        await pool.query(
          "SELECT 1 FROM pg_tables WHERE schemaname='public' LIMIT 1",
        )
      ).rowCount,
      0,
    );
    await installPriorSchema(pool);
    const profiles = new ChannelProfileRepository(pool);
    assert.equal((await profiles.create(profile)).sha256, profileSha256);
    // Reconstruct only the exact authored qualification fixture. The legacy
    // draft remains pristine; no trigger is disabled or bypassed.
    const { storyboard, ...draft } = revision;
    assert(storyboard);
    await transaction(pool, async (client) => {
      const repo = repositories(client);
      await repo.projects.create("Isolated narration fixture", draft.projectId);
      await repo.revisions.create(draft);
      await client.query(
        "UPDATE projects SET current_draft_revision_id=$1 WHERE id=$2",
        [draft.id, draft.projectId],
      );
      await client.query(
        "INSERT INTO workflow_runs(revision_id,project_id,theme) VALUES ($1,$2,$3)",
        [draft.id, draft.projectId, JSON.stringify(profile.theme)],
      );
      await client.query(
        "INSERT INTO revision_brand_presets(revision_id,preset_id,version) VALUES ($1,$2,$3)",
        [draft.id, profile.theme.id, profile.revision],
      );
    });
    const ledger = await pool.query(
      "SELECT * FROM framepilot_migrations ORDER BY version",
    );
    const legacy = await repositories(pool).revisions.get(revision.id);
    assert.deepEqual(await migrate(pool), [22, 23, 24, 25]);
    assert.deepEqual(await migrate(pool), []);
    const after = await pool.query(
      "SELECT * FROM framepilot_migrations ORDER BY version",
    );
    assert.deepEqual(after.rows.slice(0, 21), ledger.rows);

    const repo = new ChannelNarrationBindingRepository(pool);
    const frozen = await repo.freezeStoryboard(scope, storyboard);
    assert.deepEqual(frozen, await repo.freezeStoryboard(scope, storyboard));
    assert.deepEqual(frozen.revision.storyboard, storyboard);
    // Verify the exact authenticated revision before the negative tests.
    // The historical producer used a whole-second UTC timestamp.
    assert.equal(legacy?.createdAt, "2026-12-08T10:00:00.000Z");
    assert.equal(frozen.revision.createdAt, revision.createdAt);
    assert.deepEqual(
      JSON.parse(JSON.stringify(frozen.revision)),
      JSON.parse(JSON.stringify(revision)),
    );
    const recovered = await producer.recover(
      journal,
      key,
      receiptSha256,
      frozen.revision,
      frozen.profile,
    );
    assert.equal(recovered.receipt.revisionSha256, frozen.revisionSha256);
    await assert.rejects(
      repo.freezeStoryboard(scope, { ...storyboard, title: "Other" }),
      /already frozen/,
    );
    const workflow = createChannelNarrationWorkflow(
      repo,
      producer,
      journal,
      key,
    );
    const wrongKey = createChannelNarrationWorkflow(
      repo,
      producer,
      journal,
      Buffer.alloc(32),
    );
    await assert.rejects(wrongKey.bind(scope, receiptSha256), /authentication/);
    await assert.rejects(
      workflow.bind({ ...scope, sceneId: "other-scene" }, receiptSha256),
      /storyboard/,
    );
    assert.deepEqual(
      (await pool.query("SELECT count(*)::int AS count FROM assets")).rows,
      [{ count: 0 }],
    );
    const [bound, repeated] = await Promise.all([
      workflow.bind(scope, receiptSha256),
      workflow.bind(scope, receiptSha256),
    ]);
    assert.deepEqual(bound, repeated);
    assert.equal(bound.sha256, receiptSha256);
    assert.equal(bound.receipt.audioAsset.sha256, audioSha256);
    assert.equal(bound.receipt.source.audioDurationMs, 25598);
    assert.equal(bound.receipt.source.captions.length, 9);
    assert.equal(bound.receipt.source.durationInFrames, 768);
    assert.equal(artifactHash(bound.receipt), receiptSha256);
    await assert.rejects(workflow.get(scope, "0".repeat(64)), /fingerprint/);
    await assert.rejects(
      workflow.get({ ...scope, projectId: "wrong-project" }, receiptSha256),
      /draft required/,
    );
    await assert.rejects(wrongKey.get(scope, receiptSha256), /authentication/);
    await assert.rejects(
      pool.query(
        `INSERT INTO channel_narration_bindings
         (revision_id,scene_id,receipt_sha256,audio_asset_id,receipt)
         SELECT revision_id,scene_id,receipt_sha256,audio_asset_id,
           jsonb_set(receipt,'{settings,speed}',to_jsonb(1.1::numeric))
         FROM channel_narration_bindings`,
      ),
      { code: "23514" },
    );
    for (const statement of [
      "UPDATE channel_storyboards SET storyboard=storyboard",
      "DELETE FROM channel_storyboards",
      "TRUNCATE channel_storyboards,channel_narration_bindings",
      "UPDATE channel_narration_bindings SET receipt=receipt",
      "DELETE FROM channel_narration_bindings",
      "TRUNCATE channel_narration_bindings",
    ])
      await assert.rejects(pool.query(statement), { code: "23514" });
    await pool.query(
      "UPDATE assets SET metadata=jsonb_set(metadata,'{sizeBytes}',to_jsonb(1)) WHERE id=$1",
      [bound.receipt.audioAsset.id],
    );
    await assert.rejects(
      workflow.get(scope, receiptSha256),
      /identity changed/,
    );
    await pool.query("UPDATE assets SET metadata=$2 WHERE id=$1", [
      bound.receipt.audioAsset.id,
      JSON.stringify(bound.receipt.audioAsset),
    ]);
    const reconnect = createPool(url.toString());
    try {
      const reopened = createChannelNarrationWorkflow(
        new ChannelNarrationBindingRepository(reconnect),
        createChannelNarrationProducer({
          store,
          speech: { id: KOKORO_ID, synthesize: forbidden },
          captions: { id: WHISPER_ID, align: forbidden },
          fingerprints: forbidden,
        }),
        journal,
        key,
      );
      assert.deepEqual(await reopened.get(scope, receiptSha256), bound);
    } finally {
      await reconnect.end();
    }
    await assert.rejects(
      new WorkflowService(pool).submit(revision.id, "generate-storyboard"),
      /profile-aware generation workflow/,
    );
    assert.deepEqual(
      await repositories(pool).revisions.get(revision.id),
      legacy,
    );
    assert.equal(providerCalls, 0);
    const counts = (
      await pool.query(
        `SELECT (SELECT count(*)::int FROM channel_storyboards) AS storyboards,
         (SELECT count(*)::int FROM channel_narration_bindings) AS bindings,
         (SELECT count(*)::int FROM assets) AS assets,
         (SELECT count(*)::int FROM jobs) AS jobs,
         (SELECT count(*)::int FROM exports) AS exports`,
      )
    ).rows[0];
    assert.deepEqual(counts, {
      storyboards: 1,
      bindings: 1,
      assets: 1,
      jobs: 0,
      exports: 0,
    });
    console.log(
      JSON.stringify({
        status: "verified",
        upgrade: [22, 23, 24, 25],
        previousLedgerPreserved: true,
        legacyDraftPreserved: true,
        exactStoryboard: true,
        exactRevisionDigest: true,
        authenticatedReceipt: true,
        exactReplay: true,
        wrongKeyRejected: true,
        wrongSceneRejected: true,
        wrongProjectRejected: true,
        immutableRows: true,
        directMismatchRejected: true,
        registeredMetadataDriftRejected: true,
        reconnectReadback: true,
        legacyJobRejected: true,
        receiptSha256,
        audioSha256,
        providerCalls,
        ...counts,
        databaseScope: "isolated",
      }),
    );
  } finally {
    key.fill(0);
    await pool.end();
  }
}

main().catch((error: unknown) => {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "";
  console.error(
    "Channel narration binding qualification failed:",
    error instanceof assert.AssertionError
      ? error.message
      : "Database or contract failure. Code: " +
          (/^[A-Z0-9_]{1,20}$/.test(code) ? code : "unknown"),
  );
  process.exitCode = 1;
});
