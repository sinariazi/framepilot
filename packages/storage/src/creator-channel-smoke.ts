import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import {
  ChannelProfileV1Schema,
  CreativeBriefSchema,
  type CreatorThemeReferenceV1,
} from "@framepilot/schemas";
import techInput from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };
import humanInput from "../../../examples/channel-the-human-paradox.json" with { type: "json" };
import legacyInput from "../../../examples/brand-preset.json" with { type: "json" };
import briefInput from "../../../examples/creative-brief.json" with { type: "json" };
import {
  BrandPresetRepository,
  ChannelProfileRepository,
  CreatorChannelRepository,
  CreatorChannelConflict,
  WorkflowService,
  createPool,
  migrate,
  repositories,
  transaction,
  type StoredChannelProfile,
} from "./index.ts";

const ref = (stored: StoredChannelProfile): CreatorThemeReferenceV1 => ({
  presetId: stored.profile.theme.id,
  presetVersion: stored.profile.revision,
  sha256: stored.sha256,
});
const request = (stored: StoredChannelProfile) => ({
  profile: {
    presetId: stored.profile.theme.id,
    presetVersion: stored.profile.revision,
  },
  topic: "Why procrastination increases anxiety",
  kind: "short",
  format: { width: 1920, height: 1080, fps: 30 },
});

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
    // Rehearse the upgrade from the exact previous ledger with an existing
    // ungrouped project and saved presets. Never connect to live data.
    const directory = new URL("../migrations/", import.meta.url);
    const files = (await readdir(directory))
      .filter(
        (name) =>
          /^\d{3}_.*\.sql$/.test(name) && Number(name.slice(0, 3)) <= 23,
      )
      .sort();
    assert.deepEqual(
      files.map((name) => Number(name.slice(0, 3))),
      Array.from({ length: 23 }, (_, i) => i + 1),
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
    const profiles = new ChannelProfileRepository(pool);
    const legacy = await new BrandPresetRepository(pool).create(legacyInput);
    const tech = await profiles.create(ChannelProfileV1Schema.parse(techInput));
    const human = await profiles.create(
      ChannelProfileV1Schema.parse(humanInput),
    );
    const workflow = new WorkflowService(pool);
    const legacyDraft = await workflow.create(
      "Existing standalone",
      CreativeBriefSchema.parse({
        ...briefInput,
        themeId: legacy.preset.theme.id,
      }),
      legacy.preset.theme,
    );
    const original = await workflow.get(legacyDraft.revisionId);
    const ledger = (
      await pool.query("SELECT * FROM framepilot_migrations ORDER BY version")
    ).rows;
    try {
      assert.deepEqual(await migrate(pool), [24, 25, 26, 27, 28, 29]);
    } catch (error) {
      // Preserve the transaction rollback check and report only safe SQL
      // diagnostics, never the connection URL or row payload.
      assert.deepEqual(
        (
          await pool.query(
            "SELECT * FROM framepilot_migrations ORDER BY version",
          )
        ).rows,
        ledger,
      );
      if (
        typeof error === "object" &&
        error !== null &&
        "position" in error &&
        typeof error.position === "string" &&
        /^\d+$/.test(error.position)
      )
        console.error("Migration SQL error position:", error.position);
      console.error("Failed upgrade ledger preserved.");
      throw error;
    }
    assert.deepEqual(await migrate(pool), []);
    assert.deepEqual(
      (
        await pool.query("SELECT * FROM framepilot_migrations ORDER BY version")
      ).rows.slice(0, 23),
      ledger,
    );
    assert.deepEqual(await workflow.get(legacyDraft.revisionId), original);
    const channels = new CreatorChannelRepository(pool);
    const techRef = ref(tech),
      humanRef = ref(human);
    const first = await channels.create({
      schemaVersion: 1,
      id: "systems",
      name: "Systems",
      themes: [techRef],
      defaultPresetId: techRef.presetId,
    });
    const other = await channels.create({
      schemaVersion: 1,
      id: "human",
      name: "Human",
      themes: [humanRef],
      defaultPresetId: humanRef.presetId,
    });
    assert.equal(first.editVersion, 1);
    assert.deepEqual(await channels.get("systems"), first);
    assert.equal((await channels.list(1)).nextCursor, "human");
    assert.deepEqual((await channels.list(1, "human")).channels, [first]);
    await assert.rejects(
      channels.create(first.channel),
      CreatorChannelConflict,
    );
    const legacyRef = {
      presetId: legacy.preset.theme.id,
      presetVersion: legacy.preset.revision,
      sha256: legacy.sha256,
    };
    const second = await channels.replace(
      {
        ...first.channel,
        themes: [techRef, humanRef, legacyRef],
        defaultPresetId: humanRef.presetId,
      },
      1,
    );
    assert.equal(second.editVersion, 2);
    assert.deepEqual(second.channel.themes, [techRef, humanRef, legacyRef]);
    await assert.rejects(
      channels.replace(first.channel, 1),
      CreatorChannelConflict,
    );
    await assert.rejects(
      channels.replace(
        {
          ...second.channel,
          themes: [techRef, { ...humanRef, sha256: "0".repeat(64) }],
        },
        2,
      ),
    );
    assert.deepEqual(await channels.get("systems"), second);
    await assert.rejects(
      pool.query(
        "UPDATE creator_channel_themes SET sha256=$1 WHERE channel_id='systems'",
        ["0".repeat(64)],
      ),
      { code: "23514" },
    );
    await assert.rejects(
      pool.query(
        "UPDATE creator_channels SET default_preset_id='missing' WHERE id='systems'",
      ),
      { code: "23503" },
    );
    const grouped = await workflow.createChannelDraft(
      "Grouped",
      request(human),
      human.sha256,
      "systems",
    );
    const standalone = await workflow.createChannelDraft(
      "Standalone reused theme",
      request(human),
      human.sha256,
    );
    await assert.rejects(
      workflow.createChannelDraft(
        "Wrong channel",
        request(tech),
        tech.sha256,
        "human",
      ),
    );
    const projects = repositories(pool).projects;
    assert.deepEqual(
      (await projects.listByCreatorChannel("systems")).projects.map(
        (p) => p.id,
      ),
      [grouped.projectId],
    );
    assert.deepEqual(
      (await projects.listByCreatorChannel("human")).projects,
      [],
    );
    assert.deepEqual(
      new Set(
        (await projects.listByCreatorChannel(null)).projects.map((p) => p.id),
      ),
      new Set([legacyDraft.projectId, standalone.projectId]),
    );
    assert.equal((await projects.list()).projects.length, 3);
    const nextHuman = await profiles.append(
      {
        ...human.profile,
        revision: 2,
        theme: { ...human.profile.theme, accent: "#123456" },
      },
      1,
    );
    assert.deepEqual(await channels.get("systems"), second);
    const latestRef = ref(nextHuman);
    await channels.replace(
      {
        ...second.channel,
        themes: [techRef, latestRef],
        defaultPresetId: latestRef.presetId,
      },
      2,
    );
    assert.deepEqual(
      await workflow.getChannelProfile(grouped.revisionId),
      human,
    );
    assert.deepEqual(
      await workflow.getChannelProfile(standalone.revisionId),
      human,
    );
    await assert.rejects(
      workflow.createChannelDraft(
        "Stale selection",
        request(human),
        human.sha256,
        "systems",
      ),
    );
    assert.deepEqual(await channels.get("human"), other);
    const race = await Promise.allSettled(
      ["Name A", "Name B"].map((name) =>
        channels.replace({ ...other.channel, name }, 1),
      ),
    );
    assert.equal(race.filter((item) => item.status === "fulfilled").length, 1);
    assert.ok(
      race.some(
        (item) =>
          item.status === "rejected" &&
          item.reason instanceof CreatorChannelConflict,
      ),
    );
    const reconnect = createPool(url.toString());
    try {
      assert.deepEqual(
        await new CreatorChannelRepository(reconnect).get("systems"),
        await channels.get("systems"),
      );
      assert.deepEqual(
        await new WorkflowService(reconnect).getChannelProfile(
          grouped.revisionId,
        ),
        human,
      );
    } finally {
      await reconnect.end();
    }
    assert.deepEqual(await workflow.get(legacyDraft.revisionId), original);
    assert.equal((await pool.query("SELECT 1 FROM jobs LIMIT 1")).rowCount, 0);
    assert.equal((await projects.list()).projects.length, 3);
    console.log(
      JSON.stringify(
        {
          passed: true,
          migration: 24,
          migrationsApplied: [24, 25, 26, 27, 28, 29],
          priorLedgerPreserved: true,
          legacyProjectUnchanged: true,
          channelDefaults: true,
          exactVersionsAndDigests: true,
          transactionalConflictAndRollback: true,
          standaloneReuse: true,
          membershipIsolation: true,
          priorBindingsUnchanged: true,
          reconnect: true,
          jobsCreated: 0,
          productionMutation: false,
        },
        null,
        2,
      ),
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
    "Creator channel database verification failed:",
    error instanceof assert.AssertionError
      ? error.message
      : "Database or contract failure.",
    /^[A-Z0-9_]{1,20}$/.test(code) ? code : "",
  );
  process.exitCode = 1;
});
