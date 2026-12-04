import assert from "node:assert/strict";
import { lstat, realpath, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  BrandPresetSchema,
  type NarrationSettings,
  CreativeBriefSchema,
  StoryboardSchema,
} from "@framepilot/schemas";
import {
  BrandPresetRepository,
  BrandRenderQueue,
  WorkflowService,
  createPool,
  leaseFor,
  migrate,
} from "@framepilot/storage";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { LocalAssetStore, inspectPcmWav } from "@framepilot/media";
import { productionHandlers } from "./production.ts";
import { checkedSpeech, checkedCaption } from "./artifact-cache.ts";
import presetInput from "../../../examples/brand-preset.json" with { type: "json" };
import boardInput from "../../../examples/storyboard.json" with { type: "json" };
import briefInput from "../../../examples/creative-brief.json" with { type: "json" };
import {
  brandAttemptPaths,
  brandRenderHandler,
  cleanBrandAttempt,
} from "./brand-publication.ts";
import { fingerprintExport, verifyBrandExport } from "./export-artifacts.ts";
import { runWorker } from "./worker.ts";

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
  const root = findWorkspaceRoot();
  const target = await realpath(process.env.FP038_TARGET ?? "");
  assert.equal(dirname(target), await realpath(resolve(root, "tmp")));
  assert.match(target.split("/").at(-1)!, /^fp038-slice3d2-[a-z0-9_]+$/);
  const data = resolve(target, "data");
  process.env.DATABASE_URL = "";
  process.env.FRAMEPILOT_DATA_DIR = data;
  process.env.FRAMEPILOT_RENDER_CONCURRENCY = "1";
  process.env.FRAMEPILOT_INFERENCE_CONCURRENCY = "1";
  process.env.OLLAMA_BASE_URL = "http://127.0.0.1:11434";
  process.env.OLLAMA_MODEL = "qwen3:4b";
  process.env.FRAMEPILOT_ALLOW_REMOTE_OLLAMA = "0";
  process.env.FRAMEPILOT_ALLOW_HOST_OLLAMA = "0";
  const config = loadRuntimeConfig();
  assert.equal(config.databaseUrl, undefined);
  assert.equal(config.dataDir, data);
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
    stage = "fixture-assets";
    await assert.rejects(lstat(data), { code: "ENOENT" });
    const service = new WorkflowService(pool);
    const brand = new BrandRenderQueue(pool);
    const presets = new BrandPresetRepository(pool);
    const signal = new AbortController().signal;
    const handler = brandRenderHandler(brand, () => ({ ...config, root }));
    const mediaHandler = productionHandlers(service)["prepare-brand-media"];
    assert(mediaHandler);
    const preset = BrandPresetSchema.parse({
      ...presetInput,
      captions: {
        background: "#7233B0",
        foreground: "#F7D65A",
        font: "serif",
        size: "large",
      },
    });
    const binding = await presets.create(preset);
    const cases = [
      ["landscape-burned-in", "burned-in", 1920, 1080],
      ["portrait-sidecar", "sidecar", 1080, 1920],
    ] as const;
    const results: Record<string, unknown> = {};
    const exports: NonNullable<
      Awaited<ReturnType<BrandRenderQueue["getExport"]>>>
    >[] = [];
    let totalFrames = 0;
    for (const [name, captionMode, width, height] of cases) {
      stage = "approved-fixture";
      const format = { width, height, fps: 30 };
      const settings: NarrationSettings = {
        voiceId: captionMode === "burned-in" ? "af_sarah" : "af_heart",
        speed: captionMode === "burned-in" ? 1 : 1.15,
      };
      const brief = CreativeBriefSchema.parse({ ...briefInput, format });
      const board = StoryboardSchema.parse({
        ...boardInput,
        format,
        scenes: boardInput.scenes.slice(0, 2),
      });
      const { projectId, revisionId } = await service.create(
        "Real brand media fixture " + name,
        brief,
        { ...preset.theme, id: brief.themeId },
      );
      await service.submit(revisionId, "generate-storyboard", 1);
      const generation = await service.queue.claim({
        workerId: "fixture-generation",
        projectId,
        kinds: ["generate-storyboard"],
        workflowOnly: true,
      });
      assert(generation);
      await service.queue.complete(
        leaseFor(generation),
        service.generationCompletion(
          generation,
          board,
          { model: "fixture", promptVersion: "fixture" },
          { fixture: true },
        ),
      );
      const appliedBrand = await service.applyBrandPreset(
        revisionId,
        2,
        preset.theme.id,
        preset.revision,
      );
      const approved = await service.approve(
        revisionId,
        appliedBrand.editVersion,
      );
      assert.deepEqual(await service.getBrandPreset(revisionId), binding);
      const options = {
        workerId: "fixture-brand-worker",
        projectId,
        workflowOnly: true,
        once: true,
        signal,
      };
      stage = "actual-narration";
      const media = await service.submit(
        revisionId,
        "prepare-brand-media",
        1,
        settings,
      );
      await runWorker(
        service.queue,
        { "prepare-brand-media": mediaHandler },
        options,
      );
      const prepared = await service.queue.get(media.jobId);
      assert.equal(prepared?.status, "completed");
      assert.equal(prepared?.attempt, 1);
      const snapshot = await service.getPreparedBrand(revisionId);
      assert(snapshot);
      assert.deepEqual(snapshot.plan.preset, preset);
      const content = snapshot.plan.content;
      assert.deepEqual(
        content.scenes.map((entry) => entry.scene),
        approved.revision.storyboard!.scenes,
      );
      assert.equal(content.scenes.length, 2);
      assert.equal(content.assets.length, 2);
      assert.deepEqual(content.format, format);
      assert.equal(
        snapshot.plan.durationInFrames,
        content.durationInFrames + 120,
      );
      const state = await service.get(revisionId);
      assert.equal(state.manifestId, null);
      assert.equal(state.exportId, null);
      assert.equal(state.preparedScenes, 2);
      assert.deepEqual(state.narrationSettings, settings);
      const store = await LocalAssetStore.create(data);
      const audio = [];
      for (const entry of content.scenes) {
        stage = "actual-checkpoints";
        const checkpoint = await service.mediaRecord(
          revisionId,
          entry.scene.id,
        );
        assert(checkpoint);
        const source = await checkedSpeech(
          checkpoint.speech,
          entry.scene,
          brief.language,
          "kokoro-onnx-v1.0",
          settings.voiceId,
          settings.speed,
          store,
        );
        assert(source);
        const captions = checkedCaption(
          checkpoint.captions,
          source,
          "whisper-cpp-base.en",
        );
        assert(captions);
        assert.deepEqual(captions.cues, entry.captions);
        assert.equal(entry.audioAssetId, source.asset.id);
        assert.equal(entry.audioDurationMs, source.asset.durationMs);
        const loaded = await store.read(source.asset.id);
        const pcm = inspectPcmWav(loaded.bytes);
        assert(pcm.peak > 0 && pcm.sampleRate === 24000);
        audio.push({
          sceneId: entry.scene.id,
          asset: source.asset,
          pcm,
          cues: captions.cues,
        });
      }
      stage = "actual-worker-render";
      const job = await brand.submit(content.id, snapshot.sha256, captionMode);
      await runWorker(brand.queue, { "render-brand": handler }, options);
      const completed = await brand.queue.get(job.id);
      assert.equal(completed?.status, "completed");
      assert.equal(completed?.attempt, 1);
      stage = "actual-publication";
      const record = await brand.getExport(job.id);
      assert(record);
      const paths = brandAttemptPaths(data, record.id);
      await assert.rejects(lstat(paths.pending), { code: "ENOENT" });
      assert.deepEqual(
        await fingerprintExport(paths.target),
        record.metadata.files,
      );
      const verified = await verifyBrandExport(
        paths.target,
        snapshot.plan,
        snapshot.sha256,
        captionMode,
        config,
        signal,
      );
      assert.deepEqual(verified, record.metadata);
      assert.equal(verified.video.frames, snapshot.plan.durationInFrames);
      const reconnect = createPool(url.toString());
      try {
        assert.deepEqual(
          await new BrandRenderQueue(reconnect).getExport(job.id),
          record,
        );
        assert.deepEqual(
          await new WorkflowService(reconnect).getPreparedBrand(revisionId),
          snapshot,
        );
      } finally {
        await reconnect.end();
      }
      exports.push(record);
      totalFrames += verified.video.frames;
      results[name] = {
        record,
        settings,
        audio,
        mediaJobId: media.jobId,
        revisionId,
      };
    }
    stage = "file-reconciliation";
    // Age only this disposable database's attempts to avoid a 60s sleep.
    await pool.query(
      "UPDATE brand_render_attempts SET retired_at=clock_timestamp()-interval '61 seconds'",
    );
    assert.equal(
      (
        await brand.reconcile((id, published) =>
          cleanBrandAttempt(data, id, published),
        )
      ).cleaned,
      2,
    );
    const names = await readdir(resolve(data, "brand-exports"));
    assert.equal(names.length, 2);
    assert(names.every((name) => !name.startsWith(".")));
    for (const entry of exports) {
      assert.deepEqual(
        await fingerprintExport(brandAttemptPaths(data, entry.id).target),
        entry.metadata.files,
      );
      assert.deepEqual(await brand.getExport(entry.jobId), entry);
    }
    assert.equal(
      (
        await brand.reconcile((id, published) =>
          cleanBrandAttempt(data, id, published),
        )
      ).cleaned,
      0,
    );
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
        actualWorkerRouting: true,
        actualPublication: true,
        actualNarration: true,
        actualCaptionAlignment: true,
        preparedScenes: 4,
        reconnectVerified: true,
        actualFileCleanupVerified: true,
        publishedFilesPreserved: true,
        publishedExports: 2,
        verifiedFrames: totalFrames,
        results,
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
  const sourceLocation = /brand-real-media-smoke\.ts:(\d{1,5}):(\d{1,4})/;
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
