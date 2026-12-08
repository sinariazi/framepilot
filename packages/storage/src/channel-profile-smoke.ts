import assert from "node:assert/strict";
import { ChannelProfileV1Schema } from "@framepilot/schemas";
import techInput from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };
import humanInput from "../../../examples/channel-the-human-paradox.json" with { type: "json" };
import legacyInput from "../../../examples/brand-preset.json" with { type: "json" };
import {
  BrandPresetConflict,
  BrandPresetRepository,
  ChannelProfileRepository,
  createPool,
  migrate,
} from "./index.ts";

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
    // Require a truly empty application database, never an existing project.
    const tables = await pool.query(
      "SELECT 1 FROM pg_tables WHERE schemaname='public' LIMIT 1",
    );
    assert.equal(tables.rowCount, 0);
    const applied = await migrate(pool);
    assert.deepEqual(
      applied,
      Array.from({ length: 20 }, (_, i) => i + 1),
    );
    assert.deepEqual(await migrate(pool), []);
    const channels = new ChannelProfileRepository(pool);
    const brands = new BrandPresetRepository(pool);
    const tech = ChannelProfileV1Schema.parse(techInput);
    const human = ChannelProfileV1Schema.parse(humanInput);
    const legacy = await brands.create(legacyInput);
    const first = await channels.create(tech);
    const other = await channels.create(human);
    assert.deepEqual(await channels.get(tech.theme.id, 1), first);
    assert.deepEqual(await channels.get(human.theme.id, 1), other);
    const competing = await Promise.allSettled(
      ["#ABCDEF", "#FEDCBA"].map((accent) =>
        channels.append(
          { ...tech, revision: 2, theme: { ...tech.theme, accent } },
          1,
        ),
      ),
    );
    assert.equal(
      competing.filter((item) => item.status === "fulfilled").length,
      1,
    );
    assert.ok(
      competing.find((item) => item.status === "rejected")?.reason instanceof
        BrandPresetConflict,
    );
    const latest = await channels.latest(tech.theme.id);
    assert.equal(latest?.profile.revision, 2);
    assert.notEqual(latest?.sha256, first.sha256);
    assert.deepEqual(await channels.versions(tech.theme.id), [latest, first]);
    assert.deepEqual(await channels.versions(tech.theme.id, 1, 2), [first]);
    const page = await channels.list(1);
    assert.deepEqual(page.profiles, [latest]);
    assert.equal(page.nextCursor, tech.theme.id);
    assert.deepEqual((await channels.list(1, tech.theme.id)).profiles, [other]);
    assert.deepEqual((await brands.list()).presets, [legacy]);
    await assert.rejects(brands.get(tech.theme.id, 1));
    await assert.rejects(channels.get(legacy.preset.theme.id, 1));
    const { channel, ...brand } = tech;
    await assert.rejects(brands.append({ ...brand, revision: 3 }, 2));
    await assert.rejects(
      channels.append({ ...legacy.preset, channel, revision: 2 }, 1),
    );
    const request = {
      profile: { presetId: tech.theme.id, presetVersion: 1 },
      topic: "Networks retry",
      kind: "documentary",
      format: { width: 1920, height: 1080, fps: 30 },
    };
    const prepared = await channels.prepareVideo(request, first.sha256);
    assert.deepEqual(prepared.profileSnapshot, first.profile);
    assert.equal(prepared.brief.targetDurationSec, 900);
    await assert.rejects(channels.prepareVideo(request, latest!.sha256));
    await assert.rejects(
      channels.prepareVideo(
        { ...request, profile: { presetId: human.theme.id, presetVersion: 1 } },
        first.sha256,
      ),
    );
    const reconnect = createPool(url.toString());
    try {
      assert.deepEqual(
        await new ChannelProfileRepository(reconnect).get(tech.theme.id, 1),
        first,
      );
    } finally {
      await reconnect.end();
    }
    await assert.rejects(
      pool.query("UPDATE brand_preset_versions SET preset=preset"),
      { code: "23514" },
    );
    await assert.rejects(pool.query("DELETE FROM brand_preset_versions"), {
      code: "23514",
    });
    const jobs = await pool.query("SELECT 1 FROM jobs LIMIT 1");
    const projects = await pool.query("SELECT 1 FROM projects LIMIT 1");
    assert.equal(jobs.rowCount, 0);
    assert.equal(projects.rowCount, 0);
    console.log(
      JSON.stringify({
        status: "verified",
        migrations: applied,
        repeatMigration: [],
        sharedPresetTable: true,
        concurrentAppend: true,
        exactVersionAndDigest: true,
        historicalReadback: true,
        crossChannelIsolation: true,
        legacyListIsolation: true,
        kindChangeRejected: true,
        immutableRows: true,
        reconnectReadback: true,
        projectsCreated: 0,
        jobsCreated: 0,
      }),
    );
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  // Avoid printing credentials or driver connection strings.
  console.error(
    "Channel profile database verification failed:",
    error instanceof assert.AssertionError
      ? error.message
      : "Database or contract failure.",
  );
  process.exitCode = 1;
});
