import assert from "node:assert/strict";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { DocumentaryCheckpointSchema } from "@framepilot/ai";
import {
  CreativeBriefSchema,
  ScriptSchema,
  StoryboardSchema,
  ThemeSchema,
} from "@framepilot/schemas";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  WorkflowService,
  createPool,
  leaseFor,
  migrate,
} from "@framepilot/storage";
import { productionHandlers } from "./production.ts";
import { runWorker } from "./worker.ts";
import themeInput from "../../../examples/theme.json" with { type: "json" };

let stage = "configuration";

async function main() {
  const role = process.env.FP059_TEST_ROLE ?? "";
  const url = new URL(process.env.FP059_DATABASE_URL ?? "");
  assert.match(role, /^fp059_[a-f0-9]{16}$/);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.ok(Number(url.port) > 1024 && Number(url.port) !== 5433);
  assert.equal(url.username, role);
  assert.equal(url.pathname, "/" + role);
  assert.match(url.password, /^[a-f0-9]{48}$/);
  assert.equal(url.search + url.hash, "");
  const root = findWorkspaceRoot();
  const out = await realpath(process.env.FP059_TARGET ?? "");
  assert.equal(dirname(out), await realpath(resolve(root, "tmp")));
  assert.match(basename(out), /^fp059-generation-[a-zA-Z0-9_-]+$/);
  const config = loadRuntimeConfig();
  assert.equal(config.databaseUrl, url.toString());
  assert.equal(config.dataDir, join(out, "data"));
  assert.equal(config.ollamaModel, "qwen3:4b");
  assert.equal(
    config.ollamaBaseUrl.replace(/\/$/, ""),
    "http://127.0.0.1:11434",
  );
  const pool = createPool(url.toString());
  const save = (name: string, value: unknown) =>
    writeFile(join(out, name), JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  const svc = new WorkflowService(pool);
  let revisionId: string | undefined;
  try {
    const identity = await pool.query<{ name: string; role: string }>(
      "SELECT current_database() AS name,current_user AS role",
    );
    assert.deepEqual(identity.rows, [{ name: role, role }]);
    assert.deepEqual(
      await migrate(pool),
      Array.from({ length: 17 }, (_, i) => i + 1),
    );
    assert.deepEqual(await migrate(pool), []);
    const brief = CreativeBriefSchema.parse({
      schemaVersion: 1,
      topic:
        "What happens when you open a website: from browser and DNS to requests, servers, caches, databases, queues and reliability",
      audience: "Curious adults and beginner software engineers",
      language: "en",
      tone: "educational",
      targetDurationSec: 900,
      format: { width: 1920, height: 1080, fps: 30 },
      themeId: "minimal-ink",
      instructions:
        "Build one continuous explanation with distinct sections. Use concrete examples, meaningful visual variety and no invented measurements. Use semantic flow diagrams for explicitly narrated transfers, not every relationship.",
    });
    const recoveryFile = process.env.FP059_RECOVERY_FILE;
    const recovery = recoveryFile
      ? DocumentaryCheckpointSchema.parse(
          JSON.parse(await readFile(recoveryFile, "utf8")).data,
        )
      : undefined;
    if (recovery) {
      assert.deepEqual(recovery.brief, brief);
      assert.equal(recovery.model, config.ollamaModel);
      assert(recovery.sections.length >= 1);
      assert(recovery.sections.length <= recovery.outline.sections.length);
    }
    const theme = ThemeSchema.parse(themeInput);
    const project = await svc.create(
      "FP-059 documentary fixture",
      brief,
      theme,
    );
    revisionId = project.revisionId;
    await save("brief.json", brief);
    const handlers = productionHandlers(svc);
    const controller = new AbortController();
    const options = {
      workerId: "fp059-qualification",
      projectId: project.projectId,
      workflowOnly: true,
      once: true,
      signal: controller.signal,
    };
    const run = () =>
      runWorker(
        svc.queue,
        { "generate-storyboard": handlers["generate-storyboard"] },
        options,
      );
    const readCheckpoint = async () => {
      const current = await svc.get(project.revisionId);
      const value = current.generationResult;
      assert.equal(current.revision.storyboard, undefined);
      if (
        !value ||
        typeof value !== "object" ||
        !("kind" in value) ||
        value.kind !== "documentary-checkpoint" ||
        !("data" in value)
      )
        return undefined;
      return DocumentaryCheckpointSchema.parse(value.data);
    };
    stage = "initial-worker-and-cancellation";
    const started = performance.now();
    const first = await svc.submit(
      project.revisionId,
      "generate-storyboard",
      1,
    );
    if (recovery) {
      // Restore only the verified prior fixture checkpoint, never production
      // data. The ordinary worker validates it on the next job.
      const claimed = await svc.queue.claim({
        workerId: "fp059-recovery-seed",
        projectId: project.projectId,
        kinds: ["generate-storyboard"],
        workflowOnly: true,
      });
      assert(claimed && claimed.id === first.jobId);
      await svc.saveDocumentaryCheckpoint(claimed, recovery);
      await svc.queue.requestCancel(claimed.id);
      await svc.queue.acknowledgeCancellation(leaseFor(claimed));
      console.log("Restored completed sections:", recovery.sections.length);
    } else {
      let finished = false;
      let workerError: unknown;
      const worker = run().then(
        () => {
          finished = true;
        },
        (error: unknown) => {
          workerError = error;
          finished = true;
        },
      );
      try {
        const deadline = Date.now() + 900_000;
        while (true) {
          const checkpoint = await readCheckpoint();
          if (checkpoint?.sections.length) {
            await svc.queue.requestCancel(first.jobId);
            break;
          }
          assert(
            !finished && Date.now() < deadline,
            "No completed section checkpoint.",
          );
          await sleep(250);
        }
      } finally {
        if (!finished) {
          const job = await svc.queue.get(first.jobId);
          if (job?.status === "running" && !job.cancelRequestedAt)
            controller.abort();
        }
        await worker;
      }
      if (workerError) throw workerError;
    }
    assert.equal((await svc.queue.get(first.jobId))?.status, "cancelled");
    const checkpoint = await readCheckpoint();
    assert(checkpoint && checkpoint.sections.length >= 1);
    if (!recovery)
      assert(checkpoint.sections.length < checkpoint.outline.sections.length);
    else assert.deepEqual(checkpoint, recovery);
    await save("cancelled-checkpoint.json", checkpoint);
    stage = "resume-worker";
    const retry = await svc.submit(
      project.revisionId,
      "generate-storyboard",
      1,
    );
    await run();
    const resumedJob = await svc.queue.get(retry.jobId);
    console.log(
      JSON.stringify({
        event: "documentary.resume.result",
        status: resumedJob?.status,
        errorCode: resumedJob?.errorCode,
        progress: resumedJob?.progress,
        events: await svc.queue.events(retry.jobId),
      }),
    );
    assert.equal(resumedJob?.status, "completed");
    const state = await svc.get(project.revisionId);
    const board = StoryboardSchema.parse(state.revision.storyboard);
    assert.equal(state.revision.status, "draft");
    const raw = state.generationResult;
    assert(
      raw && typeof raw === "object" && "script" in raw && "storyboard" in raw,
    );
    const script = ScriptSchema.parse(raw.script);
    assert.deepEqual(board, StoryboardSchema.parse(raw.storyboard));
    assert.equal(board.scenes.length, 64);
    assert.equal(script.segments.length, board.scenes.length);
    assert.equal(
      Math.round(
        board.scenes.reduce(
          (sum, scene) => sum + scene.estimatedDurationSec,
          0,
        ) * 10,
      ),
      9000,
    );
    for (const section of checkpoint.sections) {
      for (const [index, original] of section.storyboard.scenes.entries()) {
        const id =
          "section-" +
          String(section.index + 1).padStart(2, "0") +
          "-scene-" +
          String(index + 1).padStart(2, "0");
        assert.deepEqual(
          board.scenes.find((scene) => scene.id === id),
          { ...original, id },
        );
      }
    }
    for (const [index, scene] of board.scenes.entries()) {
      assert.equal(scene.id, script.segments[index]!.id);
      assert.equal(scene.narration, script.segments[index]!.narration);
    }
    await save("draft.json", raw);
    await save("storyboard.json", board);
    await save("script.json", script);
    const visualTypes: Record<string, number> = {};
    let flowScenes = 0;
    for (const scene of board.scenes) {
      visualTypes[scene.type] = (visualTypes[scene.type] ?? 0) + 1;
      if (
        scene.type === "diagram" &&
        "objectVersion" in scene.props &&
        scene.props.animation === "flow" &&
        scene.props.edges.length > 0
      )
        flowScenes++;
    }
    // This is test approval of an isolated fixture, not editorial approval.
    stage = "immutable-approval";
    const approved = await svc.approve(project.revisionId, state.editVersion);
    assert.equal(approved.revision.status, "approved");
    assert(isDeepStrictEqual(approved.revision.storyboard, board));
    await save("report.json", {
      passed: true,
      actualWorker: true,
      model: "qwen3:4b",
      cancelledJob: first.jobId,
      resumedJob: retry.jobId,
      retainedSections: checkpoint.sections.length,
      restoredFromEvidence: Boolean(recovery),
      scenes: board.scenes.length,
      plannedDurationSec: 900,
      visualTypes,
      semanticFlowScenes: flowScenes,
      elapsedMs: Math.round(performance.now() - started),
      measuredAudioCertified: false,
      editorialApproval: false,
      nativeVideoCertified: false,
    });
    console.log("FP-059 GENERATION AND RECOVERY PASSED");
  } catch (error) {
    if (revisionId) {
      try {
        const state = await svc.get(revisionId);
        await save("interrupted-generation.json", state.generationResult);
      } catch {
        // Preserve the original failure without exposing private connection data.
      }
    }
    throw error;
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    "FP-059 stage failed:",
    stage,
    error instanceof Error ? error.name : "Unknown",
  );
  process.exitCode = 1;
});
