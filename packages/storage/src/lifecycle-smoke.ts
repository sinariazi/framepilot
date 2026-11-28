import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  CreativeBriefSchema,
  StoryboardSchema,
  VideoManifestSchema,
} from "@framepilot/schemas";
import {
  createPool,
  testDatabaseUrl,
  migrate,
  repositories,
  ProjectLifecycle,
} from "./index.ts";

async function main() {
  const url = loadRuntimeConfig().databaseUrl;
  if (!url) throw new Error("DATABASE_URL missing.");
  const pool = createPool(testDatabaseUrl(url));
  try {
    const db = await pool.query<{ name: string }>(
      "SELECT current_database() AS name",
    );
    assert.equal(db.rows[0]?.name, "framepilot_test");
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
    const base = VideoManifestSchema.parse(fixture.manifest);
    const board = StoryboardSchema.parse({
      schemaVersion: 1,
      title: base.title,
      format: base.format,
      themeId: base.theme.id,
      scenes: base.scenes.map((entry) => entry.scene),
    });
    const service = new ProjectLifecycle(pool),
      repo = repositories(pool);
    const { project, draft } = await service.createProject(
      "Revision lifecycle",
      brief,
    );
    assert.equal(project.currentDraftRevisionId, draft.revision.id);
    assert.equal(draft.editVersion, 1);
    await assert.rejects(service.approve(project.id, draft.revision.id, 1));
    const results = await Promise.allSettled([
      service.editDraft(project.id, draft.revision.id, 1, brief, board, {
        model: "fixture-model",
        promptVersion: "1.0.0",
      }),
      service.editDraft(project.id, draft.revision.id, 1, brief, board, {
        model: "fixture-model",
        promptVersion: "1.0.0",
      }),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    const reviewed = await service.getRevision(draft.revision.id);
    assert.equal(reviewed.editVersion, 2);
    await assert.rejects(service.approve(project.id, draft.revision.id, 1));
    const approved = await service.approve(project.id, draft.revision.id, 2);
    assert.equal(approved.revision.status, "approved");
    assert.equal(approved.provenance.model, "fixture-model");
    assert.equal(approved.provenance.promptVersion, "1.0.0");
    assert.equal(
      (await repo.projects.get(project.id))?.currentDraftRevisionId,
      undefined,
    );
    const manifest = VideoManifestSchema.parse({
      ...base,
      id: randomUUID(),
      projectId: project.id,
      revisionId: approved.revision.id,
    });
    await assert.rejects(
      repo.jobs.create({
        schemaVersion: 1,
        projectId: project.id,
        revisionId: approved.revision.id,
        kind: "render",
        manifestId: manifest.id,
      }),
      { code: "23514" },
    );
    await assert.rejects(
      service.freeze({ ...manifest, title: "Changed title" }),
    );
    const snapshot = await service.freeze(manifest);
    assert.equal((await service.freeze(manifest)).sha256, snapshot.sha256);
    await assert.rejects(service.freeze({ ...manifest, seed: 43 }));
    const job = await repo.jobs.create({
      schemaVersion: 1,
      projectId: project.id,
      revisionId: approved.revision.id,
      kind: "render",
      manifestId: manifest.id,
    });
    await repo.jobs.updateStatus(job.id, "queued", "running");
    const next = await service.forkDraft(project.id, approved.revision.id);
    assert.equal(next.revision.revisionNumber, 2);
    await assert.rejects(service.forkDraft(project.id, approved.revision.id));
    const newBoard = StoryboardSchema.parse({
      ...board,
      title: "Edited for revision two",
      scenes: board.scenes.map((scene) => ({
        ...scene,
        narration: "New narration for a later render.",
      })),
    });
    await service.editDraft(
      project.id,
      next.revision.id,
      next.editVersion,
      brief,
      newBoard,
    );
    assert.equal(
      (await service.manifestForJob(job.id)).sha256,
      snapshot.sha256,
    );
    assert.deepEqual((await service.manifestForJob(job.id)).manifest, manifest);
    assert.deepEqual(
      (await service.getRevision(approved.revision.id)).revision.storyboard,
      board,
    );
    await assert.rejects(
      service.editDraft(
        project.id,
        approved.revision.id,
        approved.editVersion,
        brief,
        newBoard,
      ),
    );
    await assert.rejects(
      pool.query("UPDATE revisions SET brief=brief WHERE id=$1", [
        approved.revision.id,
      ]),
      { code: "23514" },
    );
    await assert.rejects(
      pool.query("DELETE FROM revisions WHERE id=$1", [approved.revision.id]),
      { code: "23514" },
    );
    await assert.rejects(
      pool.query("UPDATE frozen_manifests SET sha256=sha256 WHERE id=$1", [
        manifest.id,
      ]),
      { code: "23514" },
    );
    await assert.rejects(
      pool.query("DELETE FROM frozen_manifests WHERE id=$1", [manifest.id]),
      { code: "23514" },
    );
    await assert.rejects(
      pool.query(
        "UPDATE jobs SET input=jsonb_set(input,'{manifestId}',to_jsonb($2::text)) WHERE id=$1",
        [job.id, randomUUID()],
      ),
      { code: "23514" },
    );
    await repo.jobs.updateStatus(job.id, "running", "completed");
    await assert.rejects(
      repo.exports.create(job.id, { ...manifest, seed: 43 }),
      { code: "23514" },
    );
    const exported = await repo.exports.create(job.id, manifest);
    await assert.rejects(
      pool.query("UPDATE exports SET manifest=manifest WHERE id=$1", [
        exported.id,
      ]),
      { code: "23514" },
    );
    const edited = await service.getRevision(next.revision.id);
    await service.editDraft(
      project.id,
      next.revision.id,
      edited.editVersion,
      brief,
      { ...newBoard, title: "Another edit after export" },
    );
    assert.equal(
      (await repo.exports.get(exported.id))?.manifestSha256,
      snapshot.sha256,
    );
    assert.deepEqual((await repo.exports.get(exported.id))?.manifest, manifest);
    console.log(
      JSON.stringify(
        {
          status: "verified",
          database: "framepilot_test",
          applied,
          repeatMigration: [],
          projectId: project.id,
          approvedRevisionId: approved.revision.id,
          currentDraftId: next.revision.id,
          manifestId: manifest.id,
          sha256: snapshot.sha256,
          jobId: job.id,
          exportId: exported.id,
          concurrentEdit: true,
          staleApproval: true,
          immutableApproved: true,
          immutableSnapshot: true,
          runningJobIsolation: true,
          historicalExportIsolation: true,
          provenance: true,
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
    "Revision lifecycle verification failed." +
      (/^[A-Z0-9_]{1,20}$/.test(code) ? " Code: " + code : ""),
  );
  process.exitCode = 1;
});
