import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import type { Pool } from "pg";
import { ChannelProfileV1Schema } from "@framepilot/schemas";
import humanInput from "../../../examples/channel-the-human-paradox.json" with { type: "json" };
import { channelSceneFixture } from "./channel-scene-artifacts.fixture.ts";
import {
  artifactHash,
  ChannelProfileRepository,
  ChannelSceneArtifactRepository,
  createPool,
  migrate,
  repositories,
  transaction,
  WorkflowService,
} from "./index.ts";

async function installPriorSchema(pool: Pool) {
  const directory = new URL("../migrations/", import.meta.url);
  const files = (await readdir(directory))
    .filter((name) => /^\d{3}_.*\.sql$/.test(name))
    .sort()
    .filter((name) => Number(name.slice(0, 3)) <= 20);
  assert.deepEqual(
    files.map((name) => Number(name.slice(0, 3))),
    Array.from({ length: 20 }, (_, i) => i + 1),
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
  const role = process.env.FP060_TEST_ROLE ?? "";
  const url = new URL(process.env.FP060_TEST_DATABASE_URL ?? "");
  assert.match(role, /^fp060_[a-f0-9]{16}$/);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.ok(Number(url.port) > 1024 && Number(url.port) !== 5433);
  assert.equal(url.username, role);
  assert.equal(url.pathname, "/" + role);
  assert.match(url.password, /^[a-f0-9]{48}$/);
  assert.equal(url.search + url.hash, "");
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
    const fixture = channelSceneFixture();
    const profiles = new ChannelProfileRepository(pool);
    const workflow = new WorkflowService(pool);
    const scenes = new ChannelSceneArtifactRepository(pool);
    const first = await profiles.create(fixture.profileSnapshot);
    const human = await profiles.create(
      ChannelProfileV1Schema.parse(humanInput),
    );
    const request = (stored: typeof first) => ({
      profile: {
        presetId: stored.profile.theme.id,
        presetVersion: stored.profile.revision,
      },
      topic: "Private storage fixture",
      kind: "short",
      format: fixture.format,
    });
    const draft = await workflow.createChannelDraft(
      "Technical scene fixture",
      request(first),
      first.sha256,
    );
    const other = await workflow.createChannelDraft(
      "Psychology scene fixture",
      request(human),
      human.sha256,
    );
    await repositories(pool).assets.create(fixture.audioAsset);
    const ledger = await pool.query(
      "SELECT * FROM framepilot_migrations ORDER BY version",
    );
    const before = await workflow.get(draft.revisionId);
    assert.deepEqual(await migrate(pool), [21, 22, 23, 24, 25, 26, 27, 28, 29]);
    assert.deepEqual(await migrate(pool), []);
    const after = await pool.query(
      "SELECT * FROM framepilot_migrations ORDER BY version",
    );
    assert.deepEqual(after.rows.slice(0, 20), ledger.rows);
    assert.deepEqual(await workflow.get(draft.revisionId), before);
    assert.deepEqual(await workflow.getChannelProfile(draft.revisionId), first);
    const input = {
      ...fixture.input,
      projectId: draft.projectId,
      source: { ...fixture.input.source, revisionId: draft.revisionId },
    };
    const repeated = await Promise.all([
      scenes.freeze(input),
      scenes.freeze(input),
    ]);
    const saved = repeated[0]!;
    assert.deepEqual(saved, repeated[1]);
    assert.equal(saved.sha256, artifactHash(saved.artifact));
    assert.equal(saved.artifact.origin, "qualification-fixture");
    assert.deepEqual(saved.artifact.audioAsset, fixture.audioAsset);
    assert.deepEqual(saved.artifact.source.captions, input.source.captions);
    assert.deepEqual(saved.artifact.director, input.director);
    assert.deepEqual(await scenes.get(input.id, draft.revisionId), saved);
    assert.equal(await scenes.get(input.id, other.revisionId), undefined);
    const latest = await profiles.append(
      {
        ...first.profile,
        revision: 2,
        theme: { ...first.profile.theme, accent: "#ABCDEF" },
      },
      1,
    );
    assert.deepEqual(await scenes.get(input.id, draft.revisionId), saved);
    await assert.rejects(
      scenes.freeze({ ...input, profileSha256: latest.sha256 }),
      /binding required/,
    );
    await assert.rejects(
      scenes.freeze({
        ...input,
        plan: { ...input.plan, title: "Changed title" },
      }),
      /different content/,
    );
    await assert.rejects(
      scenes.freeze({
        ...input,
        source: { ...input.source, audioSha256: "b".repeat(64) },
      }),
      /metadata or format/,
    );
    await assert.rejects(
      scenes.freeze({
        ...input,
        projectId: other.projectId,
        source: { ...input.source, revisionId: other.revisionId },
        reference: request(human).profile,
        profileSha256: human.sha256,
      }),
      /outside the channel roster/,
    );
    const tampered = {
      ...saved.artifact,
      id: "tampered-scene",
      profileSha256: latest.sha256,
    };
    await assert.rejects(
      pool.query(
        `INSERT INTO channel_scene_artifacts
         (id,project_id,revision_id,scene_id,preset_id,version,audio_asset_id,artifact,sha256)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          tampered.id,
          tampered.projectId,
          tampered.source.revisionId,
          tampered.source.sceneId,
          tampered.reference.presetId,
          tampered.reference.presetVersion,
          tampered.source.audioAssetId,
          JSON.stringify(tampered),
          artifactHash(tampered),
        ],
      ),
      { code: "23514" },
    );
    for (const statement of [
      "UPDATE channel_scene_artifacts SET sha256=sha256",
      "DELETE FROM channel_scene_artifacts",
      "TRUNCATE channel_scene_artifacts",
    ])
      await assert.rejects(pool.query(statement), { code: "23514" });
    // The existing asset table is a registration store, not byte evidence.
    // Revalidate all metadata on read, even if a direct SQL writer changes it.
    await pool.query(
      "UPDATE assets SET metadata=jsonb_set(metadata,'{sizeBytes}',to_jsonb(96045)) WHERE id=$1",
      [fixture.audioAsset.id],
    );
    await assert.rejects(
      scenes.get(input.id, draft.revisionId),
      /metadata changed/,
    );
    await pool.query("UPDATE assets SET metadata=$2 WHERE id=$1", [
      fixture.audioAsset.id,
      JSON.stringify(fixture.audioAsset),
    ]);
    const reconnect = createPool(url.toString());
    try {
      assert.deepEqual(
        await new ChannelSceneArtifactRepository(reconnect).get(
          input.id,
          draft.revisionId,
        ),
        saved,
      );
    } finally {
      await reconnect.end();
    }
    await assert.rejects(
      workflow.submit(draft.revisionId, "generate-storyboard"),
      /profile-aware generation workflow/,
    );
    const counts = (
      await pool.query(
        `SELECT (SELECT count(*)::int FROM channel_scene_artifacts) AS artifacts,
        (SELECT count(*)::int FROM jobs) AS jobs,
        (SELECT count(*)::int FROM exports) AS exports`,
      )
    ).rows[0];
    assert.deepEqual(counts, { artifacts: 1, jobs: 0, exports: 0 });
    console.log(
      JSON.stringify({
        status: "verified",
        upgrade: [21, 22, 23, 24, 25, 26, 27, 28, 29],
        previousLedgerPreserved: true,
        previousDraftPreserved: true,
        exactReplay: true,
        historicalProfile: true,
        revisionScope: true,
        conflictRejected: true,
        wrongAudioRejected: true,
        forbiddenAssetsRejected: true,
        directMismatchRejected: true,
        immutableRows: true,
        audioMetadataDriftRejected: true,
        reconnectReadback: true,
        legacyJobRejected: true,
        ...counts,
        origin: "qualification-fixture",
        artifactSha256: saved.sha256,
        realAudioBytesVerified: false,
        actualInference: false,
      }),
    );
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "";
  console.error(
    "Channel scene qualification failed:",
    error instanceof assert.AssertionError
      ? error.message
      : "Database or contract failure. Code: " +
          (/^[A-Z0-9_]{1,20}$/.test(code) ? code : "unknown"),
  );
  process.exitCode = 1;
});
