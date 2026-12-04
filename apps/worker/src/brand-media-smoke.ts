import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  AssetSchema,
  BrandPresetSchema,
  CreativeBriefSchema,
  StoryboardSchema,
  ThemeSchema,
  type JobInput,
} from "@framepilot/schemas";
import {
  compileAudioTimeline,
  compileBrandRenderPlan,
} from "@framepilot/timeline";
import { brandCompositionInputs } from "@framepilot/video/brand-composition-contracts";
import { COMPONENT_VERSION } from "@framepilot/video/contracts";
import {
  BrandPresetRepository,
  BrandRenderQueue,
  FrozenBrandPlanRepository,
  WorkflowService,
  artifactHash,
  createPool,
  leaseFor,
  type QueueJob,
  migrate,
} from "@framepilot/storage";
import presetInput from "../../../examples/brand-preset.json" with { type: "json" };
import briefInput from "../../../examples/creative-brief.json" with { type: "json" };
import boardInput from "../../../examples/storyboard.json" with { type: "json" };
import themeInput from "../../../examples/theme.json" with { type: "json" };
import { productionHandlers } from "./production.ts";

let stage = "configuration";

async function main() {
  const role = process.env.FP038_TEST_ROLE ?? "";
  const mode = process.env.FP038_TEST_MODE;
  const url = new URL(process.env.FP038_DATABASE_URL ?? "");
  assert.match(role, /^fp038_[a-f0-9]{16}$/);
  assert.ok(mode === "fresh" || mode === "upgrade");
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.ok(Number(url.port) > 1024 && Number(url.port) !== 5433);
  assert.equal(url.username, role);
  assert.equal(url.pathname, "/" + role);
  assert.match(url.password, /^[a-f0-9]{48}$/);
  assert.equal(url.search + url.hash, "");
  const pool = createPool(url.toString());
  try {
    stage = "database-identity";
    const identity = await pool.query<{ name: string; role: string }>(
      "SELECT current_database() AS name,current_user AS role",
    );
    assert.deepEqual(identity.rows, [{ name: role, role }]);
    stage = "migrate";
    const applied = await migrate(pool);
    assert.deepEqual(
      applied,
      mode === "fresh"
        ? Array.from({ length: 17 }, (_, i) => i + 1)
        : [13, 14, 15, 16, 17],
    );
    assert.deepEqual(await migrate(pool), []);
    if (mode === "upgrade") {
      console.log(
        JSON.stringify({
          status: "verified",
          mode,
          applied,
          repeatMigration: [],
        }),
      );
      return;
    }
    const svc = new WorkflowService(pool);
    const q = svc.queue;
    const plans = new FrozenBrandPlanRepository(pool);
    const presets = new BrandPresetRepository(pool);
    const preset = BrandPresetSchema.parse(presetInput);
    const binding = await presets.create(preset);
    const brief = CreativeBriefSchema.parse(briefInput);
    const board = StoryboardSchema.parse({
      ...boardInput,
      scenes: boardInput.scenes.slice(0, 2),
    });
    const theme = ThemeSchema.parse(themeInput);
    const settings = { voiceId: "af_heart" as const, speed: 1.15 };
    const { projectId, revisionId } = await svc.create(
      "Branded media preparation fixture",
      brief,
      theme,
    );
    stage = "draft-rejection";
    await assert.rejects(svc.submit(revisionId, "prepare-brand-media"));
    await svc.submit(revisionId, "generate-storyboard", 1);
    const generation = await q.claim({
      workerId: "fixture-generation",
      projectId,
      kinds: ["generate-storyboard"],
      workflowOnly: true,
    });
    assert(generation);
    await q.complete(
      leaseFor(generation),
      svc.generationCompletion(
        generation,
        board,
        { model: "fixture", promptVersion: "fixture" },
        { fixture: true },
      ),
    );
    const bound = await svc.applyBrandPreset(revisionId, 2, preset.theme.id, 1);
    await assert.rejects(svc.submit(revisionId, "prepare-brand-media"));
    const approved = await svc.approve(revisionId, bound.editVersion);
    const savedBoard = approved.revision.storyboard!;
    assert.equal(savedBoard.scenes[1]?.type, "stick-figure");
    assert.equal(await svc.getPreparedBrand(revisionId), undefined);
    const handlers = productionHandlers(svc);
    assert.equal(handlers["prepare-brand-media"], handlers["prepare-media"]);
    assert.equal(typeof handlers["prepare-brand-media"], "function");
    stage = "submission";
    await assert.rejects(svc.submit(revisionId, "prepare-media"), /renderer/);
    await assert.rejects(svc.submit(revisionId, "render"));
    const input = {
      schemaVersion: 1,
      projectId,
      revisionId,
      kind: "prepare-brand-media",
      presetId: preset.theme.id,
      presetVersion: 1,
      presetSha256: binding.sha256,
      narrationSettings: settings,
    } as const satisfies JobInput;
    await assert.rejects(
      q.enqueue({ ...input, presetSha256: "0".repeat(64) }),
      { code: "23514" },
    );
    await assert.rejects(
      q.enqueue({
        schemaVersion: 1,
        projectId,
        revisionId,
        kind: "prepare-media",
      }),
      { code: "23514" },
    );
    await assert.rejects(
      pool.query(
        "INSERT INTO jobs(id,project_id,revision_id,kind,input,queue_managed) VALUES ($1,$2,$3,$4,$5,true)",
        [
          randomUUID(),
          projectId,
          revisionId,
          input.kind,
          JSON.stringify({
            ...input,
            narrationSettings: { ...settings, speed: 9 },
          }),
        ],
      ),
      { code: "23514" },
    );
    const submitted = await svc.submit(
      revisionId,
      "prepare-brand-media",
      3,
      settings,
    );
    await assert.rejects(svc.submit(revisionId, "prepare-brand-media"));
    assert.deepEqual((await q.get(submitted.jobId))?.input, input);
    const options = {
      workerId: "fixture-media",
      projectId,
      workflowOnly: true,
      kinds: ["prepare-brand-media"] as const,
    };
    assert.equal(
      await q.claim({ ...options, kinds: ["prepare-media"] }),
      undefined,
    );
    const cancelled = await q.claim(options);
    assert(cancelled);
    const records = savedBoard.scenes.map((scene, index) => {
      const asset = AssetSchema.parse({
        schemaVersion: 1,
        id: "brand-audio-" + index,
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: 2000 + index * 1000,
        sizeBytes: 96044 + index * 48000,
        sha256: String(index + 1).repeat(64),
        createdAt: "2026-12-04T10:00:00.000Z",
        provenance: { source: "built-in" },
      });
      assert(asset.kind === "audio");
      const narrationHash = createHash("sha256")
        .update(scene.narration)
        .digest("hex");
      const cues = [
        { id: "cue-1", startMs: 0, endMs: 1500, text: scene.narration },
      ];
      return {
        sceneId: scene.id,
        asset,
        cues,
        speech: {
          schemaVersion: 1,
          sceneId: scene.id,
          narrationHash,
          provider: "fixture",
          language: brief.language,
          ...settings,
          asset,
          elapsedMs: 10,
        },
        captions: {
          schemaVersion: 1,
          sceneId: scene.id,
          narrationHash,
          language: brief.language,
          audioAssetId: asset.id,
          audioSha256: asset.sha256,
          audioDurationMs: asset.durationMs,
          provider: "fixture",
          cues,
        },
      };
    });
    const content = compileAudioTimeline(
      savedBoard,
      preset.theme,
      records.map((record, index) => ({
        sceneId: record.sceneId,
        asset: record.asset,
        captions: record.cues,
        pauseAfterMs: index === records.length - 1 ? 0 : 250,
      })),
      {
        manifestId: randomUUID(),
        projectId,
        revisionId,
        componentVersion: COMPONENT_VERSION,
        seed: 42,
      },
    );
    const plan = compileBrandRenderPlan(content, preset);
    brandCompositionInputs(plan, "burned-in");
    brandCompositionInputs(plan, "sidecar");
    assert.equal(plan.durationInFrames, content.durationInFrames + 120);
    const checkpoint = async (job: QueueJob, index: number) => {
      const record = records[index]!;
      await svc.checkpoint(
        job,
        record.sceneId,
        record.speech,
        record.captions,
        record.asset,
      );
    };
    stage = "cancellation";
    await checkpoint(cancelled, 0);
    await q.requestCancel(cancelled.id);
    await assert.rejects(
      q.complete(
        leaseFor(cancelled),
        svc.brandMediaCompletion(cancelled, plan),
      ),
    );
    assert.equal(
      (await q.acknowledgeCancellation(leaseFor(cancelled)))?.status,
      "cancelled",
    );
    assert.equal(await plans.get(content.id), undefined);
    assert.equal(await svc.getPreparedBrand(revisionId), undefined);
    stage = "resubmit";
    const retry = await svc.submit(revisionId, "prepare-brand-media");
    assert.deepEqual((await q.get(retry.jobId))?.input, input);
    assert.equal(
      await svc.mediaRecord(revisionId, records[0]!.sceneId),
      undefined,
    );
    const running = await q.claim(options);
    assert(running);
    assert.equal(running.id, retry.jobId);
    await assert.rejects(checkpoint(cancelled, 0));
    assert.deepEqual(
      (await svc.context(running)).state.revision,
      approved.revision,
    );
    await presets.append({ ...preset, revision: 2, character: "person" }, 1);
    assert.deepEqual(await svc.getBrandPreset(revisionId), binding);
    stage = "missing-checkpoints";
    const complete = svc.brandMediaCompletion(running, plan);
    const lease = leaseFor(running);
    await assert.rejects(q.complete(lease), { code: "23514" });
    await assert.rejects(q.complete(lease, complete), /checkpoint/);
    assert.equal((await q.get(running.id))?.status, "running");
    assert.equal(await plans.get(content.id), undefined);
    for (let index = 0; index < records.length; index++)
      await checkpoint(running, index);
    stage = "mismatched-checkpoints";
    const record = records[0]!;
    await svc.checkpoint(
      running,
      record.sceneId,
      { ...record.speech, speed: 1 },
      record.captions,
      record.asset,
    );
    await assert.rejects(q.complete(lease, complete), /checkpoint differs/);
    await checkpoint(running, 0);
    await svc.checkpoint(
      running,
      record.sceneId,
      record.speech,
      { ...record.captions, audioSha256: "0".repeat(64) },
      record.asset,
    );
    await assert.rejects(q.complete(lease, complete), /checkpoint differs/);
    await checkpoint(running, 0);
    stage = "publication-rollback";
    await assert.rejects(
      q.complete(lease, async (client, completed) => {
        await complete(client, completed);
        throw new Error("Forced brand media publication rollback");
      }),
      /Forced brand media publication rollback/,
    );
    assert.equal((await q.get(running.id))?.status, "running");
    assert.equal(await plans.get(content.id), undefined);
    assert.equal(await svc.getPreparedBrand(revisionId), undefined);
    stage = "atomic-publication";
    await q.complete(lease, complete);
    const saved = await svc.getPreparedBrand(revisionId);
    assert(saved);
    assert.deepEqual(saved.plan, plan);
    assert.equal(saved.sha256, artifactHash(plan));
    assert.deepEqual(await plans.get(content.id), saved);
    const state = await svc.get(revisionId);
    assert.equal(state.media?.status, "completed");
    assert.equal(state.manifestId, null);
    assert.equal(state.exportId, null);
    assert.deepEqual(state.narrationSettings, settings);
    assert.equal(state.preparedScenes, records.length);
    await assert.rejects(svc.submit(revisionId, "prepare-brand-media"));
    await assert.rejects(svc.submit(revisionId, "render"));
    await assert.rejects(
      pool.query("UPDATE brand_media_results SET sha256=sha256"),
      { code: "23514" },
    );
    await assert.rejects(pool.query("DELETE FROM brand_media_results"), {
      code: "23514",
    });
    await assert.rejects(pool.query("TRUNCATE brand_media_results"), {
      code: "23514",
    });
    const reconnect = createPool(url.toString());
    try {
      assert.deepEqual(
        await new WorkflowService(reconnect).getPreparedBrand(revisionId),
        saved,
      );
    } finally {
      await reconnect.end();
    }
    stage = "brand-render-handoff";
    const render = await new BrandRenderQueue(pool).submit(
      content.id,
      saved.sha256,
      "sidecar",
    );
    assert.equal(render.input.kind, "render-brand");
    await q.requestCancel(render.id);
    assert.equal((await q.get(render.id))?.status, "cancelled");
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM jobs WHERE status IN ('queued','running')",
        )
      ).rows[0]?.n,
      0,
    );
    stage = "result";
    console.log(
      JSON.stringify({
        status: "verified",
        mode,
        applied,
        repeatMigration: [],
        approvedBindingRequired: true,
        explicitMediaJob: true,
        legacyClaimExcluded: true,
        productionHandlerRegistered: true,
        immutableSettingsRetained: true,
        cancellationFenced: true,
        staleCheckpointRejected: true,
        resubmissionClearsCheckpoints: true,
        missingCheckpointsRejected: true,
        mismatchedCheckpointsRejected: true,
        nakedCompletionRejected: true,
        publicationRollbackVerified: true,
        exactPresetPreserved: true,
        atomicBrandFreezeVerified: true,
        immutableResultVerified: true,
        reconnectVerified: true,
        brandRenderHandoffVerified: true,
        legacyRenderBlocked: true,
        preparedScenes: records.length,
        contentFrames: content.durationInFrames,
        brandFrames: plan.durationInFrames,
        inferencePerformed: false,
      }),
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
  const sourceLocation = /brand-media-smoke\.ts:(\d{1,5}):(\d{1,4})/;
  const location =
    error instanceof Error ? sourceLocation.exec(error.stack ?? "") : null;
  console.error(
    "FP038_DIAGNOSTIC " +
      JSON.stringify({
        stage,
        code: /^[A-Z0-9_]{1,20}$/.test(code) ? code : "UNKNOWN",
        line: location ? Number(location[1]) : null,
        column: location ? Number(location[2]) : null,
      }),
  );
  process.exitCode = 1;
});
