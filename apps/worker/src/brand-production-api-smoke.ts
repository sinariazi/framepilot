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
import { createLocalApi } from "../../studio/lib/local-api.ts";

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
    const handler = createLocalApi(
      () => pool,
      () => {
        throw Error("Unexpected media access");
      },
    );
    async function call(path: string, status: number, body?: unknown) {
      const request = new Request(
        "http://127.0.0.1:3000/api/v1/" + path,
        body === undefined
          ? undefined
          : {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(body),
            },
      );
      const response = await handler(request, path.split("?")[0]!.split("/"));
      assert.equal(response.status, status);
      assert.equal(response.headers.get("cache-control"), "no-store");
      return response.json();
    }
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
    const path = "revisions/" + revisionId;
    const mediaRequest = {
      expectedPresetSha256: binding.sha256,
      narrationSettings: settings,
    };
    const preparePath = path + "/brand-media";
    const productionPath = path + "/brand-production";
    const renderPath = path + "/brand-render";
    stage = "draft-rejection";
    await call(preparePath, 409, mediaRequest);
    await call(productionPath, 409);
    await call("revisions/missing-fixture/brand-production", 404);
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
    await call(preparePath, 409, mediaRequest);
    const approved = await svc.approve(revisionId, bound.editVersion);
    const savedBoard = approved.revision.storyboard!;
    assert.equal(savedBoard.scenes[1]?.type, "stick-figure");
    assert.equal(await svc.getPreparedBrand(revisionId), undefined);
    assert.deepEqual(await call(productionPath, 200), {
      projectId,
      revisionId,
      prepared: null,
      render: null,
    });
    await call(preparePath, 409, {
      ...mediaRequest,
      expectedPresetSha256: "0".repeat(64),
    });
    await call(renderPath, 409, {
      brandPlanId: "not-prepared",
      brandPlanSha256: "0".repeat(64),
      captionMode: "sidecar",
    });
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
    const submitted = await call(preparePath, 202, mediaRequest);
    assert.equal(submitted.kind, "prepare-brand-media");
    assert.equal(submitted.revisionId, revisionId);
    await call(preparePath, 409, mediaRequest);
    await call(path + "/jobs", 409, { kind: "prepare-media" });
    await call(path + "/jobs", 400, { kind: "render-brand" });
    assert.equal(
      (await call("jobs/" + submitted.jobId, 200)).kind,
      "prepare-brand-media",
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
    await call("jobs/" + cancelled.id + "/cancel", 202, {});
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
    const retry = await call(preparePath, 202, {
      expectedPresetSha256: binding.sha256,
    });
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
    stage = "prepared-readback";
    const ready = await call(productionPath, 200);
    assert.deepEqual(ready.prepared, saved);
    assert.equal(ready.render, null);
    await call(preparePath, 409, mediaRequest);
    const brand = new BrandRenderQueue(pool);
    const request = {
      brandPlanId: content.id,
      brandPlanSha256: saved.sha256,
      captionMode: "sidecar",
    } as const;
    await call(renderPath, 409, {
      ...request,
      brandPlanSha256: "0".repeat(64),
    });
    const unrelated = await plans.freeze({
      ...plan,
      content: { ...content, id: randomUUID() },
    });
    await call(renderPath, 409, {
      ...request,
      brandPlanId: unrelated.plan.content.id,
      brandPlanSha256: unrelated.sha256,
    });
    const direct = await brand.submit(
      unrelated.plan.content.id,
      unrelated.sha256,
      "sidecar",
    );
    await call("jobs/" + direct.id, 404);
    await call("jobs/" + direct.id + "/cancel", 404, {});
    await q.requestCancel(direct.id);
    stage = "render-api";
    const submittedRender = await call(renderPath, 202, request);
    assert.equal(submittedRender.kind, "render-brand");
    await call(renderPath, 409, { ...request, captionMode: "burned-in" });
    const queued = await call(productionPath, 200);
    assert.equal(queued.render.job.id, submittedRender.jobId);
    assert.equal(queued.render.job.status, "queued");
    assert.deepEqual(queued.render.request, request);
    assert.equal(queued.render.exportId, null);
    assert.equal(
      (await call("jobs/" + submittedRender.jobId, 200)).kind,
      "render-brand",
    );
    await call("jobs/" + submittedRender.jobId + "/events", 200);
    await call("jobs/" + submittedRender.jobId + "/cancel", 200, {});
    await call("jobs/" + submittedRender.jobId + "/cancel", 409, {});
    assert.equal(
      (await call(productionPath, 200)).render.job.status,
      "cancelled",
    );
    stage = "render-completion";
    const second = await call(renderPath, 202, request);
    const active = await q.claim({
      workerId: "fixture-brand-render",
      projectId,
      kinds: ["render-brand"],
    });
    assert(active);
    assert.equal(active.id, second.jobId);
    assert.equal(
      (await call(productionPath, 200)).render.job.status,
      "running",
    );
    const attempt = randomUUID();
    await brand.register(active, attempt);
    const seconds = plan.durationInFrames / content.format.fps;
    // Synthetic registered metadata only, not a real media export.
    await q.complete(leaseFor(active), (client, completed) =>
      brand.recordExport(client, active, completed, attempt, {
        schemaVersion: 1,
        brandPlanSha256: saved.sha256,
        captionMode: request.captionMode,
        files: Object.fromEntries(
          [
            "approval.json",
            "captions.srt",
            "captions.vtt",
            "ffprobe.json",
            "manifest.json",
            "render-props.json",
            "verification.json",
            "video.mp4",
          ].map((name) => [name, { sizeBytes: 100, sha256: "a".repeat(64) }]),
        ),
        video: {
          codec: "h264",
          ...content.format,
          frames: plan.durationInFrames,
          durationSec: seconds,
          audioCodec: "aac",
          audioSampleRate: 48000,
          audioChannels: 2,
          audioDurationSec: seconds,
          containerDurationSec: seconds,
        },
        renderElapsedMs: 100,
        decodedPeakDbfs: -20,
      }),
    );
    const completed = await call(productionPath, 200);
    assert.equal(completed.render.job.status, "completed");
    assert.equal(completed.render.job.id, second.jobId);
    assert.equal(completed.render.exportId, attempt);
    assert.deepEqual(completed.prepared, saved);
    assert.equal((await call("jobs/" + second.jobId, 200)).status, "completed");
    await call("jobs/" + second.jobId + "/cancel", 409, {});
    await call(path + "/jobs", 409, { kind: "render" });
    await call("exports/" + attempt, 404);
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
        approvedApiSubmission: true,
        exactPresetDigestFenced: true,
        preparedPlanReadback: true,
        unrelatedFrozenPlanRejected: true,
        renderApiSubmission: true,
        duplicateRenderRejected: true,
        renderStatusAndCancellation: true,
        completedExportIdentity: true,
        legacyExportNamespaceIsolated: true,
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
  const sourceLocation = /brand-production-api-smoke\.ts:(\d{1,5}):(\d{1,4})/;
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
