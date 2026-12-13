import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { artifactHash } from "./cache.ts";
import type { AutomaticNarrationPreparation } from "./automatic-private-export.ts";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  AssetSchema,
  CreativeBriefSchema,
  StoryboardSchema,
  ThemeSchema,
  VideoManifestSchema,
  type JobInput,
  type Storyboard,
} from "@framepilot/schemas";
import {
  createPool,
  testDatabaseUrl,
  migrate,
  WorkflowService,
  leaseFor,
} from "./index.ts";

// Database transition test only: no LLM, speech, rendered files, or real export.
// All fixture metadata is written only to framepilot_test.
async function main() {
  const url = loadRuntimeConfig().databaseUrl;
  if (!url) throw Error("DATABASE_URL missing");
  const pool = createPool(testDatabaseUrl(url));
  const service = new WorkflowService(pool);
  try {
    assert.equal(
      (await pool.query("SELECT current_database() AS name")).rows[0]?.name,
      "framepilot_test",
    );
    await migrate(pool);
    assert.equal(
      (
        await pool.query(
          "SELECT count(*) AS count FROM jobs WHERE queue_managed AND status='running'",
        )
      ).rows[0]?.count,
      "0",
    );
    const root = findWorkspaceRoot();
    const read = async (name: string) =>
      JSON.parse(
        await readFile(resolve(root, "examples", name), "utf8"),
      ) as unknown;
    const brief = CreativeBriefSchema.parse({
      ...CreativeBriefSchema.parse(await read("creative-brief.json")),
      visualSources: ["typography", "characters", "diagrams"],
    });
    const theme = ThemeSchema.parse(await read("theme.json"));
    const original = StoryboardSchema.parse(await read("storyboard.json"));
    const board = StoryboardSchema.parse({
      ...original,
      scenes: original.scenes
        .slice(0, 3)
        .map((scene) => ({ ...scene, estimatedDurationSec: 10 })),
    });
    async function create() {
      const result = await service.create(
        "TEST ONLY — automatic private export",
        brief,
        theme,
        true,
      );
      const state = await service.get(result.revisionId);
      assert.equal(state.automaticPrivateExport, true);
      assert.equal(state.generation?.status, "queued");
      assert.equal(state.generation?.maxAttempts, 1);
      assert.equal(state.media, null);
      return result;
    }
    async function claim(projectId: string, kind: JobInput["kind"]) {
      const job = await service.queue.claim({
        workerId: "automatic-private-export-smoke",
        projectId,
        kinds: [kind],
        workflowOnly: true,
      });
      assert(job, "Expected queued " + kind);
      assert.equal(job.input.kind, kind);
      assert.equal(
        "automaticPrivateExport" in job.input &&
          job.input.automaticPrivateExport,
        true,
      );
      return job;
    }
    async function generate(
      result: Awaited<ReturnType<typeof create>>,
      value: Storyboard,
      preparation?: AutomaticNarrationPreparation,
    ) {
      const job = await claim(result.projectId, "generate-storyboard");
      await service.queue.complete(
        leaseFor(job),
        service.generationCompletion(
          job,
          value,
          {
            model: "fixture-only",
            promptVersion: "fixture-only",
          },
          { fixture: true },
          preparation,
        ),
      );
      return service.get(result.revisionId);
    }
    async function media(
      result: Awaited<ReturnType<typeof create>>,
      audioDurationMs: number,
    ) {
      const job = await claim(result.projectId, "prepare-media");
      const frames = (audioDurationMs * 30) / 1000;
      const assets = board.scenes.map(() =>
        AssetSchema.parse({
          schemaVersion: 1,
          id: randomUUID(),
          kind: "audio",
          mimeType: "audio/wav",
          durationMs: audioDurationMs,
          sizeBytes: 1000,
          sha256: "a".repeat(64),
          createdAt: new Date().toISOString(),
          provenance: { source: "generated", provider: "test-fixture" },
        }),
      );
      const manifest = VideoManifestSchema.parse({
        schemaVersion: 1,
        id: randomUUID(),
        ...result,
        title: board.title,
        format: board.format,
        theme,
        componentVersion: "fixture-only",
        seed: 42,
        durationInFrames: frames * board.scenes.length,
        assets,
        scenes: board.scenes.map((scene, i) => ({
          scene,
          startFrame: i * frames,
          durationInFrames: frames,
          audioAssetId: assets[i]!.id,
          audioDurationMs,
          assetIds: [],
          captions: [
            {
              id: "cue",
              startMs: 0,
              endMs: audioDurationMs,
              text: scene.narration,
            },
          ],
          transition: { type: "cut" },
        })),
      });
      for (const [i, entry] of manifest.scenes.entries()) {
        await service.checkpoint(
          job,
          entry.scene.id,
          { fixture: true },
          { fixture: true },
          assets[i]!,
        );
      }
      await service.queue.complete(
        leaseFor(job),
        service.mediaCompletion(job, manifest),
      );
      return service.get(result.revisionId);
    }

    const good = await create();
    const generated = await generate(good, board);
    assert.equal(generated.revision.status, "approved");
    assert.equal(generated.editVersion, 3);
    assert.deepEqual(generated.revision.storyboard, board);
    assert.equal(generated.generation?.status, "completed");
    assert.equal(generated.media?.status, "queued");
    assert.equal(generated.render, null);
    await assert.rejects(service.submit(good.revisionId, "prepare-media"));
    const prepared = await media(good, 10000);
    assert.equal(prepared.media?.status, "completed");
    assert(prepared.manifestId);
    assert.equal(prepared.render?.status, "queued");
    assert(prepared.render);
    const render = await service.queue.get(prepared.render.id);
    assert(render?.input.kind === "render");
    assert.equal(render.input.manifestId, prepared.manifestId);
    await service.queue.cancelQueued(prepared.render.id);
    assert.equal((await service.get(good.revisionId)).exportId, null);

    const blocked = await create();
    const screened = await generate(blocked, original);
    assert.equal(screened.revision.status, "draft");
    assert.equal(screened.generation?.status, "completed");
    assert.equal(screened.media, null);
    assert.deepEqual(screened.revision.storyboard, original);

    const long = await create();
    await generate(long, board);
    const durationBlocked = await media(long, 15000);
    assert(durationBlocked.manifestId);
    assert.equal(durationBlocked.media?.status, "completed");
    assert.equal(durationBlocked.render, null);

    // Measured preapproval records are synthetic here; live Kokoro bytes
    // are qualified separately. Exercise the real publication transaction.
    function preparation(
      durationMs: number,
      withinTarget: boolean,
    ): AutomaticNarrationPreparation {
      const provider = "kokoro-onnx-v1.0",
        language = brief.language;
      const voiceId = "af_sarah",
        speed = 1,
        fingerprint = "b".repeat(64);
      return {
        finalFrames: Math.ceil(((durationMs * 3 + 500) * 30) / 1000),
        withinTarget,
        speech: board.scenes.map((scene) => ({
          fingerprint,
          key: artifactHash({
            version: 1,
            kind: "speech",
            sceneId: scene.id,
            narration: scene.narration,
            provider,
            language,
            voiceId,
            speed,
            fingerprint,
          }),
          record: {
            schemaVersion: 1,
            sceneId: scene.id,
            narrationHash: createHash("sha256")
              .update(scene.narration)
              .digest("hex"),
            provider,
            language,
            voiceId,
            speed,
            elapsedMs: 200,
            asset: {
              schemaVersion: 1,
              id: randomUUID(),
              kind: "audio",
              mimeType: "audio/wav",
              durationMs,
              sizeBytes: 1000,
              sha256: "a".repeat(64),
              createdAt: new Date().toISOString(),
              provenance: { source: "generated", provider },
            },
          },
        })),
      };
    }
    const measuredGood = await create();
    const acceptedAudio = preparation(10000, true);
    const measuredApproved = await generate(measuredGood, board, acceptedAudio);
    assert.equal(measuredApproved.revision.status, "approved");
    assert.equal(measuredApproved.media?.status, "queued");
    for (const entry of acceptedAudio.speech) {
      assert.deepEqual(
        await service.cached(measuredGood.projectId, "speech", entry.key),
        entry.record,
      );
      assert.equal(
        await service.matchesRegisteredAsset(entry.record.asset),
        true,
      );
    }
    await service.queue.cancelQueued(measuredApproved.media!.id);

    const measuredShort = await create();
    const retainedAudio = preparation(7000, false);
    const measuredStopped = await generate(measuredShort, board, retainedAudio);
    assert.equal(measuredStopped.revision.status, "draft");
    assert.deepEqual(measuredStopped.revision.storyboard, board);
    assert.equal(measuredStopped.generation?.status, "completed");
    assert.equal(measuredStopped.media, null);
    assert.equal(measuredStopped.render, null);
    for (const entry of retainedAudio.speech)
      assert.deepEqual(
        await service.cached(measuredShort.projectId, "speech", entry.key),
        entry.record,
      );

    const resumed = await create();
    await generate(resumed, board);
    const failedMedia = await claim(resumed.projectId, "prepare-media");
    const retainedScene = board.scenes[0]!;
    const retainedAsset = AssetSchema.parse({
      schemaVersion: 1,
      id: randomUUID(),
      kind: "audio",
      mimeType: "audio/wav",
      durationMs: 10000,
      sizeBytes: 1000,
      sha256: "a".repeat(64),
      createdAt: new Date().toISOString(),
      provenance: { source: "generated", provider: "test-fixture" },
    });
    await service.checkpoint(
      failedMedia,
      retainedScene.id,
      { fixture: "speech" },
      { fixture: "captions" },
      retainedAsset,
    );
    await service.queue.fail(leaseFor(failedMedia), "PERMANENT_FAILURE", false);
    const retainedCheckpoint = await service.mediaRecord(
      resumed.revisionId,
      retainedScene.id,
    );
    assert(retainedCheckpoint);
    const retry = await service.submit(resumed.revisionId, "prepare-media");
    assert.notEqual(retry.jobId, failedMedia.id);
    assert.equal((await service.queue.get(failedMedia.id))?.status, "failed");
    const retryJob = await service.queue.get(retry.jobId);
    assert(
      retryJob?.input.kind === "prepare-media" &&
        retryJob.input.automaticPrivateExport,
    );
    assert.equal(retryJob.maxAttempts, 1);
    assert.deepEqual(
      await service.mediaRecord(resumed.revisionId, retainedScene.id),
      retainedCheckpoint,
    );
    const resumedMedia = await media(resumed, 10000);
    assert.equal(resumedMedia.render?.status, "queued");
    assert(resumedMedia.render);
    await service.queue.cancelQueued(resumedMedia.render.id);

    const cancelled = await create();
    const job = await claim(cancelled.projectId, "generate-storyboard");
    await service.queue.requestCancel(job.id);
    await assert.rejects(
      service.queue.complete(
        leaseFor(job),
        service.generationCompletion(job, board, {}, { fixture: true }),
      ),
    );
    await service.queue.acknowledgeCancellation(leaseFor(job));
    const stopped = await service.get(cancelled.revisionId);
    assert.equal(stopped.generation?.status, "cancelled");
    assert.equal(stopped.media, null);
    assert.equal(stopped.revision.storyboard, undefined);
    console.log(
      JSON.stringify(
        {
          passed: true,
          testDatabase: "framepilot_test",
          generationToMedia: true,
          mediaToRender: true,
          qualityStop: true,
          durationStop: true,
          measuredPreapprovalCache: true,
          measuredPreapprovalHold: true,
          cancellationFence: true,
          duplicateStageRejected: true,
          automaticSameSettingsResume: true,
          newInferenceRequests: 0,
          renderedFiles: 0,
          productionChanges: false,
          fixtureOnly: true,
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
  console.error(
    error instanceof Error
      ? error.message
      : "Automatic production database test failed",
  );
  process.exitCode = 1;
});
