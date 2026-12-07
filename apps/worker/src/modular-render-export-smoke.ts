import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  lstat,
  writeFile,
} from "node:fs/promises";
import { resolve } from "node:path";
import { DOCUMENTARY_PACING_PROFILE } from "@framepilot/ai";
import { LocalAssetStore } from "@framepilot/media";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  CreativeBriefSchema,
  StoryboardSchema,
  VideoManifestSchema,
  MODULAR_DOCUMENTARY_ENGINE,
} from "@framepilot/schemas";
import {
  createPool,
  leaseFor,
  manifestHash,
  migrate,
  repositories,
  testDatabaseUrl,
  WorkflowService,
} from "@framepilot/storage";
import {
  attemptPaths,
  fingerprintExport,
  verifyExport,
} from "./export-artifacts.ts";
import {
  modularRenderProvenance,
  workflowRenderMode,
} from "./modular-render-route.ts";
import { productionHandlers } from "./production.ts";
import { runWorker } from "./worker.ts";

const sourceRun = "45e9f0f6-3aa5-412c-a8ef-c02468267978";
const sourceHash =
  "4fc3610f4e12f4393a19d02486c33bd32dc6aac0c1499fc6fd14fd020acdd0a2";
const hash = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

async function main() {
  const raw = process.env.FRAMEPILOT_MODULAR_EXPORT_TEST_DATABASE_URL;
  assert(raw, "Explicit disposable database required.");
  const url = new URL(raw);
  assert.equal(url.hostname, "127.0.0.1");
  assert(Number(url.port) > 1024 && Number(url.port) !== 5433);
  const pool = createPool(testDatabaseUrl(raw));
  try {
    const db = await pool.query<{ name: string; existing: string | null }>(
      "SELECT current_database() AS name,to_regclass('public.framepilot_migrations')::text AS existing",
    );
    assert.equal(db.rows[0]?.name, "framepilot_test");
    assert.equal(db.rows[0]?.existing, null);
    assert.deepEqual(
      await migrate(pool),
      Array.from({ length: 18 }, (_, i) => i + 1),
    );
    const root = findWorkspaceRoot();
    const source = resolve(root, "data", "cli", sourceRun);
    const bytes = await readFile(
      resolve(source, "audio-manifests", sourceHash + ".json"),
    );
    assert.equal(hash(bytes), sourceHash);
    const old = VideoManifestSchema.parse(JSON.parse(bytes.toString("utf8")));
    assert.equal(old.durationInFrames, 982);
    assert.equal(old.scenes.length, 64);
    const priorStore = await LocalAssetStore.create(
      resolve(source, "fixture-assets"),
    );
    await mkdir(resolve(root, "tmp"), { recursive: true, mode: 0o700 });
    const target = await mkdtemp(resolve(root, "tmp", "fp059-modular-export-"));
    const data = resolve(target, "data");
    process.env.DATABASE_URL = "";
    process.env.FRAMEPILOT_DATA_DIR = data;
    process.env.OLLAMA_BASE_URL = "http://127.0.0.1:1";
    process.env.OLLAMA_MODEL = "qwen3:4b";
    process.env.FRAMEPILOT_ALLOW_REMOTE_OLLAMA = "0";
    process.env.FRAMEPILOT_ALLOW_HOST_OLLAMA = "0";
    process.env.AI_GATEWAY_API_KEY = "";
    process.env.FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY = "1";
    process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION = "0";
    process.env.FRAMEPILOT_RENDER_CONCURRENCY = "1";
    const config = loadRuntimeConfig();
    assert.equal(config.databaseUrl, undefined);
    const store = await LocalAssetStore.create(data);
    const assets = [];
    const ids = new Map<string, string>();
    for (const asset of old.assets) {
      assert.equal(asset.kind, "audio");
      if (asset.kind !== "audio") throw Error("Unexpected fixture asset");
      const loaded = await priorStore.read(asset.id);
      assert.deepEqual(loaded.asset, asset);
      assert.equal(hash(loaded.bytes), asset.sha256);
      const copied = await store.put(loaded.bytes, {
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: asset.durationMs,
        provenance: { source: "generated", provider: "modular-export-fixture" },
      });
      ids.set(asset.id, copied.id);
      assets.push(copied);
    }
    const svc = new WorkflowService(pool);
    const brief = CreativeBriefSchema.parse({
      schemaVersion: 1,
      topic: "Synthetic modular export fixture",
      audience: "Test",
      tone: "educational",
      language: "en",
      targetDurationSec: 900,
      format: old.format,
      themeId: old.theme.id,
    });
    const { projectId, revisionId } = await svc.create(
      "Modular export qualification",
      brief,
      old.theme,
    );
    const board = StoryboardSchema.parse({
      schemaVersion: 1,
      title: old.title,
      format: old.format,
      themeId: old.theme.id,
      scenes: old.scenes.map((entry) => entry.scene),
    });
    const manifest = VideoManifestSchema.parse({
      ...old,
      id: randomUUID(),
      projectId,
      revisionId,
      assets,
      scenes: old.scenes.map((entry) => ({
        ...entry,
        audioAssetId: ids.get(entry.audioAssetId!),
      })),
    });
    const claim = async (kind: "generate-storyboard" | "prepare-media") => {
      const job = await svc.queue.claim({
        workerId: randomUUID(),
        projectId,
        kinds: [kind],
        workflowOnly: true,
        leaseMs: 120000,
      });
      assert(job);
      return job;
    };
    // Test-only injection of the previously qualified synthetic storyboard and
    // audio through existing publication contracts. No generation or speech AI.
    await svc.submit(revisionId, "generate-storyboard", 1);
    const generation = await claim("generate-storyboard");
    const result = {
      policy: MODULAR_DOCUMENTARY_ENGINE,
      promptVersion: modularRenderProvenance,
      documentary: { pacingProfile: DOCUMENTARY_PACING_PROFILE },
      fixture: true,
    };
    await svc.queue.complete(
      leaseFor(generation),
      svc.generationCompletion(
        generation,
        board,
        { model: "synthetic-fixture", promptVersion: modularRenderProvenance },
        result,
      ),
    );
    const draft = await svc.get(revisionId);
    await assert.rejects(svc.submit(revisionId, "render"));
    await svc.approve(revisionId, draft.editVersion);
    await svc.submit(revisionId, "prepare-media", 1);
    const media = await claim("prepare-media");
    for (const entry of manifest.scenes) {
      const asset = assets.find((item) => item.id === entry.audioAssetId)!;
      await svc.checkpoint(
        media,
        entry.scene.id,
        { fixture: true, audioAssetId: asset.id },
        { fixture: true, cues: entry.captions },
        asset,
      );
    }
    await svc.queue.complete(
      leaseFor(media),
      svc.mediaCompletion(media, manifest),
    );
    const frozen = await svc.lifecycle.getFrozen(manifest.id);
    assert(frozen);
    assert.equal(frozen.sha256, manifestHash(manifest));
    assert.deepEqual(frozen.manifest, manifest);
    const state = await svc.get(revisionId);
    assert.equal(
      workflowRenderMode(
        {
          promptVersion: state.provenance.promptVersion,
          generationResult: state.generationResult,
        },
        manifest,
      ),
      "modular",
    );
    await assert.rejects(
      svc.submit(revisionId, "render", 1, undefined, "wrong-snapshot"),
    );
    const submitted = await svc.submit(
      revisionId,
      "render",
      1,
      undefined,
      manifest.id,
    );
    assert.equal((await svc.get(revisionId)).exportId, null);
    const handler = productionHandlers(svc).render;
    assert(handler);
    await runWorker(
      svc.queue,
      { render: handler },
      {
        workerId: randomUUID(),
        projectId,
        workflowOnly: true,
        once: true,
        signal: AbortSignal.timeout(600000),
      },
    );
    const job = await svc.queue.get(submitted.jobId);
    assert.equal(job?.status, "completed", job?.errorCode);
    const final = await svc.get(revisionId);
    assert(final.exportId);
    assert.equal(final.manifestId, manifest.id);
    const exported = await repositories(pool).exports.get(final.exportId);
    assert.equal(exported?.manifestSha256, frozen.sha256);
    const metadata = await svc.renderAttempts.metadata(final.exportId);
    assert(metadata);
    const paths = attemptPaths(root, data, final.exportId);
    assert.deepEqual(await fingerprintExport(paths.target), metadata.files);
    assert.equal(metadata.video.frames, 982);
    assert.equal(metadata.video.audioSampleRate, 24000);
    assert.equal(metadata.video.audioChannels, 1);
    await assert.rejects(lstat(paths.directory), { code: "ENOENT" });
    await assert.rejects(lstat(paths.pending), { code: "ENOENT" });
    const approved = JSON.parse(
      await readFile(resolve(paths.target, "approval.json"), "utf8"),
    );
    assert.equal(approved.method, "approved-modular-workflow-snapshot");
    assert.equal(approved.episodeManifestSha256.length, 8);
    assert.equal(approved.episodeVideoSha256.length, 8);
    assert.equal(approved.samples, 785600);
    const copied = resolve(target, "tamper-fixture");
    await cp(paths.target, copied, {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
    await writeFile(
      resolve(copied, "approval.json"),
      JSON.stringify({ ...approved, samples: approved.samples + 1 }),
    );
    await assert.rejects(
      verifyExport(
        copied,
        manifest,
        frozen.sha256,
        config,
        new AbortController().signal,
        "modular",
      ),
      /Modular export approval mismatch/,
    );
    assert.deepEqual(await fingerprintExport(paths.target), metadata.files);
    assert.deepEqual(await svc.lifecycle.getFrozen(manifest.id), frozen);
    assert.equal(
      hash(
        await readFile(
          resolve(source, "audio-manifests", sourceHash + ".json"),
        ),
      ),
      sourceHash,
    );
    console.log(
      JSON.stringify(
        {
          status: "verified",
          exportId: final.exportId,
          output: paths.target,
          frozenManifestSha256: frozen.sha256,
          scenes: 64,
          episodes: 8,
          frames: 982,
          samples: 785600,
          realWorkerLoop: true,
          atomicExport: true,
          tamperedReceiptRejected: true,
          externalAiRequests: 0,
          syntheticAudio: true,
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
  console.error(error);
  process.exitCode = 1;
});
