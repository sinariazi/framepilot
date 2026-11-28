import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  CreativeBriefSchema,
  StoryboardSchema,
  VideoManifestSchema,
  type ProjectRevision,
} from "@framepilot/schemas";
import {
  createPool,
  testDatabaseUrl,
  transaction,
  migrate,
  repositories,
  manifestHash,
} from "./index.ts";

async function main() {
  const [command, idArg, ...extra] = process.argv.slice(2);
  if (
    !["migrate", "verify", "check"].includes(command ?? "") ||
    extra.length ||
    (command === "check" ? !idArg : !!idArg)
  )
    throw new Error("Usage: db:migrate | db:verify | db:check <project-id>");
  const url = loadRuntimeConfig().databaseUrl;
  if (!url) throw new Error("DATABASE_URL missing.");
  const pool = createPool(command === "migrate" ? url : testDatabaseUrl(url));
  try {
    if (command === "migrate") {
      console.log(
        JSON.stringify({ applied: await migrate(pool), status: "migrated" }),
      );
      return;
    }
    const database = await pool.query<{ name: string }>(
      "SELECT current_database() AS name",
    );
    assert.equal(database.rows[0]?.name, "framepilot_test");
    const repo = repositories(pool);
    if (command === "check") {
      const saved = await repo.projects.get(idArg!);
      assert.equal(saved?.title, "Persistence verified");
      const row = await pool.query<{ id: string }>(
        "SELECT id FROM revisions WHERE project_id=$1",
        [idArg],
      );
      assert.equal(row.rowCount, 1);
      const revisionId = row.rows[0]!.id;
      assert.ok(
        ["draft", "approved"].includes(
          (await repo.revisions.get(revisionId))?.status ?? "",
        ),
      );
      const job = await pool.query<{ id: string }>(
        "SELECT id FROM jobs WHERE project_id=$1 AND status='completed'",
        [idArg],
      );
      const exports = await pool.query<{ id: string }>(
        "SELECT id FROM exports WHERE project_id=$1",
        [idArg],
      );
      assert.equal(job.rowCount, 1);
      assert.equal(exports.rowCount, 1);
      assert.equal((await repo.jobs.get(job.rows[0]!.id))?.status, "completed");
      assert.equal(
        (await repo.exports.get(exports.rows[0]!.id))?.manifest.revisionId,
        revisionId,
      );
      console.log(
        JSON.stringify({ status: "persisted", projectId: idArg, revisionId }),
      );
      return;
    }
    const applied = await migrate(pool);
    assert.deepEqual(await migrate(pool), []);
    const root = findWorkspaceRoot();
    const brief = CreativeBriefSchema.parse(
      JSON.parse(
        await readFile(resolve(root, "examples/creative-brief.json"), "utf8"),
      ),
    );
    const fixture = JSON.parse(
      await readFile(
        resolve(root, "examples/video-fixture-props.json"),
        "utf8",
      ),
    ) as { manifest: unknown };
    const id = randomUUID(),
      rev = randomUUID(),
      assetId = randomUUID(),
      jobId = randomUUID(),
      exportId = randomUUID();
    const initial: ProjectRevision = {
      schemaVersion: 1,
      id: rev,
      projectId: id,
      revisionNumber: 1,
      status: "draft",
      brief,
      createdAt: new Date().toISOString(),
    };
    await transaction(pool, async (client) => {
      const r = repositories(client);
      assert.equal((await r.projects.create("Persistence smoke", id)).id, id);
      assert.equal((await r.revisions.create(initial)).id, rev);
      assert.equal(
        (
          await r.revisions.updateDraft(
            {
              ...initial,
              brief: { ...brief, topic: "Updated topic" },
            },
            1,
          )
        ).brief.topic,
        "Updated topic",
      );
      await r.assets.create({
        schemaVersion: 1,
        id: assetId,
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: 1000,
        sizeBytes: 48044,
        sha256: "a".repeat(64),
        createdAt: new Date().toISOString(),
        provenance: { source: "generated" },
      });
      const manifest = VideoManifestSchema.parse({
        ...VideoManifestSchema.parse(fixture.manifest),
        id: randomUUID(),
        projectId: id,
        revisionId: rev,
      });
      const storyboard = StoryboardSchema.parse({
        schemaVersion: 1,
        title: manifest.title,
        format: manifest.format,
        themeId: manifest.theme.id,
        scenes: manifest.scenes.map((entry) => entry.scene),
      });
      await r.revisions.updateDraft(
        { ...initial, brief: { ...brief, topic: "Updated topic" }, storyboard },
        2,
      );
      await client.query(
        "UPDATE revisions SET status='approved',approved_at=now() WHERE id=$1",
        [rev],
      );
      await client.query(
        "INSERT INTO frozen_manifests(id,project_id,revision_id,manifest,sha256) VALUES ($1,$2,$3,$4,$5)",
        [
          manifest.id,
          id,
          rev,
          JSON.stringify(manifest),
          manifestHash(manifest),
        ],
      );
      await r.jobs.create(
        {
          schemaVersion: 1,
          kind: "render",
          projectId: id,
          revisionId: rev,
          manifestId: manifest.id,
        },
        jobId,
      );
      await r.jobs.updateStatus(jobId, "queued", "running");
      await r.jobs.updateStatus(jobId, "running", "completed");
      await r.exports.create(jobId, manifest, exportId);
      await r.projects.updateTitle(id, "Persistence verified");
    });
    assert.equal((await repo.projects.get(id))?.title, "Persistence verified");
    assert.equal((await repo.revisions.get(rev))?.brief.topic, "Updated topic");
    assert.equal((await repo.assets.get(assetId))?.sha256, "a".repeat(64));
    assert.equal((await repo.jobs.get(jobId))?.status, "completed");
    assert.equal((await repo.exports.get(exportId))?.manifest.projectId, id);
    const rolledBack = randomUUID();
    await assert.rejects(
      transaction(pool, async (client) => {
        const r = repositories(client);
        await r.projects.create("Must roll back", rolledBack);
        await r.revisions.create({
          ...initial,
          id: randomUUID(),
          projectId: randomUUID(),
        });
      }),
      { code: "23503" },
    );
    assert.equal(await repo.projects.get(rolledBack), undefined);
    await assert.rejects(
      repo.jobs.create({
        schemaVersion: 1,
        kind: "prepare-media",
        projectId: randomUUID(),
        revisionId: rev,
      }),
      { code: "23503" },
    );
    await assert.rejects(
      repo.revisions.create({ ...initial, id: randomUUID() }),
      { code: "23505" },
    );
    await assert.rejects(repo.jobs.updateStatus(jobId, "queued", "running"));
    console.log(
      JSON.stringify(
        {
          status: "verified",
          database: "framepilot_test",
          applied,
          repeatMigration: [],
          projectId: id,
          revisionId: rev,
          assetId,
          jobId,
          exportId,
          rollback: true,
          foreignKey: true,
          uniqueRevision: true,
          statusConflict: true,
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
    "Database operation failed. Check local database configuration, migrations and assertions." +
      (/^[A-Z0-9_]{1,20}$/.test(code) ? " Code: " + code : ""),
  );
  process.exitCode = 1;
});
