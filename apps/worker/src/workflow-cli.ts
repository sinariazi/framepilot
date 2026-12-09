import { constants } from "node:fs";
import { readFile, lstat, open } from "node:fs/promises";
import {
  attemptPaths,
  cleanAttempt,
  fingerprintExport,
} from "./export-artifacts.ts";
import { isAbsolute, resolve } from "node:path";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { LocalAssetStore } from "@framepilot/media";
import {
  ChannelNarrationBindingRepository,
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
import { createLocalChannelNarrationProducer } from "./channel-narration-producer.ts";
import { createChannelNarrationWorkflow } from "./channel-narration-workflow.ts";
import { runChannelEditorialDirector } from "./channel-quality-director.ts";
import { renderChannelEditorialVideo } from "./channel-editorial-video.ts";

async function json(path: string) {
  const file = resolve(findWorkspaceRoot(), path),
    info = await lstat(file);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 2 * 1024 * 1024)
    throw new WorkflowError("Invalid local JSON file.");
  return JSON.parse(await readFile(file, "utf8")) as unknown;
}
async function editorialKey(path: string | undefined) {
  if (!path || !isAbsolute(path))
    throw new WorkflowError("Absolute private editorial key path required.");
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await file.stat();
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.size !== 32 ||
      (stat.mode & 0o077) !== 0 ||
      (process.getuid && stat.uid !== process.getuid())
    )
      throw new WorkflowError(
        "A private 32-byte editorial key file is required.",
      );
    const key = Buffer.alloc(33);
    if ((await file.read(key, 0, key.length, 0)).bytesRead !== 32)
      throw new WorkflowError("Private editorial key changed during read.");
    return key.subarray(0, 32);
  } finally {
    await file.close();
  }
}

async function editorial(
  command: "editorial-direct-local" | "editorial-review",
  values: string[],
  pool: ReturnType<typeof createPool>,
  config: ReturnType<typeof loadRuntimeConfig>,
) {
  const [project, revision, third, fourth, fifth, sixth] = values;
  const scope = {
    projectId: IdSchema.parse(project),
    revisionId: IdSchema.parse(revision),
  };
  if (
    (command === "editorial-direct-local" && values.length !== 6) ||
    (command === "editorial-review" && values.length !== 5)
  )
    throw new WorkflowError("Invalid editorial command arguments.");
  const journal = process.env.FP_CHANNEL_NARRATION_JOURNAL;
  if (!journal || !isAbsolute(journal))
    throw new WorkflowError(
      "FP_CHANNEL_NARRATION_JOURNAL must be an absolute private journal path.",
    );
  const key = await editorialKey(process.env.FP_CHANNEL_DIRECTOR_KEY);
  try {
    const store = await LocalAssetStore.create(config.dataDir);
    const boards = new ChannelNarrationBindingRepository(pool);
    const narrationKey = await editorialKey(
      process.env.FP_CHANNEL_NARRATION_KEY,
    );
    const narration = createChannelNarrationWorkflow(
      boards,
      createLocalChannelNarrationProducer(
        findWorkspaceRoot(),
        store,
        config.ffmpegPath,
      ),
      journal,
      narrationKey,
    );
    narrationKey.fill(0);
    if (command === "editorial-direct-local") {
      const { result, sha256 } = await runChannelEditorialDirector({
        key,
        scope: { ...scope, sceneId: IdSchema.parse(third) },
        narration,
        narrationReceiptSha256: fourth!,
        localModelDigest: fifth!,
        directory: sixth!,
        mode: "local-only",
      });
      return {
        status: result.status,
        runSha256: sha256,
        reasons: result.candidates.map((item) => item.reasons),
      };
    }
    if (fourth !== "burned-in" && fourth !== "sidecar")
      throw new WorkflowError("Choose burned-in or sidecar captions.");
    const refs = await json(third!);
    if (!Array.isArray(refs))
      throw new WorkflowError("Ordered editorial scene references required.");
    const scenes = refs.map((item: unknown) => {
      if (
        !item ||
        typeof item !== "object" ||
        !("directory" in item) ||
        typeof item.directory !== "string" ||
        !("runSha256" in item) ||
        typeof item.runSha256 !== "string" ||
        !("narrationReceiptSha256" in item) ||
        typeof item.narrationReceiptSha256 !== "string" ||
        !("sceneId" in item)
      )
        throw new WorkflowError("Invalid editorial scene reference.");
      return {
        sceneId: IdSchema.parse(item.sceneId),
        directory: item.directory,
        runSha256: item.runSha256,
        narrationReceiptSha256: item.narrationReceiptSha256,
      };
    });
    return await renderChannelEditorialVideo(
      { key, scope, narration, boards, scenes, captionMode: fourth },
      store,
      fifth!,
      config,
    );
  } finally {
    key.fill(0);
  }
}
async function main() {
  const args = process.argv.slice(2),
    test = args[0] === "--test";
  if (test) args.shift();
  const [command, ...values] = args;
  const config = loadRuntimeConfig();
  const url = config.databaseUrl;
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
    if (
      command === "editorial-direct-local" ||
      command === "editorial-review"
    ) {
      console.log(
        JSON.stringify(await editorial(command, values, pool, config), null, 2),
      );
      return;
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
        "Usage: workflow [--test] create <title> <brief> <theme> | fork <approved-revision> [theme-json] | status|summary|storyboard|manifest <revision> | cancel|events|attempts <job-id> | reconcile | export-info <export-id> | submit <revision> <kind> | edit <revision> <version> <storyboard> | approve <revision> <version> --approve | editorial-direct-local <project> <revision> <scene> <narration-sha> <model-digest> <private-run-dir> | editorial-review <project> <revision> <scene-refs-json> <caption-mode> <private-target>",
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
