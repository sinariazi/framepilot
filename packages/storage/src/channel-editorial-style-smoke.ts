import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import {
  CreativeBriefSchema,
  editorialStyleMatchesChannel,
} from "@framepilot/schemas";
import theme from "../../../examples/theme.json" with { type: "json" };
import brief from "../../../examples/creative-brief.json" with { type: "json" };
import {
  createPool, transaction, migrate, NativeThemeRepository, CreatorChannelRepository,
  ChannelEditorialStyleRepository, WorkflowService, repositories,
} from "./index.ts";
import { verifyProjectPurge } from "./project-purge-smoke.ts";
import { editorialStyleFixture } from "./channel-editorial-style.fixture.ts";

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
    assert.deepEqual((await pool.query("SELECT current_database() AS name,current_user AS role")).rows,
      [{ name: role, role }]);
    assert.equal((await pool.query("SELECT 1 FROM pg_tables WHERE schemaname='public' LIMIT 1")).rowCount, 0);
    const dir = new URL("../migrations/", import.meta.url);
    const files = (await readdir(dir)).filter((name) =>
      /^\d{3}_.*\.sql$/.test(name) && Number(name.slice(0, 3)) <= 25).sort();
    assert.deepEqual(files.map((name) => Number(name.slice(0, 3))), Array.from({ length: 25 }, (_, i) => i + 1));
    await transaction(pool, async (db) => {
      await db.query("CREATE TABLE framepilot_migrations (version integer PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
      for (const file of files) {
        const sql = await readFile(new URL(file, dir), "utf8");
        await db.query(sql);
        await db.query("INSERT INTO framepilot_migrations(version,sha256) VALUES ($1,$2)",
          [Number(file.slice(0, 3)), createHash("sha256").update(sql).digest("hex")]);
      }
    });
    const native = new NativeThemeRepository(pool);
    const savedTheme = await native.create({ schemaVersion: 1, nativeWorkflow: 1, revision: 1, theme });
    const ref = { presetId: savedTheme.preset.theme.id, presetVersion: 1, sha256: savedTheme.sha256 };
    const channels = new CreatorChannelRepository(pool);
    const channel = await channels.create({ schemaVersion: 1, id: "style-fixture", name: "Style fixture",
      themes: [ref], defaultPresetId: ref.presetId });
    const workflow = new WorkflowService(pool);
    const request = { title: "Existing native project", channelId: channel.channel.id,
      brief: CreativeBriefSchema.parse({ ...brief, themeId: ref.presetId, targetDurationSec: 60 }),
      reference: ref };
    const existing = await workflow.createNativeVideo(request);
    const before = await workflow.get(existing.revisionId);
    const oldLedger = (await pool.query("SELECT * FROM framepilot_migrations ORDER BY version")).rows;
    assert.deepEqual(await migrate(pool), [26, 27, 28, 29]);
    assert.deepEqual(await migrate(pool), []);
    assert.deepEqual((await pool.query("SELECT * FROM framepilot_migrations ORDER BY version")).rows.slice(0,25), oldLedger);
    assert.deepEqual(await channels.get(channel.channel.id), channel);
    assert.deepEqual(await native.get(ref.presetId, 1), savedTheme);
    assert.deepEqual(await workflow.get(existing.revisionId), before);
    const styles = new ChannelEditorialStyleRepository(pool);
    assert.equal(await styles.get(channel.channel.id), undefined);
    const first = editorialStyleFixture(channel);
    const stored = await styles.append(first, 0);
    assert.deepEqual(await styles.get(channel.channel.id, 1), stored);
    const next = editorialStyleFixture(channel, 2);
    const races = await Promise.allSettled([styles.append(next, 1), styles.append(next, 1)]);
    assert.equal(races.filter((result) => result.status === "fulfilled").length, 1);
    assert.deepEqual(await styles.get(channel.channel.id, 1), stored);
    const head = await styles.get(channel.channel.id);
    assert.equal(head?.style.version, 2);
    await assert.rejects(pool.query("UPDATE creator_channel_editorial_styles SET style=style"));
    await assert.rejects(pool.query("DELETE FROM creator_channel_editorial_styles"));
    await assert.rejects(pool.query("TRUNCATE creator_channel_editorial_styles"));
    const updated = await channels.replace({ ...channel.channel, name: "Revised channel" }, 1);
    assert.equal(editorialStyleMatchesChannel(head!.style, updated), false);
    await assert.rejects(styles.append(editorialStyleFixture(channel, 3), 2));
    await assert.rejects(pool.query(
      "INSERT INTO creator_channel_editorial_styles(channel_id,version,style,sha256) VALUES ($1,3,$2,$3)",
      [channel.channel.id, JSON.stringify(editorialStyleFixture(channel, 3)), "0".repeat(64)]));
    await styles.append(editorialStyleFixture(updated, 3), 2);
    assert.deepEqual(await workflow.get(existing.revisionId), before);
    assert.deepEqual(await native.get(ref.presetId, 1), savedTheme);
    const ordinary = await workflow.createNativeVideo({ ...request, title: "New ordinary project" });
    assert.equal((await workflow.get(ordinary.revisionId)).revision.status, "draft");
    assert.equal((await pool.query("SELECT 1 FROM jobs LIMIT 1")).rowCount, 0);
    const projects = repositories(pool).projects;
    const originalProject = (await projects.get(existing.projectId))!;
    const renamed = await projects.renameVideo(existing.projectId, {title:"Renamed video",expectedTitle:originalProject.title});
    assert.equal(renamed.title,"Renamed video");
    await assert.rejects(projects.renameVideo(existing.projectId,{title:"Stale edit",expectedTitle:originalProject.title}));
    await assert.rejects(projects.trashVideo(existing.projectId,{expectedTitle:originalProject.title}));
    assert.deepEqual(await projects.trashVideo(existing.projectId,{expectedTitle:renamed.title}),{projectId:existing.projectId,trashed:true});
    assert.equal(await projects.get(existing.projectId),undefined);
    assert.ok(!(await projects.list()).projects.some(p=>p.id===existing.projectId));
    assert.ok(!(await projects.listByCreatorChannel(channel.channel.id)).projects.some(p=>p.id===existing.projectId));
    assert.ok((await projects.listTrash()).projects.some(p=>p.id===existing.projectId));
    await assert.rejects(pool.query("UPDATE revisions SET updated_at=now() WHERE id=$1",[existing.revisionId]), /Restore deleted video/);
    await assert.rejects(pool.query("INSERT INTO jobs(id,project_id,revision_id,kind,input) VALUES ('trash-fixture-job',$1,$2,'generate-storyboard',jsonb_build_object('projectId',$1::text,'revisionId',$2::text,'kind','generate-storyboard'))",[existing.projectId,existing.revisionId]), /Restore deleted video/);
    await projects.restoreVideo(existing.projectId);
    assert.equal((await projects.get(existing.projectId))?.title,renamed.title);
    assert.deepEqual(await workflow.get(existing.revisionId),before);
    assert.ok((await projects.listByCreatorChannel(channel.channel.id)).projects.some(p=>p.id===existing.projectId));
    assert.equal((await projects.listTrash()).projects.length,0);
    await verifyProjectPurge(pool, { projectId: ordinary.projectId, title: "New ordinary project" });
    assert.deepEqual(await native.get(ref.presetId, 1), savedTheme);
    assert.deepEqual(await channels.get(channel.channel.id), updated);
    assert.deepEqual(await workflow.get(existing.revisionId), before);
    console.log(JSON.stringify({ passed: true, migrated: [26,27,28,29], videoTrash: true, projectPurge: true, priorLedgerPreserved: true,
      legacyNativeProjectPreserved: true, oldPresetPreserved: true, exactStyleVersioning: true,
      immutability: true, concurrentAppend: true, staleRosterRejected: true,
      ordinaryCreationUnchanged: true, jobsCreated: 0, productionMutation: false }));
  } finally { await pool.end(); }
}
main().catch((error: unknown) => {
  console.error(error instanceof assert.AssertionError ? error.message : "Isolated editorial style qualification failed.");
  process.exitCode = 1;
});
