import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  createPool,
  migrate,
  ChannelProfileRepository,
  WorkflowService,
} from "./index.ts";
import { StoredChannelProfileSchema, IdSchema } from "@framepilot/schemas";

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
    const mode = process.argv[2];
    if (mode === "init") {
      assert.equal(
        (
          await pool.query(
            "SELECT 1 FROM pg_tables WHERE schemaname='public' LIMIT 1",
          )
        ).rowCount,
        0,
      );
      assert.deepEqual(
        await migrate(pool),
        Array.from({ length: 20 }, (_, i) => i + 1),
      );
      assert.deepEqual(await migrate(pool), []);
      console.log("Isolated browser database migrated (1–20).");
      return;
    }
    const counts = (
      await pool.query(
        `SELECT (SELECT count(*)::int FROM projects) AS projects,
      (SELECT count(*)::int FROM revisions) AS revisions,
      (SELECT count(*)::int FROM workflow_runs) AS runs,
      (SELECT count(*)::int FROM revision_brand_presets) AS bindings,
      (SELECT count(*)::int FROM brand_preset_versions) AS versions,
      (SELECT count(*)::int FROM jobs) AS jobs`,
      )
    ).rows[0];
    if (mode === "empty") {
      assert.deepEqual(counts, {
        projects: 0,
        revisions: 0,
        runs: 0,
        bindings: 0,
        versions: 0,
        jobs: 0,
      });
      console.log("Disabled browser run: no stored records or jobs.");
      return;
    }
    assert.equal(mode, "verify");
    const path = process.argv[3];
    assert.ok(path);
    const report = JSON.parse(await readFile(path, "utf8"));
    assert.equal(report.mode, "enabled");
    assert.deepEqual(counts, {
      projects: 2,
      revisions: 2,
      runs: 2,
      bindings: 2,
      versions: 3,
      jobs: 0,
    });
    const channels = new ChannelProfileRepository(pool);
    const workflow = new WorkflowService(pool);
    assert.equal(report.profiles.length, 3);
    for (const raw of report.profiles as unknown[]) {
      const expected = StoredChannelProfileSchema.parse(raw);
      assert.deepEqual(
        await channels.get(
          expected.profile.theme.id,
          expected.profile.revision,
        ),
        expected,
      );
    }
    assert.equal(report.drafts.length, 2);
    for (const raw of report.drafts) {
      const revisionId = IdSchema.parse(raw.revisionId);
      const projectId = IdSchema.parse(raw.projectId);
      const stored = await workflow.getChannelProfile(revisionId);
      assert.ok(stored);
      assert.equal(stored.sha256, raw.sha256);
      assert.equal(stored.profile.theme.id, raw.presetId);
      assert.equal(stored.profile.revision, raw.version);
      const state = await workflow.get(revisionId);
      assert.equal(state.projectId, projectId);
      assert.equal(state.revision.brief.targetDurationSec, raw.seconds);
      assert.deepEqual(state.theme, stored.profile.theme);
      assert.equal(state.revision.storyboard, undefined);
    }
    console.log(
      JSON.stringify({ status: "verified", actualDatabase: true, ...counts }),
    );
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    "Isolated browser database qualification failed:",
    error instanceof assert.AssertionError
      ? error.message
      : "Database or contract failure.",
  );
  process.exitCode = 1;
});
