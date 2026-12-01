import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { loadRuntimeConfig } from "@framepilot/runtime";
import { IdSchema, narratedRenderDeadlines } from "@framepilot/schemas";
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
import { longFormFixture, acceptsLongDuration } from "./long-form-fixture.ts";
import { startBenchmark } from "../../studio/scripts/benchmark-metrics.ts";

const controller = new AbortController();
const abort = () => controller.abort();
const log = (event: string, fields: Record<string, unknown>) =>
  console.log(JSON.stringify({ event, ...fields }));

async function main() {
  const [sourceArg, approval, ...extra] = process.argv.slice(2);
  if (approval !== "--approve-fixture" || extra.length)
    throw new Error("Review the fixed fixture before explicit approval.");
  const sourceId = IdSchema.parse(sourceArg);
  const config = loadRuntimeConfig();
  if (!config.databaseUrl) throw new Error("Missing database configuration.");
  const pool = createPool(testDatabaseUrl(config.databaseUrl));
  let benchmark: Awaited<ReturnType<typeof startBenchmark>> | undefined;
  let verified = false;
  try {
    assert.equal(
      (await pool.query("SELECT current_database() AS name")).rows[0]?.name,
      "framepilot_test",
    );
    const service = new WorkflowService(pool);
    const source = await service.get(sourceId);
    const project = await repositories(pool).projects.get(source.projectId);
    assert.ok(project?.title.startsWith("Real HTTP acceptance "));
    assert.equal(source.revision.status, "approved");
    assert.equal(source.render?.status, "completed");
    assert.ok(source.exportId);
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int AS count FROM jobs WHERE status IN ('queued','running')",
        )
      ).rows[0]?.count,
      0,
      "Test database must be idle.",
    );
    const { brief, theme, storyboard } = longFormFixture();
    assert.equal(source.revision.brief.themeId, theme.id);
    const fork = await service.fork(sourceId, theme);
    log("benchmark.long.draft", {
      projectId: fork.projectId,
      revisionId: fork.revisionId,
      sourceRevisionId: sourceId,
    });
    const edited = await service.lifecycle.editDraft(
      fork.projectId,
      fork.revisionId,
      fork.editVersion,
      brief,
      storyboard,
      { promptVersion: "fp033-long-fixture-v1" },
    );
    await service.approve(fork.revisionId, edited.editVersion);
    const submitted = await service.submit(
      fork.revisionId,
      "prepare-media",
      1,
      {
        voiceId: "af_sarah",
        speed: 1,
      },
    );
    log("benchmark.long.media", {
      revisionId: fork.revisionId,
      jobId: submitted.jobId,
      fixtureSha256: createHash("sha256")
        .update(JSON.stringify({ brief, theme, storyboard }))
        .digest("hex"),
      scenes: storyboard.scenes.length,
    });
    benchmark = await startBenchmark(
      config.dataDir,
      () => "restart worker and prepare real media",
      "media-only",
    );
    const handler = productionHandlers(service)["prepare-media"];
    assert.ok(handler);
    await runWorker(
      service.queue,
      { "prepare-media": handler },
      {
        workerId: randomUUID(),
        projectId: fork.projectId,
        workflowOnly: true,
        once: true,
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(1800000),
        ]),
      },
    );
    const job = await service.queue.get(submitted.jobId);
    log("benchmark.long.media.status", {
      jobId: submitted.jobId,
      status: job?.status,
      attempt: job?.attempt,
      errorCode: job?.errorCode,
    });
    assert.equal(job?.status, "completed");
    benchmark.recordJob(
      "prepare-media",
      (await service.queue.events(submitted.jobId)).map((event) => ({
        ...event,
        createdAt: event.createdAt.toISOString(),
      })),
    );
    const state = await service.get(fork.revisionId);
    assert.ok(state.manifestId);
    assert.equal(state.preparedScenes, storyboard.scenes.length);
    assert.equal(state.exportId, null);
    assert.ok(!state.render);
    const frozen = await service.lifecycle.getFrozen(state.manifestId);
    assert.ok(frozen);
    const manifest = validateNarratedManifest(frozen.manifest, "burned-in");
    assert.equal(manifestHash(manifest), frozen.sha256);
    assert.deepEqual(
      manifest.scenes.map((entry) => entry.scene),
      storyboard.scenes,
    );
    const store = await LocalAssetStore.create(config.dataDir);
    let bytes = 0;
    for (const asset of manifest.assets) {
      const loaded = await store.read(asset.id);
      assert.deepEqual(loaded.asset, asset);
      bytes += loaded.bytes.length;
    }
    const acceptedDuration = acceptsLongDuration(
      manifest.durationInFrames,
      manifest.format.fps,
    );
    verified = true;
    log("benchmark.long.prepared", {
      status: acceptedDuration ? "verified" : "duration-out-of-range",
      projectId: fork.projectId,
      revisionId: fork.revisionId,
      mediaJobId: submitted.jobId,
      manifestId: state.manifestId,
      manifestSha256: frozen.sha256,
      scenes: manifest.scenes.length,
      assets: manifest.assets.length,
      assetBytes: bytes,
      captions: manifest.scenes.reduce(
        (sum, entry) => sum + entry.captions.length,
        0,
      ),
      narrationMs: manifest.scenes.reduce(
        (sum, entry) => sum + (entry.audioDurationMs ?? 0),
        0,
      ),
      frames: manifest.durationInFrames,
      durationSec: manifest.durationInFrames / manifest.format.fps,
      deadlines: narratedRenderDeadlines(manifest.durationInFrames),
      renderSubmitted: false,
    });
    if (!acceptedDuration) process.exitCode = 1;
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
    log("benchmark.long.failed", {
      reason:
        "Check preceding events, fixture identity, test database and media readiness.",
    });
    process.exitCode = 1;
  })
  .finally(() => {
    process.removeListener("SIGINT", abort);
    process.removeListener("SIGTERM", abort);
  });
