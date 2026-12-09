import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, open, realpath } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import {
  RETIRED_QWEN4_MODEL,
  GatewayProvider,
  loadGatewayApiKey,
} from "@framepilot/ai";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  CreativeBriefSchema,
  DOCUMENTARY_PACING_PROFILE_ID,
  GenerationSelectionSchema,
  MODULAR_DOCUMENTARY_ENGINE,
  ThemeSchema,
} from "@framepilot/schemas";
import {
  createPool,
  migrate,
  testDatabaseUrl,
  WorkflowService,
} from "@framepilot/storage";
import { preflightGenerationPacing } from "./documentary-pacing.ts";
import { productionHandlers } from "./production.ts";
import { runWorker } from "./worker.ts";
import themeInput from "../../../examples/theme.json" with { type: "json" };

const authorization = "--authorize-one-private-modular-documentary-usd-0.75";
const cap = 750_000_000;
const rates = {
  inputNanoUsd: 60,
  outputNanoUsd: 480,
  verifiedDate: "2026-12-07",
};
const brief = CreativeBriefSchema.parse({
  schemaVersion: 1,
  topic: "What happens when you open a website",
  audience: "Curious adults and beginner software engineers",
  tone: "educational",
  language: "en",
  targetDurationSec: 900,
  format: { width: 1920, height: 1080, fps: 30 },
  themeId: "minimal-ink",
});
const theme = ThemeSchema.parse(themeInput);
const selection = GenerationSelectionSchema.parse({
  provider: "vercel-ai-gateway",
  model: RETIRED_QWEN4_MODEL,
  upstream: "alibaba",
  authorized: true,
  documentaryEngine: MODULAR_DOCUMENTARY_ENGINE,
  budgetNanoUsd: cap,
  rates,
});

async function save(directory: string, name: string, value: unknown) {
  const file = await open(resolve(directory, name), "wx", 0o600);
  try {
    await file.writeFile(JSON.stringify(value, null, 2) + "\n");
    await file.sync();
  } finally {
    await file.close();
  }
  const parent = await open(directory, "r");
  try {
    await parent.sync();
  } finally {
    await parent.close();
  }
}

