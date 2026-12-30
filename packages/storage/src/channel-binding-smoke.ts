import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import {
  ChannelProfileV1Schema,
  CreativeBriefSchema,
  StoryboardSchema,
  type JobInput,
} from "@framepilot/schemas";
import techInput from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };
import humanInput from "../../../examples/channel-the-human-paradox.json" with { type: "json" };
import brandInput from "../../../examples/brand-preset.json" with { type: "json" };
import briefInput from "../../../examples/creative-brief.json" with { type: "json" };
import boardInput from "../../../examples/storyboard.json" with { type: "json" };
import {
  artifactHash,
  BrandPresetRepository,
  ChannelProfileRepository,
  WorkflowService,
  createPool,
  migrate,
  repositories,
  transaction,
  type StoredChannelProfile,
} from "./index.ts";
import type { Pool } from "pg";

// Build the prior schema using the unchanged migration bytes and ledger,
// then exercise the actual migration runner against that upgrade.
async function installPriorSchema(pool: Pool) {
  const directory = new URL("../migrations/", import.meta.url);
  const files = (await readdir(directory))
    .filter((name) => /^\d{3}_.*\.sql$/.test(name))
    .sort()
    .filter((name) => Number(name.slice(0, 3)) <= 19);
  assert.deepEqual(
    files.map((name) => Number(name.slice(0, 3))),
    Array.from({ length: 19 }, (_, i) => i + 1),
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

function videoRequest(stored: StoredChannelProfile, topic: string) {
  return {
    profile: {
      presetId: stored.profile.theme.id,
      presetVersion: stored.profile.revision,
    },
    topic,
    kind: "short",
    format: { width: 1080, height: 1920, fps: 30 },
  };
}

async function counts(pool: Pool) {
  const result = await pool.query<{
    projects: number;
    revisions: number;
    runs: number;
    bindings: number;
    jobs: number;
  }>(
    `SELECT (SELECT count(*)::int FROM projects) AS projects,
      (SELECT count(*)::int FROM revisions) AS revisions,
      (SELECT count(*)::int FROM workflow_runs) AS runs,
      (SELECT count(*)::int FROM revision_brand_presets) AS bindings,
      (SELECT count(*)::int FROM jobs) AS jobs`,
  );
  return result.rows[0]!;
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
    const identity = await pool.query<{ name: string; role: string }>(
      "SELECT current_database() AS name,current_user AS role",
    );
    assert.deepEqual(identity.rows, [{ name: role, role }]);
    assert.equal(
      (
        await pool.query(
          "SELECT 1 FROM pg_tables WHERE schemaname='public' LIMIT 1",
        )
      ).rowCount,
      0,
    );
    await installPriorSchema(pool);
    const workflow = new WorkflowService(pool);
    const channels = new ChannelProfileRepository(pool);
    const brands = new BrandPresetRepository(pool);
    const legacy = await brands.create(brandInput);
    const tech = ChannelProfileV1Schema.parse(techInput);
    const human = ChannelProfileV1Schema.parse(humanInput);
    const first = await channels.create(tech);
    const other = await channels.create(human);
    const legacyBrief = CreativeBriefSchema.parse({
      ...briefInput,
      themeId: legacy.preset.theme.id,
    });
    const old = await workflow.create(
      "Historical brand draft",
      legacyBrief,
      legacy.preset.theme,
    );
    const original = await workflow.get(old.revisionId);
    await repositories(pool).revisions.updateDraft(
      {
        ...original.revision,
        storyboard: StoryboardSchema.parse({
          ...boardInput,
          themeId: legacy.preset.theme.id,
        }),
      },
      original.editVersion,
    );
    await pool.query(
      "INSERT INTO revision_brand_presets(revision_id,preset_id,version) VALUES ($1,$2,$3)",
      [old.revisionId, legacy.preset.theme.id, 1],
    );
    const before = await workflow.get(old.revisionId);
    const beforeCounts = await counts(pool);
    const ledger = await pool.query(
      "SELECT * FROM framepilot_migrations ORDER BY version",
    );

    assert.deepEqual(await migrate(pool), [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]);
    assert.deepEqual(await migrate(pool), []);
    const afterLedger = await pool.query(
      "SELECT * FROM framepilot_migrations ORDER BY version",
    );
    assert.deepEqual(afterLedger.rows.slice(0, 19), ledger.rows);
    assert.deepEqual(await counts(pool), beforeCounts);
    assert.deepEqual(await workflow.get(old.revisionId), before);
    assert.deepEqual(await workflow.getBrandPreset(old.revisionId), legacy);
    assert.equal(await workflow.getChannelProfile(old.revisionId), undefined);

    const latest = await channels.append(
      { ...tech, revision: 2, theme: { ...tech.theme, accent: "#ABCDEF" } },
      1,
    );
    const created = [];
    for (const profile of [first, other]) {
      for (let i = 0; i < 3; i++) {
        const request = videoRequest(profile, "Topic " + i);
        const result = await workflow.createChannelDraft(
          "Channel video " + i,
          request,
          profile.sha256,
        );
        assert.deepEqual(result.binding, profile);
        const saved = await workflow.get(result.revisionId);
        assert.equal(saved.revision.brief.topic, request.topic);
        assert.equal(saved.revision.brief.themeId, profile.profile.theme.id);
        assert.equal(saved.revision.brief.tone, profile.profile.channel.tone);
        assert.deepEqual(saved.theme, profile.profile.theme);
        assert.equal(saved.revision.storyboard, undefined);
        assert.deepEqual(
          await workflow.getChannelProfile(result.revisionId),
          profile,
        );
        await assert.rejects(workflow.getBrandPreset(result.revisionId));
        created.push(result);
      }
    }
    const target = created[0]!;
    const updated = await workflow.createChannelDraft(
      "New profile version",
      videoRequest(latest, "New style"),
      latest.sha256,
    );
    assert.deepEqual(updated.binding, latest);
    assert.deepEqual(
      await workflow.getChannelProfile(target.revisionId),
      first,
    );

    const checkpoint = await counts(pool);
    await assert.rejects(
      workflow.createChannelDraft(
        "Wrong digest",
        videoRequest(first, "Topic"),
        latest.sha256,
      ),
      /digest mismatch/,
    );
    await assert.rejects(
      workflow.createChannelDraft(
        "Wrong channel",
        videoRequest(other, "Topic"),
        first.sha256,
      ),
      /digest mismatch/,
    );
    assert.deepEqual(await counts(pool), checkpoint);

    // Force failure at the final binding insertion after the three other
    // writes. The transaction must leave no orphan project, draft or run.
    await pool.query(
      `CREATE FUNCTION fp060_force_binding_failure() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN RAISE EXCEPTION 'Isolated rollback fixture' USING ERRCODE='23514'; END; $$;
       CREATE TRIGGER zz_fp060_force_binding_failure BEFORE INSERT ON revision_brand_presets
       FOR EACH ROW EXECUTE FUNCTION fp060_force_binding_failure();`,
    );
    try {
      await assert.rejects(
        workflow.createChannelDraft(
          "Rollback fixture",
          videoRequest(first, "Topic"),
          first.sha256,
        ),
        { code: "23514" },
      );
      assert.deepEqual(await counts(pool), checkpoint);
    } finally {
      await pool.query(
        "DROP TRIGGER zz_fp060_force_binding_failure ON revision_brand_presets; DROP FUNCTION fp060_force_binding_failure()",
      );
    }

    await assert.rejects(
      workflow.submit(target.revisionId, "generate-storyboard"),
      /profile-aware generation workflow/,
    );
    const state = await workflow.get(target.revisionId);
    const input: JobInput = {
      schemaVersion: 1,
      kind: "generate-storyboard",
      projectId: target.projectId,
      revisionId: target.revisionId,
      brief: state.revision.brief,
    };
    await assert.rejects(repositories(pool).jobs.create(input), {
      code: "23514",
    });
    for (const [statement, values] of [
      [
        "UPDATE revisions SET brief=jsonb_set(brief,'{tone}',to_jsonb('motivational'::text)) WHERE id=$1",
        [target.revisionId],
      ],
      [
        "DELETE FROM revision_brand_presets WHERE revision_id=$1",
        [target.revisionId],
      ],
      [
        "UPDATE projects SET current_draft_revision_id=NULL WHERE id=$1",
        [target.projectId],
      ],
      [
        "UPDATE workflow_runs SET theme=jsonb_set(theme,'{accent}',to_jsonb('#FFFFFF'::text)) WHERE revision_id=$1",
        [target.revisionId],
      ],
    ] as const) {
      await assert.rejects(pool.query(statement, [...values]), {
        code: "23514",
      });
    }
    assert.deepEqual(await counts(pool), checkpoint);
    const { channel, ...techBrand } = tech;
    const mixed = { ...techBrand, revision: 3 };
    await assert.rejects(
      pool.query(
        "INSERT INTO brand_preset_versions(preset_id,version,preset,sha256) VALUES ($1,$2,$3,$4)",
        [tech.theme.id, 3, JSON.stringify(mixed), artifactHash(mixed)],
      ),
      { code: "23514" },
    );
    const mixedLegacy = { ...legacy.preset, revision: 2, channel };
    await assert.rejects(
      pool.query(
        "INSERT INTO brand_preset_versions(preset_id,version,preset,sha256) VALUES ($1,$2,$3,$4)",
        [
          legacy.preset.theme.id,
          2,
          JSON.stringify(mixedLegacy),
          artifactHash(mixedLegacy),
        ],
      ),
      { code: "23514" },
    );

    // A normal legacy job must still be accepted, without a Worker running.
    const plain = await workflow.create(
      "Ordinary draft",
      legacyBrief,
      legacy.preset.theme,
    );
    await workflow.submit(plain.revisionId, "generate-storyboard");
    const plainState = await workflow.get(plain.revisionId);
    assert.equal(plainState.generation?.status, "queued");
    // A channel binding cannot be attached to a draft with an existing job.
    const unbound = await workflow.create(
      "Unbound matching draft",
      state.revision.brief,
      first.profile.theme,
    );
    await repositories(pool).jobs.create(
      {
        ...input,
        projectId: unbound.projectId,
        revisionId: unbound.revisionId,
      },
      randomUUID(),
    );
    await assert.rejects(
      pool.query(
        "INSERT INTO revision_brand_presets(revision_id,preset_id,version) VALUES ($1,$2,$3)",
        [unbound.revisionId, tech.theme.id, 1],
      ),
      { code: "23514" },
    );
    const reconnect = createPool(url.toString());
    try {
      const reopened = new WorkflowService(reconnect);
      assert.deepEqual(
        await reopened.getChannelProfile(target.revisionId),
        first,
      );
      assert.deepEqual(
        await reopened.getChannelProfile(updated.revisionId),
        latest,
      );
      assert.deepEqual(
        await reopened.getChannelProfile(created[3]!.revisionId),
        other,
      );
    } finally {
      await reconnect.end();
    }
    assert.equal(
      (
        await pool.query(
          "SELECT 1 FROM jobs WHERE revision_id IN (SELECT revision_id FROM revision_brand_presets b JOIN brand_preset_versions p ON p.preset_id=b.preset_id AND p.version=b.version WHERE p.preset ? 'channel')",
        )
      ).rowCount,
      0,
    );
    console.log(
      JSON.stringify({
        status: "verified",
        upgrade: [20, 21, 22, 23, 24, 25, 26, 27, 28, 29],
        previousMigrationLedgerPreserved: true,
        legacyBindingPreserved: true,
        repeatMigration: [],
        channelDrafts: 7,
        channelJobs: 0,
        exactVersionAndDigest: true,
        crossChannelIsolation: true,
        rollbackAfterBindingFailure: true,
        lockedDraftAndBinding: true,
        legacyJobRejected: true,
        existingJobBindingRejected: true,
        directKindChangeRejected: true,
        ordinaryLegacyJobAccepted: true,
        reconnectReadback: true,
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
    "Channel binding qualification failed:",
    error instanceof assert.AssertionError
      ? error.message
      : "Database or contract failure. Code: " +
          (/^[A-Z0-9_]{1,20}$/.test(code) ? code : "unknown"),
  );
  process.exitCode = 1;
});
