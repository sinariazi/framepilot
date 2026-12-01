import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  ExportArtifactMetadataSchema,
  IdSchema,
  narratedRenderDeadlines,
} from "@framepilot/schemas";
import { LocalAssetStore } from "@framepilot/media";
import { validateNarratedManifest } from "@framepilot/video/contracts";
import {
  createPool,
  manifestHash,
  repositories,
  testDatabaseUrl,
  WorkflowService,
} from "@framepilot/storage";
import { productionHandlers } from "./production.ts";
import { runWorker } from "./worker.ts";
import { attemptPaths, fingerprintExport } from "./export-artifacts.ts";
import { longFormFixture, acceptsLongDuration } from "./long-form-fixture.ts";
import {
  completedJobTiming,
  startBenchmark,
} from "../../studio/scripts/benchmark-metrics.ts";

const controller = new AbortController();
const abort = () => controller.abort();
const log = (event: string, fields: Record<string, unknown>) =>
  console.log(JSON.stringify({ event, ...fields }));

async function main() {
  const [revisionArg, manifestArg, expectedHash, approval, ...extra] =
    process.argv.slice(2);
  if (
    approval !== "--render" ||
    !expectedHash ||
    !/^[a-f0-9]{64}$/.test(expectedHash) ||
    extra.length
  )
    throw new Error("Expected revision, manifest ID, SHA-256 and --render.");
  const revisionId = IdSchema.parse(revisionArg);
  const manifestId = IdSchema.parse(manifestArg);
  const config = loadRuntimeConfig();
  const root = findWorkspaceRoot();
  assert.ok(config.databaseUrl, "Missing database configuration.");
  assert.equal(config.renderConcurrency, 1, "Use baseline concurrency one.");
  const pool = createPool(testDatabaseUrl(config.databaseUrl));
  let benchmark: Awaited<ReturnType<typeof startBenchmark>> | undefined;
  let verified = false;
  let stage = "preflight";
  try {
    assert.equal(
      (await pool.query("SELECT current_database() AS name")).rows[0]?.name,
      "framepilot_test",
    );
    const service = new WorkflowService(pool);
    const repo = repositories(pool);
    const state = await service.get(revisionId);
    const project = await repo.projects.get(state.projectId);
    assert.ok(project?.title.startsWith("Real HTTP acceptance "));
    assert.ok(state.sourceRevisionId);
    assert.equal(state.provenance.promptVersion, "fp033-long-fixture-v1");
    assert.equal(state.revision.status, "approved");
    assert.equal(state.media?.status, "completed");
    assert.equal(state.manifestId, manifestId);
    assert.ok(!state.render, "Render already submitted; inspect existing job.");
    assert.equal(state.exportId, null);
    const { brief, theme, storyboard } = longFormFixture();
    assert.deepEqual(state.revision.brief, brief);
    assert.deepEqual(state.revision.storyboard, storyboard);
    assert.deepEqual(state.theme, theme);
    assert.equal(state.preparedScenes, storyboard.scenes.length);
    const frozen = await service.lifecycle.getFrozen(manifestId);
    assert.ok(frozen);
    const manifest = validateNarratedManifest(frozen.manifest, "burned-in");
    assert.equal(manifest.id, manifestId);
    assert.equal(manifest.projectId, state.projectId);
    assert.equal(manifest.revisionId, revisionId);
    assert.equal(frozen.sha256, expectedHash);
    assert.equal(manifestHash(manifest), expectedHash);
    assert.deepEqual(
      manifest.scenes.map((entry) => entry.scene),
      storyboard.scenes,
    );
    assert.deepEqual(manifest.format, brief.format);
    assert.deepEqual(manifest.theme, theme);
    assert.ok(
      acceptsLongDuration(manifest.durationInFrames, manifest.format.fps),
    );
    const store = await LocalAssetStore.create(config.dataDir);
    let assetBytes = 0;
    for (const asset of manifest.assets) {
      controller.signal.throwIfAborted();
      const loaded = await store.read(asset.id);
      assert.deepEqual(loaded.asset, asset);
      assert.ok(await service.matchesRegisteredAsset(asset));
      assetBytes += loaded.bytes.length;
    }
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int AS count FROM jobs WHERE status IN ('queued','running')",
        )
      ).rows[0]?.count,
      0,
      "Test database must be idle.",
    );
    controller.signal.throwIfAborted();
    const deadlines = narratedRenderDeadlines(manifest.durationInFrames);
    // Outer test budget includes the independently bounded worker decode,
    // database/publication work and scheduling overhead. It is not a new
    // production timeout and does not change the queue lease.
    const jobBudgetMs = deadlines.supervisorMs + deadlines.decodeMs + 120000;
    const handler = productionHandlers(service).render;
    assert.ok(handler);
    benchmark = await startBenchmark(
      config.dataDir,
      () => stage,
      "render-only",
    );
    const submitted = await service.submit(
      revisionId,
      "render",
      1,
      undefined,
      manifestId,
    );
    stage = "real render";
    log("benchmark.long.render.start", {
      database: "framepilot_test",
      projectId: state.projectId,
      revisionId,
      manifestId,
      manifestSha256: expectedHash,
      jobId: submitted.jobId,
      frames: manifest.durationInFrames,
      durationSec: manifest.durationInFrames / manifest.format.fps,
      assets: manifest.assets.length,
      assetBytes,
      renderConcurrency: config.renderConcurrency,
      deadlines,
      jobBudgetMs,
    });
    let progress = 0;
    const started = performance.now();
    const notice = setInterval(() => {
      log("benchmark.long.render.elapsed", {
        jobId: submitted.jobId,
        elapsedMs: Math.round(performance.now() - started),
        lastReportedProgress: progress,
      });
    }, 30000);
    try {
      await runWorker(
        service.queue,
        {
          render: async (context) => {
            assert.equal(context.job.id, submitted.jobId);
            return handler({
              ...context,
              progress: async (value) => {
                await context.progress(value);
                progress = value;
                log("benchmark.long.render.progress", {
                  jobId: submitted.jobId,
                  progress: value,
                });
              },
            });
          },
        },
        {
          workerId: randomUUID(),
          projectId: state.projectId,
          workflowOnly: true,
          once: true,
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(jobBudgetMs),
          ]),
        },
      );
    } finally {
      clearInterval(notice);
    }
    stage = "verify render";
    const job = await service.queue.get(submitted.jobId);
    log("benchmark.long.render.status", {
      jobId: submitted.jobId,
      status: job?.status,
      attempt: job?.attempt,
      errorCode: job?.errorCode,
    });
    assert.equal(job?.status, "completed");
    assert.equal(job.attempt, 1);
    const events = (await service.queue.events(submitted.jobId)).map(
      (event) => ({
        ...event,
        createdAt: event.createdAt.toISOString(),
      }),
    );
    assert.ok(completedJobTiming(events));
    benchmark.recordJob("render", events);
    const final = await service.get(revisionId);
    assert.equal(final.render?.id, submitted.jobId);
    assert.equal(final.media?.id, state.media?.id);
    assert.equal(final.manifestId, manifestId);
    assert.ok(final.exportId);
    const record = await repo.exports.get(final.exportId);
    assert.ok(record);
    assert.equal(record.manifestSha256, expectedHash);
    assert.equal(manifestHash(record.manifest), expectedHash);
    assert.equal(
      record.relativePath,
      "exports/" + final.exportId + "/video.mp4",
    );
    const metadata = ExportArtifactMetadataSchema.parse(
      await service.renderAttempts.metadata(final.exportId),
    );
    assert.equal(metadata.manifestSha256, expectedHash);
    assert.equal(metadata.video.frames, manifest.durationInFrames);
    assert.equal(metadata.video.fps, manifest.format.fps);
    assert.equal(metadata.video.width, manifest.format.width);
    assert.equal(metadata.video.height, manifest.format.height);
    const output = attemptPaths(root, config.dataDir, final.exportId).target;
    const files = await fingerprintExport(output, controller.signal);
    assert.deepEqual(files, metadata.files);
    const after = await service.lifecycle.getFrozen(manifestId);
    assert.equal(after?.sha256, expectedHash);
    assert.ok(after);
    assert.equal(manifestHash(after.manifest), expectedHash);
    verified = true;
    log("benchmark.long.render.result", {
      status: "verified",
      revisionId,
      manifestId,
      manifestSha256: expectedHash,
      jobId: submitted.jobId,
      exportId: final.exportId,
      video: metadata.video,
      modelRelease: metadata.modelRelease,
      renderElapsedMs: metadata.renderElapsedMs,
      decodedPeakDbfs: metadata.decodedPeakDbfs,
      exportBytes: Object.values(files).reduce(
        (sum, file) => sum + file.sizeBytes,
        0,
      ),
      files,
      output,
    });
  } finally {
    try {
      if (benchmark) log("benchmark.summary", await benchmark.finish(verified));
    } finally {
      await pool.end();
    }
  }
}

process.once("SIGINT", abort);
process.once("SIGTERM", abort);
main()
  .catch(() => {
    log("benchmark.long.render.failed", {
      reason:
        "Check preceding events, prepared snapshot, test database and render job status. Do not automatically resubmit.",
    });
    process.exitCode = 1;
  })
  .finally(() => {
    process.removeListener("SIGINT", abort);
    process.removeListener("SIGTERM", abort);
  });