async function main() {
  const [mode, ...extra] = process.argv.slice(2);
  assert(
    !extra.length && (mode === "--preflight" || mode === authorization),
    "Explicit preflight or single-run authorization required.",
  );
  const root = findWorkspaceRoot();
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  try {
    process.env.DATABASE_URL = "";
    process.env.OLLAMA_BASE_URL = "http://127.0.0.1:1";
    process.env.OLLAMA_MODEL = "qwen3:4b";
    process.env.FRAMEPILOT_ALLOW_REMOTE_OLLAMA = "0";
    process.env.FRAMEPILOT_ALLOW_HOST_OLLAMA = "0";
    process.env.FRAMEPILOT_ENABLE_CALIBRATED_PACING = "1";
    process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION =
      mode === authorization ? "1" : "0";
    process.env.FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY =
      mode === authorization ? "1" : "0";
    process.env.FRAMEPILOT_ENABLE_HOSTED_RECOVERY = "0";
    process.env.FRAMEPILOT_ENABLE_MICRO_DOCUMENTARY = "0";
    process.env.FRAMEPILOT_RENDER_CONCURRENCY = "1";
    // Constructor validates the previously verified prices and cap; this
    // instance has a deliberately unusable transport, including in preflight.
    const provider = new GatewayProvider({
      authorized: true,
      model: RETIRED_QWEN4_MODEL,
      apiKey: loadGatewayApiKey(root),
      rates,
      budgetNanoUsd: cap,
      recordUsage: () => {
        throw Error("Preflight cannot reserve usage.");
      },
      fetchImpl: async () => {
        throw Error("Preflight transport disabled.");
      },
    });
    await preflightGenerationPacing(
      root,
      brief,
      DOCUMENTARY_PACING_PROFILE_ID,
      controller.signal,
    );
    console.log(
      JSON.stringify(
        {
          status: "preflight-passed",
          model: RETIRED_QWEN4_MODEL,
          targetDurationSec: 900,
          episodes: 8,
          scenes: 64,
          rates,
          reservationCapNanoUsd: cap,
          requests: provider.summary().requests,
          calibratedSpeechFilesVerified: true,
          credentialsConfigured: true,
          credentialsOnlineVerified: false,
          authorizedToTransmit: mode === authorization,
          productionDeployment: false,
        },
        null,
        2,
      ),
    );
    if (mode === "--preflight") return;
    const raw = process.env.FRAMEPILOT_REAL_MODULAR_TEST_DATABASE_URL;
    assert(raw, "Explicit disposable database URL required.");
    const url = new URL(raw);
    assert.equal(url.hostname, "127.0.0.1");
    assert(Number(url.port) > 1024 && Number(url.port) !== 5433);
    const parent = await realpath(resolve(root, "tmp"));
    const directory = await realpath(
      process.env.FRAMEPILOT_REAL_MODULAR_TARGET ?? "",
    );
    assert.equal(dirname(directory), parent);
    assert.match(basename(directory), /^fp059-real-modular-[A-Za-z0-9_-]+$/);
    const info = await lstat(directory);
    assert(
      info.isDirectory() && !info.isSymbolicLink() && !(info.mode & 0o077),
    );
    const data = resolve(directory, "data");
    // Intent is exclusive and durable BEFORE migration, submission, or spending.
    // Re-entry against this directory is forbidden even after a failure.
    await save(directory, "authorization.json", {
      command: authorization,
      createdAt: new Date().toISOString(),
      brief,
      selection,
      editorialApproval: false,
    });
    await mkdir(data, { mode: 0o700 });
    process.env.FRAMEPILOT_DATA_DIR = data;
    const config = loadRuntimeConfig();
    assert.equal(config.dataDir, data);
    assert.equal(config.databaseUrl, undefined);
    const pool = createPool(testDatabaseUrl(raw));
    try {
      const identity = await pool.query<{
        name: string;
        existing: string | null;
      }>(
        "SELECT current_database() AS name,to_regclass('public.framepilot_migrations')::text AS existing",
      );
      assert.deepEqual(identity.rows, [
        { name: "framepilot_test", existing: null },
      ]);
      assert.deepEqual(
        await migrate(pool),
        Array.from({ length: 19 }, (_, i) => i + 1),
      );
      const service = new WorkflowService(pool);
      const project = await service.create(
        "FP-059 private modular documentary qualification",
        brief,
        theme,
      );
      await save(directory, "project.json", project);
      const submitted = await service.submit(
        project.revisionId,
        "generate-storyboard",
        1,
        undefined,
        undefined,
        selection,
        DOCUMENTARY_PACING_PROFILE_ID,
      );
      await save(directory, "submission.json", submitted);
      const queued = await service.getWorkflowJob(submitted.jobId);
      assert(queued && queued.input.kind === "generate-storyboard");
      assert.equal(queued.maxAttempts, 1);
      assert.deepEqual(queued.input.generationSelection, selection);
      await save(directory, "queued-job.json", queued);
      const handler = productionHandlers(service)["generate-storyboard"];
      assert(handler);
      let stage = "worker";
      try {
        await runWorker(
          service.queue,
          {
            "generate-storyboard": async (context) => {
              assert.equal(context.job.id, submitted.jobId);
              return handler({
                ...context,
                progress: async (value) => {
                  await context.progress(value);
                  console.log(
                    JSON.stringify({
                      event: "modular.real.progress",
                      progress: value,
                    }),
                  );
                },
              });
            },
          },
          {
            workerId: randomUUID(),
            projectId: project.projectId,
            workflowOnly: true,
            once: true,
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(3 * 60 * 60 * 1000),
            ]),
          },
        );
        stage = "review";
      } finally {
        const terminal = await service.getWorkflowJob(submitted.jobId);
        const state = await service.get(project.revisionId);
        const records = await pool.query(
          "SELECT episode_index,stage,sha256,payload FROM modular_generation_records WHERE job_id=$1 ORDER BY episode_index,stage",
          [submitted.jobId],
        );
        await save(directory, "terminal-job.json", terminal ?? null);
        await save(directory, "revision.json", state);
        await save(directory, "accepted-records.json", records.rows);
        await save(directory, "outcome.json", {
          stage,
          jobStatus: terminal?.status,
          acceptedRecords: records.rowCount,
          storyboardPublishedToDraft: !!state.revision.storyboard,
          editorialApproval: false,
          measuredAudioCertified: false,
          privateEvidenceDirectory: directory,
        });
      }
      const state = await service.get(project.revisionId);
      assert.equal(
        state.generation?.status,
        "completed",
        "Generation incomplete; preserve all evidence. Do not retry with a new cap.",
      );
      assert.equal(state.revision.status, "draft");
      const storyboard = state.revision.storyboard;
      assert(storyboard);
      assert.equal(storyboard.scenes.length, 64);
      assert.equal(
        Math.round(
          storyboard.scenes.reduce(
            (n, item) => n + item.estimatedDurationSec,
            0,
          ) * 10,
        ),
        9000,
      );
      assert.equal(state.media, null);
      assert.equal(state.exportId, null);
      await save(directory, "storyboard-for-review.json", storyboard);
      console.log(
        JSON.stringify(
          {
            status: "draft-ready-for-editorial-review",
            evidence: directory,
            plannedDurationSec: 900,
            scenes: 64,
            editorialApproval: false,
            measuredAudioCertified: false,
            productionDeployment: false,
          },
          null,
          2,
        ),
      );
    } finally {
      await pool.end();
    }
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Private qualification failed.",
  );
  process.exitCode = 1;
});
