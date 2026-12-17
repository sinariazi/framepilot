import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { cp, lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { LocalAssetStore, inspectPcmWav } from "@framepilot/media";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  CreativeBriefSchema, StoryboardSchema, VideoManifestSchema,
  masteredRenderSupervisionMs, bindChoreography, resolveCaptionAnchors,
} from "@framepilot/schemas";
import {
  createPool, leaseFor, manifestHash, migrate, repositories, testDatabaseUrl, WorkflowService,
} from "@framepilot/storage";
import { checkedAudioMastering } from "../../cli/src/audio-mastering.ts";
import { videoCaptions } from "../../cli/src/narrated-render.ts";
import { attemptPaths, fingerprintExport, verifyExport } from "./export-artifacts.ts";
import { productionHandlers } from "./production.ts";
import { runWorker } from "./worker.ts";

const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const serial = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

// Isolated engineering acceptance: real retained speech and measured
// captions, test-only generation/media checkpoints, real standard render
// queue, supervised renderer, mastering, verification and atomic DB export.
// Never connects to the configured production database.
async function main() {
  const [reviewArg, targetArg, ...extra] = process.argv.slice(2);
  assert(reviewArg && targetArg && !extra.length, "Provide retained review and fresh private target.");
  const root = findWorkspaceRoot();
  const tmp = await realpath(resolve(root, "tmp"));
  const review = await realpath(reviewArg);
  const target = await realpath(targetArg);
  assert.equal(dirname(review), tmp);
  assert.equal(dirname(target), tmp);
  assert.match(target.split("/").at(-1)!, /^production-line-worker-[A-Za-z0-9_-]+$/);
  assert.equal((await lstat(target)).mode & 0o077, 0);
  const raw = process.env.FRAMEPILOT_MASTERED_EXPORT_TEST_DATABASE_URL;
  assert(raw, "Explicit disposable database required.");
  const url = new URL(raw);
  assert.equal(url.hostname, "127.0.0.1");
  assert(Number(url.port) > 1024 && ![5432,5433].includes(Number(url.port)));
  const pool = createPool(testDatabaseUrl(raw));
  try {
    const db = await pool.query<{ name: string; existing: string | null }>(
      "SELECT current_database() AS name,to_regclass('public.framepilot_migrations')::text AS existing",
    );
    assert.equal(db.rows[0]?.name, "framepilot_test");
    assert.equal(db.rows[0]?.existing, null);
    assert.deepEqual(await migrate(pool), Array.from({ length: 27 }, (_, i) => i + 1));
    const data = resolve(target, "data");
    process.env.DATABASE_URL = "";
    process.env.FRAMEPILOT_DATA_DIR = data;
    process.env.OLLAMA_BASE_URL = "http://127.0.0.1:1";
    process.env.OLLAMA_MODEL = "qwen3:4b";
    process.env.FRAMEPILOT_ALLOW_REMOTE_OLLAMA = "0";
    process.env.FRAMEPILOT_ALLOW_HOST_OLLAMA = "0";
    process.env.AI_GATEWAY_API_KEY = "";
    process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION = "0";
    process.env.FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY = "0";
    process.env.FRAMEPILOT_RENDER_CONCURRENCY = "1";
    const config = loadRuntimeConfig();
    assert.equal(config.databaseUrl, undefined);
    assert.equal(config.dataDir, data);

    const receipt = JSON.parse(await readFile(resolve(review, "review-source.json"), "utf8"));
    const props = await readFile(resolve(review, "render-props.json"));
    assert.equal(receipt.scope, "private-retained-production-line-review");
    assert.equal(receipt.propsSha256, digest(props));
    assert.equal(receipt.editorialApproval, false);
    assert.equal(receipt.publicationAllowed, false);
    const original = VideoManifestSchema.parse(JSON.parse(props.toString("utf8")).manifest);
    const selected = original.scenes[0]!;
    const evidence = receipt.scenes[0];
    assert.equal(selected.scene.id, evidence.sceneId);
    assert.equal(selected.scene.id, "authored-05");
    assert.equal(selected.durationInFrames, 628);
    assert.equal(selected.audioAssetId, evidence.audioAssetId);
    const asset = original.assets.find(item => item.id === selected.audioAssetId);
    assert(asset?.kind === "audio");
    const wavPath = resolve(review, "public", "narration", asset.id + ".wav");
    const bytes = await readFile(wavPath);
    assert.equal(digest(bytes), asset.sha256);
    assert.equal(digest(bytes), evidence.audioSha256);
    assert.equal(bytes.length, asset.sizeBytes);
    const pcm = inspectPcmWav(bytes);
    assert.equal(pcm.sampleRate, 24000);
    assert.equal(pcm.durationMs, asset.durationMs);
    assert(pcm.peak > 0);
    const store = await LocalAssetStore.create(data);
    const dir = resolve(store.root, asset.id);
    await mkdir(dir, { mode: 0o700 });
    await writeFile(resolve(dir, "asset.json"), serial(asset), { flag: "wx", mode: 0o600 });
    await writeFile(resolve(dir, "content.wav"), bytes, { flag: "wx", mode: 0o600 });
    assert.deepEqual(await store.read(asset.id), { asset, bytes });

    const svc = new WorkflowService(pool);
    const brief = CreativeBriefSchema.parse({
      schemaVersion: 1, topic: "Message queues", audience: "Qualification fixture",
      tone: "educational", language: "en", targetDurationSec: Math.round(selected.scene.estimatedDurationSec),
      format: original.format, themeId: original.theme.id,
    });
    const created = await svc.create("Private mastered export qualification", brief, original.theme);
    const board = StoryboardSchema.parse({
      schemaVersion: 1, title: original.title, format: original.format,
      themeId: original.theme.id, scenes: [selected.scene],
    });
    // The source binding contains the original revision identity. It must
    // fail if copied into a new revision, even with identical speech.
    const { choreography: retainedMotion, ...unbound } = selected;
    assert(retainedMotion?.origin === "creator");
    assert.equal(retainedMotion.continuity, undefined);
    assert(selected.scene.type === "diagram" && selected.scene.authoredMotion);
    const input = {
      ...original, ...created, id: randomUUID(), durationInFrames: selected.durationInFrames,
      scenes: [{ ...selected, startFrame: 0 }], assets: [asset],
    };
    assert(!VideoManifestSchema.safeParse(input).success, "Stale original choreography must be rejected.");
    const base = VideoManifestSchema.parse({
      ...input, scenes: [{ ...unbound, startFrame: 0 }],
    });
    const manifest = bindChoreography(base, selected.scene.id,
      { cues: resolveCaptionAnchors(selected.captions, selected.scene.authoredMotion.anchors) },
      { origin: "creator" });
    const rebound = manifest.scenes[0]!.choreography;
    assert(rebound);
    assert.equal(rebound.source.revisionId, created.revisionId);
    assert.deepEqual(rebound.source, { ...retainedMotion.source, revisionId: created.revisionId });
    assert.deepEqual(rebound.cues, retainedMotion.cues);
    assert.deepEqual(rebound.objectAnimation, retainedMotion.objectAnimation);
    assert.deepEqual(manifest.scenes[0]!.scene, selected.scene);
    assert.deepEqual(manifest.scenes[0]!.captions, selected.captions);
    console.log("PASS: stale revision binding rejected; canonical recompile preserves exact measured motion.");
    const claim = async (kind: "generate-storyboard" | "prepare-media") => {
      const job = await svc.queue.claim({ workerId: randomUUID(), projectId: created.projectId,
        kinds: [kind], workflowOnly: true, leaseMs: 120000 });
      assert(job);
      return job;
    };
    await svc.submit(created.revisionId, "generate-storyboard", 1);
    const generation = await claim("generate-storyboard");
    await svc.queue.complete(leaseFor(generation), svc.generationCompletion(
      generation, board, { model: "retained-fixture", promptVersion: "mastered-export-smoke-v1" },
      { fixture: true, sourceRevisionId: receipt.sourceRevisionId },
    ));
    const draft = await svc.get(created.revisionId);
    await assert.rejects(svc.submit(created.revisionId, "render"));
    await svc.approve(created.revisionId, draft.editVersion);
    await svc.submit(created.revisionId, "prepare-media", 1);
    const media = await claim("prepare-media");
    // Fixture metadata only. Real speech bytes and actual compiled captions
    // are verified above. No new ASR/TTS or inference.
    await svc.checkpoint(media, selected.scene.id,
      { fixture: true, audioAssetId: asset.id, sha256: asset.sha256 },
      { fixture: true, cues: selected.captions }, asset);
    await svc.queue.complete(leaseFor(media), svc.mediaCompletion(media, manifest));
    const frozen = await svc.lifecycle.getFrozen(manifest.id);
    assert(frozen);
    assert.equal(frozen.sha256, manifestHash(manifest));
    await assert.rejects(svc.submit(created.revisionId, "render", 1, undefined, "wrong-snapshot"));
    const submitted = await svc.submit(created.revisionId, "render", 1, undefined, manifest.id);
    const handler = productionHandlers(svc).render;
    assert(handler);
    await runWorker(svc.queue, { render: handler }, {
      workerId: randomUUID(), projectId: created.projectId, workflowOnly: true, once: true,
      signal: AbortSignal.timeout(masteredRenderSupervisionMs(manifest.durationInFrames) + 120000),
    });
    const job = await svc.queue.get(submitted.jobId);
    assert.equal(job?.status, "completed", job?.errorCode);
    const final = await svc.get(created.revisionId);
    assert(final.exportId);
    assert.equal(final.manifestId, manifest.id);
    const record = await repositories(pool).exports.get(final.exportId);
    assert.equal(record?.manifestSha256, frozen.sha256);
    const metadata = await svc.renderAttempts.metadata(final.exportId);
    assert(metadata);
    const paths = attemptPaths(root, data, final.exportId);
    assert.deepEqual(await fingerprintExport(paths.target), metadata.files);
    assert.equal(metadata.video.frames, manifest.durationInFrames);
    assert.equal(metadata.video.audioSampleRate, 48000);
    await assert.rejects(lstat(paths.directory), { code: "ENOENT" });
    await assert.rejects(lstat(paths.pending), { code: "ENOENT" });
    const approvalPath = resolve(paths.target, "approval.json");
    const approval = JSON.parse(await readFile(approvalPath, "utf8"));
    const mastering = checkedAudioMastering(approval.audioMastering, manifest, metadata.files["video.mp4"]!.sha256);
    const captions = videoCaptions(manifest);
    assert.equal(await readFile(resolve(paths.target, "captions.srt"), "utf8"), captions.srt);
    assert.equal(await readFile(resolve(paths.target, "captions.vtt"), "utf8"), captions.vtt);

    // Tamper only a private copy. Each malformed artifact must be rejected
    // even when picture/audio are otherwise valid.
    const tamper = resolve(target, "tamper-fixture");
    await cp(paths.target, tamper, { recursive: true, errorOnExist: true, force: false });
    const tamperApproval = resolve(tamper, "approval.json");
    const verify = () => verifyExport(tamper, manifest, frozen.sha256, config,
      new AbortController().signal, "standard", true);
    const { audioMastering: _discarded, ...withoutMaster } = approval;
    assert(_discarded);
    await writeFile(tamperApproval, serial(withoutMaster));
    await assert.rejects(verify, /Missing audio mastering receipt/);
    await writeFile(tamperApproval, serial({ ...approval, audioMastering: { ...mastering, videoSha256: "0".repeat(64) } }));
    await assert.rejects(verify, /Audio mastering policy, timeline or artifact binding mismatch/);
    await writeFile(tamperApproval, serial(approval));
    const subtitle = resolve(tamper, "captions.srt");
    await writeFile(subtitle, captions.srt + "\nchanged\n");
    await assert.rejects(verify, /Standard mastered subtitle artifact mismatch/);
    assert.deepEqual(await fingerprintExport(paths.target), metadata.files);
    assert.deepEqual(await svc.lifecycle.getFrozen(manifest.id), frozen);
    assert.equal(digest(await readFile(wavPath)), asset.sha256);
    assert.equal(digest(await readFile(resolve(review, "render-props.json"))), receipt.propsSha256);
    const report = {
      status: "verified", mode: "standard", realWorkerLoop: true, atomicExport: true,
      frozenManifestSha256: frozen.sha256, exportId: final.exportId, output: paths.target,
      frames: manifest.durationInFrames, audioMastering: mastering,
      staleChoreographyRejected: true, measuredMotionPreserved: true,
      missingReceiptRejected: true, mismatchedReceiptRejected: true, modifiedSubtitlesRejected: true,
      newInference: 0, productionChanges: false, editorialApproval: false, publicationAllowed: false,
      scope: "disposable-db-fixture-with-retained-media",
    };
    await writeFile(resolve(target, "worker-mastering-report.json"), serial(report), { flag: "wx", mode: 0o600 });
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await pool.end();
  }
}
main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
