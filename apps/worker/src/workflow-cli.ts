import { readFile, lstat } from "node:fs/promises";
import {
  attemptPaths,
  cleanAttempt,
  fingerprintExport,
} from "./export-artifacts.ts";
import { resolve } from "node:path";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  createPool,
  testDatabaseUrl,
  WorkflowService,
  WorkflowError,
  JOB_KINDS,
  type JobKind,
} from "@framepilot/storage";
import {
  CreativeBriefSchema,
  ThemeSchema,
  StoryboardSchema,
  IdSchema,
} from "@framepilot/schemas";

async function json(path: string) {
  const file = resolve(findWorkspaceRoot(), path),
    info = await lstat(file);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 2 * 1024 * 1024)
    throw new WorkflowError("Invalid local JSON file.");
  return JSON.parse(await readFile(file, "utf8")) as unknown;
}
async function main() {
  const args = process.argv.slice(2),
    test = args[0] === "--test";
  if (test) args.shift();
  const [command, ...values] = args;
  const url = loadRuntimeConfig().databaseUrl;
  if (!url) throw new Error("DATABASE_URL missing.");
  const pool = createPool(
    test
      ? testDatabaseUrl(url, {
          allowCompose: process.env.FRAMEPILOT_ALLOW_COMPOSE_TEST_DB === "1",
        })
      : url,
  );
  try {
    if (test) {
      const db = await pool.query<{ name: string }>(
        "SELECT current_database() AS name",
      );
      if (db.rows[0]?.name !== "framepilot_test")
        throw new Error("Wrong test database.");
    }
    const service = new WorkflowService(pool);
    let result: unknown;
    if (command === "create" && values.length === 3) {
      result = await service.create(
        values[0]!,
        CreativeBriefSchema.parse(await json(values[1]!)),
        ThemeSchema.parse(await json(values[2]!)),
      );
    } else if (
      command === "fork" &&
      (values.length === 1 || values.length === 2)
    ) {
      result = await service.fork(
        IdSchema.parse(values[0]),
        values[1] ? ThemeSchema.parse(await json(values[1])) : undefined,
      );
    } else if (command === "cancel" && values.length === 1) {
      const job = await service.queue.requestCancel(IdSchema.parse(values[0]));
      result = {
        jobId: job.id,
        status: job.status,
        cancelRequestedAt: job.cancelRequestedAt,
      };
    } else if (command === "attempts" && values.length === 1) {
      result = await service.renderAttempts.list(IdSchema.parse(values[0]));
    } else if (command === "reconcile" && values.length === 0) {
      result = await service.renderAttempts.reconcile((id, published) =>
        cleanAttempt(
          attemptPaths(findWorkspaceRoot(), loadRuntimeConfig().dataDir, id),
          published,
        ),
      );
    } else if (command === "export-info" && values.length === 1) {
      const id = IdSchema.parse(values[0]);
      const metadata = await service.renderAttempts.metadata(id);
      if (!metadata)
        throw new WorkflowError("Verified artifact metadata unavailable.");
      const files = await fingerprintExport(
        attemptPaths(findWorkspaceRoot(), loadRuntimeConfig().dataDir, id)
          .target,
      );
      if (
        Object.keys(metadata.files).length !== Object.keys(files).length ||
        Object.entries(files).some(
          ([name, value]) =>
            value.sha256 !== metadata.files[name]?.sha256 ||
            value.sizeBytes !== metadata.files[name]?.sizeBytes,
        )
      )
        throw new WorkflowError("Published export checksum mismatch.");
      result = { status: "verified", exportId: id, ...metadata };
    } else if (command === "events" && values.length === 1) {
      result = await service.queue.events(IdSchema.parse(values[0]));
    } else if (command === "status" && values.length === 1) {
      result = await service.get(IdSchema.parse(values[0]));
    } else if (command === "summary" && values.length === 1) {
      const state = await service.get(IdSchema.parse(values[0]));
      result = {
        projectId: state.projectId,
        revisionId: state.revisionId,
        editVersion: state.editVersion,
        revisionStatus: state.revision.status,
        sourceRevisionId: state.sourceRevisionId,
        generation: state.generation,
        media: state.media,
        render: state.render,
        manifestId: state.manifestId,
        exportId: state.exportId,
        preparedScenes: state.preparedScenes,
      };
    } else if (command === "storyboard" && values.length === 1) {
      const state = await service.get(IdSchema.parse(values[0]));
      if (!state.revision.storyboard)
        throw new WorkflowError("Storyboard not available.");
      result = state.revision.storyboard;
    } else if (command === "manifest" && values.length === 1) {
      const state = await service.get(IdSchema.parse(values[0]));
      if (!state.manifestId) throw new WorkflowError("Manifest not available.");
      result = await service.lifecycle.getFrozen(state.manifestId);
    } else if (
      command === "submit" &&
      values.length === 2 &&
      JOB_KINDS.includes(values[1] as JobKind)
    ) {
      result = await service.submit(
        IdSchema.parse(values[0]),
        values[1] as JobKind,
      );
    } else if (command === "edit" && values.length === 3) {
      const state = await service.get(IdSchema.parse(values[0]));
      if (state.generation?.status !== "completed" && !state.sourceRevisionId)
        throw new WorkflowError("Generation must complete before editing.");
      result = await service.lifecycle.editDraft(
        state.projectId,
        state.revisionId,
        Number(values[1]),
        state.revision.brief,
        StoryboardSchema.parse(await json(values[2]!)),
      );
    } else if (
      command === "approve" &&
      values.length === 3 &&
      values[2] === "--approve"
    ) {
      result = await service.approve(
        IdSchema.parse(values[0]),
        Number(values[1]),
      );
    } else
      throw new WorkflowError(
        "Usage: workflow [--test] create <title> <brief> <theme> | fork <approved-revision> [theme-json] | status|summary|storyboard|manifest <revision> | cancel|events|attempts <job-id> | reconcile | export-info <export-id> | submit <revision> <kind> | edit <revision> <version> <storyboard> | approve <revision> <version> --approve",
      );
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await pool.end();
  }
}
main().catch((error: unknown) => {
  console.error(
    error instanceof WorkflowError
      ? error.message
      : "Workflow operation failed. Check input and database.",
  );
  process.exitCode = 1;
});
