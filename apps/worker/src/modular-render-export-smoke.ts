import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  lstat,
  writeFile,
  realpath,
  readdir,
} from "node:fs/promises";
import { resolve } from "node:path";
import { DOCUMENTARY_PACING_PROFILE } from "@framepilot/ai";
import {
  LocalAssetStore,
  loadCaptionSource,
  validateCaptionRecord,
  inspectPcmWav,
} from "@framepilot/media";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  CreativeBriefSchema,
  StoryboardSchema,
  VideoManifestSchema,
  MODULAR_DOCUMENTARY_ENGINE,
  masteredRenderSupervisionMs,
  type Asset,
  type VideoManifest,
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
import { checkedAudioMastering } from "../../cli/src/audio-mastering.ts";
import { productionHandlers } from "./production.ts";
import { runWorker } from "./worker.ts";

const sourceRun = "45e9f0f6-3aa5-412c-a8ef-c02468267978";
const sourceHash =
  "4fc3610f4e12f4393a19d02486c33bd32dc6aac0c1499fc6fd14fd020acdd0a2";
const hash = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

async function main() {
  const args = process.argv.slice(2);
  assert(
    args.length === 0 || (args.length === 1 && args[0] === "--real-measured"),
    "Unexpected qualification mode.",
  );
  const real = args[0] === "--real-measured";
  const raw = process.env.FRAMEPILOT_MODULAR_EXPORT_TEST_DATABASE_URL;
  assert(raw, "Explicit disposable database required.");
  const url = new URL(raw);
  assert.equal(url.hostname, "127.0.0.1");
  assert(Number(url.port) > 1024 && ![5432, 5433].includes(Number(url.port)));
  const pool = createPool(testDatabaseUrl(raw));
  try {
    const db = await pool.query<{ name: string; existing: string | null }>(
      "SELECT current_database() AS name,to_regclass('public.framepilot_migrations')::text AS existing",
    );
    assert.equal(db.rows[0]?.name, "framepilot_test");
    assert.equal(db.rows[0]?.existing, null);
    assert.deepEqual(
      await migrate(pool),
      Array.from({ length: 28 }, (_, i) => i + 1),
    );
    const root = findWorkspaceRoot();
    const source = real
      ? resolve(root, "tmp", "fp059-full-preview-7CcqLrOQ")
      : resolve(root, "data", "cli", sourceRun);
    assert.equal(await realpath(source), source);
    const inputPath = real
      ? resolve(source, "measured-manifest.json")
      : resolve(source, "audio-manifests", sourceHash + ".json");
    const expectedHash = real
      ? "4908da5fc1781ce09d3e1d78fd1b97c86ee3bae01c74ea1fe9fc4b59a3d8025b"
      : sourceHash;
    const bytes = await readFile(inputPath);
    assert.equal(hash(bytes), expectedHash);
    const old = VideoManifestSchema.parse(JSON.parse(bytes.toString("utf8")));
    const expectedFrames = real ? 29323 : 982;
    assert.equal(old.durationInFrames, expectedFrames);
    assert.equal(old.scenes.length, 64);
    const priorStore = await LocalAssetStore.create(
      resolve(source, real ? "assets" : "fixture-assets"),
    );
    await mkdir(resolve(root, "tmp"), { recursive: true, mode: 0o700 });
    const requested = process.env.FRAMEPILOT_MODULAR_EXPORT_TARGET;
    const target = requested
      ? await realpath(requested)
      : await mkdtemp(resolve(root, "tmp", "fp059-modular-export-"));
    if (requested) {
      assert.equal(target, resolve(root, "tmp", target.split("/").at(-1)!));
      assert.match(
        target.split("/").at(-1)!,
        /^fp059-modular-export-[A-Za-z0-9_-]+$/,
      );
      assert.equal((await lstat(target)).mode & 0o077, 0);
      assert.equal((await readdir(target)).length, 0);
    }
    console.log("Qualification target: " + target);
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
    const assets: Asset[] = [];
    const ids = new Map<string, string>();
    for (const asset of old.assets) {
      assert.equal(asset.kind, "audio");
      if (asset.kind !== "audio") throw Error("Unexpected fixture asset");
      const loaded = await priorStore.read(asset.id);
      assert.deepEqual(loaded.asset, asset);
      assert.equal(hash(loaded.bytes), asset.sha256);
      if (real) {
        const pcm = inspectPcmWav(loaded.bytes);
        assert.equal(pcm.sampleRate, 24000);
        assert.equal(pcm.durationMs, asset.durationMs);
        assert(pcm.peak > 0);
        // Keep real measured asset IDs and metadata in this private fresh store.
        // Never register imported data in production from this qualification.
        await cp(
          resolve(source, "assets", "assets", asset.id),
          resolve(data, "assets", asset.id),
          { recursive: true, errorOnExist: true, force: false },
        );
        const verified = await store.read(asset.id);
        assert.deepEqual(verified.asset, asset);
        assert.equal(hash(verified.bytes), asset.sha256);
        ids.set(asset.id, asset.id);
        assets.push(asset);
        continue;
      }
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
      topic: real ? old.title : "Synthetic modular export fixture",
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
    const manifest: VideoManifest = VideoManifestSchema.parse({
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
    // Test-only injection of previously qualified storyboard and audio through
    // existing publication contracts. No generation or speech AI.
    await svc.submit(revisionId, "generate-storyboard", 1);
    const generation = await claim("generate-storyboard");
    const result = {
      policy: MODULAR_DOCUMENTARY_ENGINE,
      promptVersion: modularRenderProvenance,
      documentary: { pacingProfile: DOCUMENTARY_PACING_PROFILE },
      fixture: true,
      ...(real ? { measuredSourceSha256: expectedHash } : {}),
    };
    await svc.queue.complete(
      leaseFor(generation),
      svc.generationCompletion(
        generation,
        board,
        {
          model: real
            ? "private-reviewed-measured-fixture"
            : "synthetic-fixture",
          promptVersion: modularRenderProvenance,
        },
        result,
      ),
    );
    const draft = await svc.get(revisionId);
    await assert.rejects(svc.submit(revisionId, "render"));
    await svc.approve(revisionId, draft.editVersion);
    await svc.submit(revisionId, "prepare-media", 1);
    const media = await claim("prepare-media");
    for (const entry of manifest.scenes) {
      const asset: Asset | undefined = assets.find(
        (item) => item.id === entry.audioAssetId,
      );
      assert(asset?.kind === "audio", "Measured scene audio asset missing.");
      if (real) {
        const speech: unknown = JSON.parse(
          await readFile(
            resolve(source, entry.scene.id + "-speech.json"),
            "utf8",
          ),
        );
        const captions: unknown = JSON.parse(
          await readFile(
            resolve(source, entry.scene.id + "-captions.json"),
            "utf8",
          ),
        );
        const checked = await loadCaptionSource(
          entry.scene,
          speech,
          brief.language,
          store,
        );
        assert.deepEqual(checked.asset, asset);
        const validated = validateCaptionRecord(captions, checked);
        assert.deepEqual(validated.cues, entry.captions);
        await svc.checkpoint(media, entry.scene.id, speech, validated, asset);
      } else {
        await svc.checkpoint(
          media,
          entry.scene.id,
          { fixture: true, audioAssetId: asset.id },
          { fixture: true, cues: entry.captions },
          asset,
        );
      }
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
        signal: AbortSignal.timeout(
          real
            ? masteredRenderSupervisionMs(expectedFrames) + 120000
            : 600000,
        ),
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
    assert.equal(metadata.video.frames, expectedFrames);
    assert.equal(metadata.video.audioSampleRate, 48000);
    assert.equal(metadata.video.audioChannels, 1);
    await assert.rejects(lstat(paths.directory), { code: "ENOENT" });
    await assert.rejects(lstat(paths.pending), { code: "ENOENT" });
    const approved = JSON.parse(
      await readFile(resolve(paths.target, "approval.json"), "utf8"),
    );
    assert.equal(approved.method, "approved-modular-workflow-snapshot");
    assert.equal(approved.episodeManifestSha256.length, 8);
    assert.equal(approved.episodeVideoSha256.length, 8);
    assert.equal(approved.samples, expectedFrames * 800);
    const audioMastering = checkedAudioMastering(approved.audioMastering, manifest, metadata.files["video.mp4"]!.sha256);
    assert.equal(audioMastering.channels, 1);
    assert.equal(audioMastering.samples, expectedFrames * 1600);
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
    // Mandatory mastering evidence must also survive the modular path.
    // Only the private tamper copy is changed; the registered export stays immutable.
    const tamperApproval = resolve(copied, "approval.json");
    const verifyMastered = () => verifyExport(
      copied, manifest, frozen.sha256, config,
      new AbortController().signal, "modular", true,
    );
    const { audioMastering: removed, ...withoutMastering } = approved;
    assert(removed);
    await writeFile(tamperApproval, JSON.stringify(withoutMastering));
    await assert.rejects(verifyMastered, /Missing audio mastering receipt/);
    await writeFile(tamperApproval, JSON.stringify({
      ...approved,
      audioMastering: { ...audioMastering, videoSha256: "0".repeat(64) },
    }));
    await assert.rejects(verifyMastered, /Audio mastering policy, timeline or artifact binding mismatch/);
    await writeFile(tamperApproval, JSON.stringify(approved));
    const subtitlePath = resolve(copied, "captions.vtt");
    await writeFile(subtitlePath, (await readFile(subtitlePath, "utf8")) + "\nchanged\n");
    await assert.rejects(verifyMastered, /Modular subtitle artifact mismatch/);
    assert.deepEqual(await fingerprintExport(paths.target), metadata.files);
    assert.deepEqual(await svc.lifecycle.getFrozen(manifest.id), frozen);
    assert.equal(hash(await readFile(inputPath)), expectedHash);
    const report = {
      status: "verified",
      exportId: final.exportId,
      output: paths.target,
      frozenManifestSha256: frozen.sha256,
      scenes: 64,
      episodes: 8,
      frames: expectedFrames,
      samples: expectedFrames * 800,
      realWorkerLoop: true,
      atomicExport: true,
      tamperedReceiptRejected: true,
      missingMasteringReceiptRejected: true,
      mismatchedMasteringReceiptRejected: true,
      modifiedSubtitlesRejected: true,
      audioMastering,
      externalAiRequests: 0,
      syntheticAudio: !real,
      importedMeasuredSource: real,
      sourceManifestSha256: expectedHash,
      editorialReleaseApproved: false,
      productionChanges: false,
      publicationAllowed: false,
    };
    await writeFile(
      resolve(target, "publication-report.json"),
      JSON.stringify(report, null, 2) + "\n",
      { flag: "wx", mode: 0o600 },
    );
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await pool.end();
  }
}
main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
