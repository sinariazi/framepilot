import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  BrandPresetSchema,
  BrandRenderPlanSchema,
  resolveBrandTiming,
  CreativeBriefSchema,
  StoryboardSchema,
  ThemeSchema,
  VideoManifestSchema,
  applyBrandPresetToDraft,
} from "@framepilot/schemas";
import fixture from "../../../examples/brand-preset.json" with { type: "json" };
import briefInput from "../../../examples/creative-brief.json" with { type: "json" };
import boardInput from "../../../examples/storyboard.json" with { type: "json" };
import themeInput from "../../../examples/theme.json" with { type: "json" };
import videoInput from "../../../examples/video-fixture-props.json" with { type: "json" };
import {
  BrandPresetRepository,
  BrandRenderQueue,
  brandJobInput,
  checkedBrandMetadata,
  FrozenBrandPlanRepository,
  artifactHash,
  repositories,
  WorkflowService,
  createPool,
  leaseFor,
  migrate,
} from "./index.ts";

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
        ? Array.from({ length: 16 }, (_, i) => i + 1)
        : [13, 14, 15, 16],
    );
    stage = "migration-repeat";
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
    stage = "preset-history";
    const repo = new BrandPresetRepository(pool);
    const svc = new WorkflowService(pool);
    const preset = BrandPresetSchema.parse(fixture);
    const id = preset.theme.id;
    const first = await repo.create(preset);
    const second = await repo.append(
      {
        ...preset,
        revision: 2,
        theme: { ...preset.theme, background: "#EEEEEE" },
        character: "person",
      },
      1,
    );
    const brief = CreativeBriefSchema.parse(briefInput);
    const board = StoryboardSchema.parse(boardInput);
    const theme = ThemeSchema.parse(themeInput);
    stage = "workflow-create";
    const { projectId, revisionId } = await svc.create(
      "Brand binding fixture",
      brief,
      theme,
    );
    assert.equal(await svc.getBrandPreset(revisionId), undefined);
    await assert.rejects(svc.applyBrandPreset(revisionId, 1, id, 1));
    await svc.submit(revisionId, "generate-storyboard", 1);
    const claim = (kind: "generate-storyboard" | "regenerate-scene") =>
      svc.queue.claim({
        workerId: "brand-binding-smoke",
        projectId,
        kinds: [kind],
        workflowOnly: true,
      });
    stage = "generation-claim";
    const generation = await claim("generate-storyboard");
    assert.ok(generation);
    await svc.queue.complete(
      leaseFor(generation),
      svc.generationCompletion(
        generation,
        board,
        { model: "fixture", promptVersion: "fixture" },
        { fixture: true },
      ),
    );
    stage = "generation-complete";
    const initial = await svc.get(revisionId);
    assert.equal(initial.editVersion, 2);
    await assert.rejects(svc.applyBrandPreset(revisionId, 2, id, 3));
    const request = {
      expectedVersion: 2,
      sceneId: board.scenes[0]!.id,
      instructions: "Change visual",
    };
    stage = "pending-proposal";
    const pending = await svc.submitSceneProposal(revisionId, request, 1);
    await assert.rejects(svc.applyBrandPreset(revisionId, 2, id, 1));
    const proposal = await claim("regenerate-scene");
    assert.ok(proposal);
    assert.equal(proposal.id, pending.jobId);
    await svc.queue.complete(
      leaseFor(proposal),
      svc.sceneProposalCompletion(proposal, {
        original: board.scenes[0]!,
        proposed: { ...board.scenes[0]!, narration: "Reviewed narration." },
        model: "fixture",
        promptVersion: "fixture",
        attempts: 1,
      }),
    );
    await assert.rejects(svc.applyBrandPreset(revisionId, 2, id, 1));
    await svc.decideSceneProposal(pending.jobId, "reject");
    stage = "initial-binding";
    const selected = await svc.applyBrandPreset(revisionId, 2, id, 1);
    const expected = applyBrandPresetToDraft(initial.revision, preset);
    assert.deepEqual(selected.binding, first);
    assert.deepEqual(selected.revision, expected.revision);
    assert.equal(selected.editVersion, 3);
    const appliedState = await svc.get(revisionId);
    assert.deepEqual(appliedState.revision, expected.revision);
    assert.deepEqual(appliedState.theme, preset.theme);
    assert.deepEqual(appliedState.provenance, initial.provenance);
    assert.deepEqual(await svc.getBrandPreset(revisionId), first);
    assert.deepEqual(await repo.latest(id), second);
    await assert.rejects(svc.applyBrandPreset(revisionId, 2, id, 2));

    // Deliberate last-step failure proves rollback of the draft, theme and binding.
    stage = "binding-rollback";
    await pool.query(`
      CREATE FUNCTION fail_brand_fixture() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'fixture failure' USING ERRCODE='23514'; END; $$;
      CREATE TRIGGER fail_brand_fixture BEFORE INSERT ON revision_brand_presets
      FOR EACH ROW EXECUTE FUNCTION fail_brand_fixture();
    `);
    await assert.rejects(svc.applyBrandPreset(revisionId, 3, id, 2), {
      code: "23514",
    });
    await pool.query(`
      DROP TRIGGER fail_brand_fixture ON revision_brand_presets;
      DROP FUNCTION fail_brand_fixture();
    `);
    assert.deepEqual(await svc.get(revisionId), appliedState);
    assert.deepEqual(await svc.getBrandPreset(revisionId), first);
    stage = "binding-concurrency";
    const contenders = await Promise.allSettled([
      svc.applyBrandPreset(revisionId, 3, id, 2),
      svc.applyBrandPreset(revisionId, 3, id, 2),
    ]);
    assert.equal(
      contenders.filter((entry) => entry.status === "fulfilled").length,
      1,
    );
    const changed = await svc.get(revisionId);
    assert.equal(changed.editVersion, 4);
    assert.deepEqual(changed.theme, second.preset.theme);
    assert.deepEqual(await svc.getBrandPreset(revisionId), second);
    await assert.rejects(
      pool.query("UPDATE workflow_runs SET theme=$2 WHERE revision_id=$1", [
        revisionId,
        JSON.stringify(theme),
      ]),
      { code: "23514" },
    );
    await assert.rejects(
      svc.lifecycle.editDraft(projectId, revisionId, 4, brief, board),
      { code: "23514" },
    );
    assert.deepEqual(await svc.get(revisionId), changed);
    stage = "approve";
    const approved = await svc.approve(revisionId, 4);
    assert.equal(approved.revision.status, "approved");
    await assert.rejects(svc.applyBrandPreset(revisionId, 5, id, 1));
    await assert.rejects(
      pool.query("DELETE FROM revision_brand_presets WHERE revision_id=$1", [
        revisionId,
      ]),
      { code: "23514" },
    );
    await assert.rejects(
      pool.query(
        "UPDATE revision_brand_presets SET version=1 WHERE revision_id=$1",
        [revisionId],
      ),
      { code: "23514" },
    );
    stage = "binding-truncate";
    // Migration 015 adds a referencing table. PostgreSQL rejects a
    // single-table TRUNCATE before firing the immutability trigger.
    await assert.rejects(pool.query("TRUNCATE revision_brand_presets"), {
      code: "0A000",
    });
    // Include the complete FK dependency set to exercise the trigger itself.
    await assert.rejects(
      pool.query("TRUNCATE revision_brand_presets, frozen_brand_plans"),
      { code: "23514", message: "Snapshot is immutable" },
    );
    assert.deepEqual(await svc.getBrandPreset(revisionId), second);
    await assert.rejects(svc.submit(revisionId, "prepare-media"), /renderer/);
    const manifest = VideoManifestSchema.parse({
      ...videoInput.manifest,
      projectId,
      revisionId,
    });
    await assert.rejects(svc.lifecycle.freeze(manifest), /renderer/);
    await assert.rejects(svc.lifecycle.forkDraft(projectId, revisionId));
    await assert.rejects(
      svc.fork(revisionId, { ...second.preset.theme, name: "Override" }),
    );
    stage = "fork";
    const fork = await svc.fork(revisionId);
    assert.deepEqual(await svc.getBrandPreset(fork.revisionId), second);
    const inherited = await svc.get(fork.revisionId);
    assert.deepEqual(inherited.theme, second.preset.theme);
    assert.deepEqual(
      inherited.revision.storyboard,
      approved.revision.storyboard,
    );
    assert.equal(inherited.editVersion, 1);
    await svc.applyBrandPreset(fork.revisionId, 1, id, 1);
    assert.deepEqual(await svc.getBrandPreset(fork.revisionId), first);
    assert.deepEqual(await svc.getBrandPreset(revisionId), second);
    assert.deepEqual(
      (await svc.lifecycle.getRevision(revisionId)).revision,
      approved.revision,
    );
    assert.equal(
      (await pool.query("SELECT count(*)::int AS n FROM frozen_manifests"))
        .rows[0]?.n,
      0,
    );
    assert.equal(
      (await pool.query("SELECT count(*)::int AS n FROM workflow_scene_media"))
        .rows[0]?.n,
      0,
    );
    stage = "plan-construction";
    const frozenRepo = new FrozenBrandPlanRepository(pool);
    const approvedBoard = approved.revision.storyboard!;
    const content = VideoManifestSchema.parse({
      ...videoInput.manifest,
      id: "brand-frozen-fixture",
      projectId,
      revisionId,
      title: approvedBoard.title,
      theme: second.preset.theme,
      format: approvedBoard.format,
      durationInFrames: approvedBoard.scenes.length * 90,
      assets: [],
      scenes: approvedBoard.scenes.map((scene, index) => ({
        scene,
        startFrame: index * 90,
        durationInFrames: 90,
        assetIds: [],
        captions: [],
        transition: { type: "cut" },
      })),
    });
    const makePlan = (selected = second.preset) =>
      BrandRenderPlanSchema.parse({
        schemaVersion: 1,
        kind: "brand-render-plan",
        content,
        preset: selected,
        ...resolveBrandTiming(content, selected),
      });
    const plan = makePlan();
    stage = "invalid-plan-guards";
    assert.equal(await frozenRepo.get(plan.content.id), undefined);
    await assert.rejects(
      frozenRepo.freeze({
        ...plan,
        content: { ...content, revisionId: fork.revisionId },
      }),
    );
    await assert.rejects(
      frozenRepo.freeze(makePlan({ ...second.preset, revision: 1 })),
      /preset binding/,
    );
    await assert.rejects(
      frozenRepo.freeze({
        ...plan,
        content: { ...content, title: "Different" },
      }),
      /approved storyboard/,
    );
    const asset = {
      schemaVersion: 1 as const,
      id: "fixture-audio",
      kind: "audio" as const,
      mimeType: "audio/wav" as const,
      durationMs: 1000,
      sha256: "a".repeat(64),
      sizeBytes: 48044,
      createdAt: "2026-12-04T10:00:00.000Z",
      provenance: { source: "built-in" as const },
    };
    stage = "audio-plan-construction";
    const withAudio = BrandRenderPlanSchema.parse({
      ...plan,
      content: {
        ...content,
        assets: [asset],
        scenes: content.scenes.map((entry) => ({
          ...entry,
          audioAssetId: asset.id,
          audioDurationMs: 1000,
        })),
      },
    });
    stage = "missing-asset";
    await assert.rejects(frozenRepo.freeze(withAudio), /asset metadata/);
    stage = "register-asset";
    await repositories(pool).assets.create(asset);
    const alteredAsset = {
      ...withAudio,
      content: { ...withAudio.content, assets: [{ ...asset, sizeBytes: 1 }] },
    };
    stage = "altered-asset";
    await assert.rejects(frozenRepo.freeze(alteredAsset), /asset metadata/);
    stage = "concurrent-freeze";
    const [saved, repeated] = await Promise.all([
      frozenRepo.freeze(withAudio),
      frozenRepo.freeze(withAudio),
    ]);
    stage = "idempotent-readback";
    assert.deepEqual(saved, repeated);
    assert.deepEqual(await frozenRepo.get(content.id), saved);
    assert.equal(saved.sha256, artifactHash(saved.plan));
    stage = "conflicting-id";
    await assert.rejects(frozenRepo.freeze(plan), /different content/);
    stage = "preset-append";
    await repo.append({ ...second.preset, revision: 3, character: "guide" }, 2);
    assert.deepEqual(await frozenRepo.get(content.id), saved);
    stage = "reconnect";
    const reconnect = createPool(url.toString());
    try {
      assert.deepEqual(
        await new FrozenBrandPlanRepository(reconnect).get(content.id),
        saved,
      );
    } finally {
      await reconnect.end();
    }
    stage = "immutable-guards";
    await assert.rejects(
      pool.query("UPDATE frozen_brand_plans SET sha256=sha256"),
      { code: "23514" },
    );
    await assert.rejects(pool.query("DELETE FROM frozen_brand_plans"), {
      code: "23514",
    });
    await assert.rejects(pool.query("TRUNCATE frozen_brand_plans"), {
      code: "23514",
    });
    stage = "populated-binding-truncate";
    await assert.rejects(pool.query("TRUNCATE revision_brand_presets"), {
      code: "0A000",
    });
    await assert.rejects(
      pool.query("TRUNCATE revision_brand_presets, frozen_brand_plans"),
      { code: "23514", message: "Snapshot is immutable" },
    );
    assert.deepEqual(await frozenRepo.get(content.id), saved);
    assert.deepEqual(await svc.getBrandPreset(revisionId), second);
    stage = "direct-forgery";
    await assert.rejects(
      pool.query(
        "INSERT INTO frozen_brand_plans(id,project_id,revision_id,preset_id,version,plan,sha256) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [
          "direct-forgery",
          projectId,
          revisionId,
          id,
          1,
          JSON.stringify({
            ...plan,
            preset: first.preset,
            content: { ...content, id: "direct-forgery" },
          }),
          "0".repeat(64),
        ],
      ),
      { code: "23514" },
    );
    stage = "legacy-barrier";
    await assert.rejects(
      pool.query(
        "INSERT INTO frozen_manifests(id,project_id,revision_id,manifest,sha256) VALUES ($1,$2,$3,$4,$5)",
        [
          content.id,
          projectId,
          revisionId,
          JSON.stringify(content),
          "0".repeat(64),
        ],
      ),
      { code: "23514" },
    );
    assert.equal(await svc.lifecycle.getFrozen(content.id), undefined);
    await assert.rejects(svc.submit(revisionId, "prepare-media"), /renderer/);
    stage = "brand-queue-submit";
    const brand = new BrandRenderQueue(pool);
    const q = brand.queue;
    const jobInput = brandJobInput(saved.plan, saved.sha256, "sidecar");
    await assert.rejects(brand.submit(content.id, "0".repeat(64), "sidecar"));
    await assert.rejects(
      q.enqueue({ ...jobInput, brandPlanSha256: "0".repeat(64) }),
      { code: "23514" },
    );
    await assert.rejects(
      q.enqueue({ ...jobInput, revisionId: fork.revisionId }),
      { code: "23514" },
    );
    await assert.rejects(svc.submit(revisionId, "render-brand"));
    const submitted = await brand.submit(content.id, saved.sha256, "sidecar");
    await assert.rejects(
      brand.submit(content.id, saved.sha256, "burned-in"),
      { code: "23505" },
    );
    const options = {
      workerId: "brand-worker",
      kinds: ["render-brand"] as const,
      workflowOnly: true,
      projectId,
    };
    stage = "brand-claim";
    assert.equal(await q.claim({ ...options, kinds: ["render"] }), undefined);
    const active = await q.claim(options);
    assert(active);
    assert.equal(active.id, submitted.id);
    assert.deepEqual(active.input, jobInput);
    assert.deepEqual(await brand.snapshot(active), saved);
    assert.equal(await q.claim(options), undefined);
    const attempt = randomUUID();
    await brand.register(active, attempt);
    await assert.rejects(brand.register(active, randomUUID()), {
      code: "23505",
    });
    const lease = leaseFor(active);
    const metadata = checkedBrandMetadata(
      {
        schemaVersion: 1,
        brandPlanSha256: saved.sha256,
        captionMode: "sidecar",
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
          ...saved.plan.content.format,
          frames: saved.plan.durationInFrames,
          durationSec:
            saved.plan.durationInFrames / saved.plan.content.format.fps,
          audioCodec: "aac",
          audioSampleRate: 48000,
          audioChannels: 2,
          audioDurationSec:
            saved.plan.durationInFrames / saved.plan.content.format.fps,
          containerDurationSec:
            saved.plan.durationInFrames / saved.plan.content.format.fps,
        },
        renderElapsedMs: 100,
        decodedPeakDbfs: -20,
      },
      saved.plan,
      jobInput,
    );
    stage = "brand-metadata-guards";
    const { "video.mp4": removedVideo, ...missingFile } = metadata.files;
    assert(removedVideo);
    for (const invalid of [
      { ...metadata, brandPlanSha256: "0".repeat(64) },
      { ...metadata, manifestSha256: saved.sha256 },
      { ...metadata, files: missingFile },
      { ...metadata, video: { ...metadata.video, frames: 1 } },
      { ...metadata, decodedPeakDbfs: -60 },
    ])
      assert.throws(() => checkedBrandMetadata(invalid, saved.plan, jobInput));
    stage = "brand-completion-rollback";
    await assert.rejects(q.complete(lease), { code: "23514" });
    assert.equal((await q.get(active.id))?.status, "running");
    await assert.rejects(
      q.complete(lease, async (client, completed) => {
        await brand.recordExport(client, active, completed, attempt, {
          ...metadata,
          captionMode: "burned-in",
        });
      }),
      /binding mismatch/,
    );
    await assert.rejects(
      q.complete(lease, async (client, completed) => {
        await brand.recordExport(client, active, completed, attempt, metadata);
        throw new Error("Forced publication rollback");
      }),
      /Forced publication rollback/,
    );
    assert.equal(await brand.getExport(active.id), undefined);
    assert.equal((await q.get(active.id))?.status, "running");
    stage = "brand-retry";
    await q.fail(lease, "HANDLER_FAILED", true);
    await assert.rejects(q.complete(lease));
    await assert.rejects(brand.register(active, randomUUID()));
    await pool.query(
      "UPDATE jobs SET available_at=clock_timestamp() WHERE id=$1",
      [active.id],
    );
    const retry = await q.claim(options);
    assert(retry);
    assert.equal(retry.id, active.id);
    assert.equal(retry.attempt, 2);
    const secondAttempt = randomUUID();
    await brand.register(retry, secondAttempt);
    await assert.rejects(
      q.complete(leaseFor(retry), async (client, completed) => {
        await brand.recordExport(client, retry, completed, attempt, metadata);
      }),
      /attempt binding failed/,
    );
    stage = "brand-publish";
    await q.complete(leaseFor(retry), async (client, completed) => {
      await brand.recordExport(
        client,
        retry,
        completed,
        secondAttempt,
        metadata,
      );
    });
    const published = await brand.getExport(retry.id);
    assert.deepEqual(published, {
      id: secondAttempt,
      jobId: retry.id,
      relativePath: "brand-exports/" + secondAttempt + "/video.mp4",
      metadata,
    });
    await assert.rejects(
      pool.query("UPDATE brand_exports SET metadata=metadata"),
      { code: "23514" },
    );
    await assert.rejects(pool.query("DELETE FROM brand_exports"), {
      code: "23514",
    });
    await assert.rejects(pool.query("TRUNCATE brand_exports"), {
      code: "23514",
    });
    stage = "brand-cancel";
    const cancelled = await brand.submit(content.id, saved.sha256, "burned-in");
    const running = await q.claim(options);
    assert(running);
    assert.equal(running.id, cancelled.id);
    const cancelledAttempt = randomUUID();
    await brand.register(running, cancelledAttempt);
    await q.requestCancel(running.id);
    await assert.rejects(
      q.complete(leaseFor(running), async (client, completed) => {
        await brand.recordExport(
          client,
          running,
          completed,
          cancelledAttempt,
          metadata,
        );
      }),
    );
    assert.equal(
      (await q.acknowledgeCancellation(leaseFor(running)))?.status,
      "cancelled",
    );
    assert.equal(await brand.getExport(running.id), undefined);
    stage = "brand-expired-lease";
    const expired = await brand.submit(content.id, saved.sha256, "sidecar");
    const firstLease = await q.claim(options);
    assert(firstLease);
    assert.equal(firstLease.id, expired.id);
    const expiredAttempt = randomUUID();
    await brand.register(firstLease, expiredAttempt);
    await pool.query(
      "UPDATE jobs SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
      [firstLease.id],
    );
    const reclaimed = await q.claim(options);
    assert(reclaimed);
    assert.equal(reclaimed.id, expired.id);
    assert.equal(reclaimed.attempt, 2);
    await assert.rejects(q.complete(leaseFor(firstLease)));
    await assert.rejects(brand.register(firstLease, randomUUID()));
    await q.requestCancel(reclaimed.id);
    await q.acknowledgeCancellation(leaseFor(reclaimed));
    assert.equal(await brand.getExport(expired.id), undefined);
    stage = "brand-reconciliation";
    // Age only fixture attempt records, never production state. Verify
    // cleanup decisions without actually creating fake media files.
    await pool.query(
      "UPDATE brand_render_attempts SET retired_at=clock_timestamp()-interval '61 seconds'",
    );
    const removed = new Map<string, boolean>();
    const cleaned = await brand.reconcile(async (id, published) => {
      removed.set(id, published);
    });
    assert.equal(cleaned.cleaned, 4);
    assert.deepEqual(
      removed,
      new Map([
        [attempt, false],
        [secondAttempt, true],
        [cancelledAttempt, false],
        [expiredAttempt, false],
      ]),
    );
    assert.equal(
      (
        await brand.reconcile(async () => {
          throw new Error("Repeated cleanup");
        })
      ).cleaned,
      0,
    );
    assert.deepEqual(await brand.getExport(retry.id), published);
    assert.equal(
      (
        await svc.renderAttempts.reconcile(async () => {
          throw new Error("Legacy cleanup observed branded attempt");
        })
      ).cleaned,
      0,
    );
    stage = "result";
    console.log(
      JSON.stringify({
        status: "verified",
        mode,
        applied,
        repeatMigration: [],
        immutableBrandPlan: true,
        brandQueueBinding: true,
        duplicateActiveRejected: true,
        legacyClaimExcluded: true,
        leaseRegistrationVerified: true,
        nakedCompletionRejected: true,
        publicationRollbackVerified: true,
        staleAttemptRejected: true,
        expiredLeaseReclaimed: true,
        retryPublicationVerified: true,
        cancellationFenced: true,
        immutableExportVerified: true,
        reconciliationVerified: true,
        legacyCleanupIsolated: true,
        bindingForeignKeyTruncateBlocked: true,
        bindingCombinedTruncateBlocked: true,
        reconnectReadback: true,
        idempotentConcurrentFreeze: true,
        exactPresetAndApprovedContent: true,
        missingOrDifferentAssetRejected: true,
        changedPlanIdConflict: true,
        newerPresetDoesNotChangeSnapshot: true,
        directForgedBindingRejected: true,
        legacyRoutingBlocked: true,
        exactHistoricalVersion: true,
        activeAndPendingGuards: true,
        optimisticConcurrency: true,
        atomicRollback: true,
        themeDriftRejected: true,
        approvedBindingImmutable: true,
        exactForkInheritance: true,
        forkIsolation: true,
        prematureMediaBlocked: true,
        noLegacyMediaOrFrozenWrites: true,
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
  // Extract only the numeric location in our own test source. Never print
  // exception messages, stack contents, SQL text, URLs or assertion values.
  const location =
    error instanceof Error
      ? /brand-queue-smoke\.ts:(\d{1,5}):(\d{1,4})/.exec(error.stack ?? "")
      : null;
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
