import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readFile,
  realpath,
  readdir,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  generateCaptionRecord,
  inspectPcmWav,
  KokoroSpeechProvider,
  KOKORO_ID,
  loadCaptionSource,
  LocalAssetStore,
  synthesizeScene,
  validateCaptionRecord,
  WhisperCaptionProvider,
} from "@framepilot/media";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  ScriptSchema,
  StoryboardSchema,
  ThemeSchema,
} from "@framepilot/schemas";
import {
  compileAudioTimeline,
  type VerifiedSceneAudio,
} from "@framepilot/timeline";
import { COMPONENT_VERSION } from "@framepilot/video/contracts";
import { selectNarratedRender } from "@framepilot/video/narrated-illustration-contracts";
import { partitionModularManifest } from "../../cli/src/modular-render.ts";
import { verifyCalibratedSpeech } from "./documentary-pacing.ts";
import { runSupervised } from "./process-supervisor.ts";
import { narratedRenderDeadlines } from "@framepilot/schemas";
import { verifyExport } from "./export-artifacts.ts";
import themeInput from "../../../examples/theme.json" with { type: "json" };
import editorial from "../../../examples/qualification/fp059-page-load-editorial.json" with { type: "json" };

const digest = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
const serial = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
async function main() {
  const [mode, ...extra] = process.argv.slice(2);
  assert(
    !extra.length && (mode === "--prepare" || mode === "--render"),
    "Expected prepare or render.",
  );
  const root = findWorkspaceRoot();
  const tmp = await realpath(resolve(root, "tmp"));
  const source = join(tmp, editorial.sourceEvidence);
  assert.equal(await realpath(source), source);
  const output = await realpath(
    process.env.FRAMEPILOT_FULL_PREVIEW_TARGET ?? "",
  );
  assert.equal(dirname(output), tmp);
  assert.match(basename(output), /^fp059-full-preview-[A-Za-z0-9_-]+$/);
  assert.equal((await lstat(output)).mode & 0o077, 0);
  const sourceManifest = await readFile(join(source, "SHA256SUMS"));
  const sourceManifestSha256 = digest(sourceManifest);
  assert.equal(sourceManifestSha256, process.env.FRAMEPILOT_FULL_SOURCE_SHA256);
  const members = new Map(
    sourceManifest
      .toString("utf8")
      .trimEnd()
      .split("\n")
      .map((line) => {
        const m = /^([a-f0-9]{64})  ([A-Za-z0-9_.-]+)$/.exec(line);
        assert(m && m[1] && m[2]);
        return [m[2], m[1]];
      }),
  );
  async function verified(name: string) {
    const path = join(source, name);
    assert.equal(await realpath(path), path);
    const bytes = await readFile(path);
    assert.equal(digest(bytes), members.get(name), name);
    return JSON.parse(bytes.toString("utf8"));
  }
  const original = StoryboardSchema.parse(
    await verified("storyboard-for-review.json"),
  );
  const script = ScriptSchema.parse(await verified("script-for-review.json"));
  const result = await verified("continuation-result.json");
  assert.equal(result.status, "complete");
  assert.deepEqual(result.completed, [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(result.totals.requests, 201);
  assert.equal(result.totals.reservedNanoUsd, 437329920);
  assert.equal(result.originalCapNanoUsd, 750000000);
  assert.deepEqual(result.result.storyboard, original);
  assert.deepEqual(result.result.script, script);
  assert.equal(original.title, editorial.source);
  assert.equal(original.scenes.length, 64);
  assert.equal(script.segments.length, 64);
  assert.equal(
    Math.round(
      original.scenes.reduce((n, s) => n + s.estimatedDurationSec, 0) * 10,
    ),
    9000,
  );
  const replacements: Record<string, string> = editorial.replacements;
  const ids = new Set(original.scenes.map((s) => s.id));
  for (const id of Object.keys(replacements)) assert(ids.has(id));
  const board = StoryboardSchema.parse({
    ...original,
    scenes: original.scenes.map((scene, i) => {
      assert.equal(
        scene.id,
        "episode-" +
          String(Math.floor(i / 8) + 1).padStart(2, "0") +
          "-scene-" +
          String((i % 8) + 1).padStart(2, "0"),
      );
      assert.equal(script.segments[i]?.id, scene.id);
      assert.equal(script.segments[i]?.narration, scene.narration);
      return { ...scene, narration: replacements[scene.id] ?? scene.narration };
    }),
  });
  const correctedScript = ScriptSchema.parse({
    ...script,
    segments: script.segments.map((seg, i) => ({
      ...seg,
      narration: board.scenes[i]!.narration,
    })),
  });
  const save = async (name: string, value: unknown) =>
    writeFile(join(output, name), serial(value), { flag: "wx", mode: 0o600 });
  const review = {
    sourceManifestSha256,
    originalStoryboardSha256: digest(serial(original)),
    correctedStoryboardSha256: digest(serial(board)),
    changes: board.scenes
      .filter((s, i) => s.narration !== original.scenes[i]!.narration)
      .map((s) => s.id),
    notes: editorial.notes,
    references: editorial.references,
    visualPropsReviewed: false,
    editorialApproval: false,
    productionDeployment: false,
  };
  process.env.DATABASE_URL = "";
  process.env.AI_GATEWAY_API_KEY = "";
  process.env.OLLAMA_BASE_URL = "http://127.0.0.1:1";
  process.env.OLLAMA_MODEL = "qwen3:4b";
  process.env.FRAMEPILOT_ALLOW_REMOTE_OLLAMA = "0";
  process.env.FRAMEPILOT_ALLOW_HOST_OLLAMA = "0";
  process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION = "0";
  process.env.FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY = "1";
  process.env.FRAMEPILOT_RENDER_CONCURRENCY = "1";
  process.env.FRAMEPILOT_DATA_DIR = join(output, "assets");
  const config = loadRuntimeConfig();
  const theme = ThemeSchema.parse(themeInput);
  assert.equal(theme.id, board.themeId);
  const signal = AbortSignal.timeout(3 * 60 * 60 * 1000);
  if (mode === "--prepare") {
    assert.equal((await readdir(output)).length, 0);
    await save("editorial-report.json", review);
    await save("storyboard-corrected-draft.json", board);
    await save("script-corrected-draft.json", correctedScript);
    await verifyCalibratedSpeech(
      root,
      {
        provider: KOKORO_ID,
        voiceId: "af_sarah",
        speed: 1,
        language: script.language,
      },
      signal,
    );
    const modelDir = resolve(root, "models", "kokoro");
    const speechProvider = new KokoroSpeechProvider({
      pythonPath:
        process.env.KOKORO_PYTHON_PATH ??
        resolve(modelDir, ".venv", "bin", "python"),
      scriptPath: resolve(root, "packages/media/python/kokoro_synthesize.py"),
      modelPath: resolve(modelDir, "kokoro-v1.0.onnx"),
      voicesPath: resolve(modelDir, "voices-v1.0.bin"),
    });
    const captionProvider = new WhisperCaptionProvider({
      whisperPath: process.env.WHISPER_PATH ?? "whisper-cli",
      ffmpegPath: config.ffmpegPath,
      modelPath: resolve(root, "models/whisper/ggml-base.en.bin"),
    });
    const store = await LocalAssetStore.create(config.dataDir);
    const sources: VerifiedSceneAudio[] = [];
    for (const [index, scene] of board.scenes.entries()) {
      signal.throwIfAborted();
      console.log("Preparing local media: " + scene.id);
      const speech = await synthesizeScene(speechProvider, store, scene, {
        language: script.language,
        voiceId: "af_sarah",
        speed: 1,
        signal,
      });
      const captionSource = await loadCaptionSource(
        scene,
        speech,
        script.language,
        store,
      );
      const audio = await store.read(captionSource.asset.id);
      const pcm = inspectPcmWav(audio.bytes);
      assert.equal(pcm.sampleRate, 24000);
      assert.equal(pcm.durationMs, captionSource.asset.durationMs);
      assert(pcm.peak > 0);
      const captions = validateCaptionRecord(
        await generateCaptionRecord(
          captionProvider,
          store,
          captionSource,
          signal,
        ),
        captionSource,
      );
      await save(scene.id + "-speech.json", speech);
      await save(scene.id + "-captions.json", captions);
      sources.push({
        sceneId: scene.id,
        asset: captionSource.asset,
        captions: captions.cues,
        pauseAfterMs: index === board.scenes.length - 1 ? 0 : 250,
      });
    }
    const runId = randomUUID();
    const manifest = selectNarratedRender(
      compileAudioTimeline(board, theme, sources, {
        manifestId: runId,
        projectId: runId,
        revisionId: runId,
        componentVersion: COMPONENT_VERSION,
        seed: 42,
      }),
      "burned-in",
    ).manifest;
    const { episodes } = partitionModularManifest(manifest);
    const durationSec = manifest.durationInFrames / manifest.format.fps;
    await save("measured-manifest.json", manifest);
    await save("media-report.json", {
      sourceManifestSha256,
      runId,
      manifestSha256: digest(serial(manifest)),
      plannedDurationSec: 900,
      measuredDurationSec: durationSec,
      deviationPercent: (durationSec / 900 - 1) * 100,
      scenes: 64,
      captions: manifest.scenes.reduce((n, s) => n + s.captions.length, 0),
      episodes: episodes.map((e) => ({
        index: e.index,
        frames: e.manifest.durationInFrames,
        durationSec: e.manifest.durationInFrames / e.manifest.format.fps,
      })),
      newHostedRequests: 0,
      measuredChoreographyGenerated: false,
      editorialApproval: false,
    });
    console.log(
      serial({
        status: "media-prepared",
        durationSec,
        frames: manifest.durationInFrames,
        episodes: episodes.length,
        output,
      }),
    );
    return;
  }
  // The host explicitly opts into private diagnostic rendering, not publication.
  const media = JSON.parse(
    await readFile(join(output, "media-report.json"), "utf8"),
  );
  const text = await readFile(join(output, "measured-manifest.json"), "utf8");
  assert.equal(digest(text), media.manifestSha256);
  assert.equal(media.sourceManifestSha256, sourceManifestSha256);
  assert.deepEqual(
    JSON.parse(await readFile(join(output, "editorial-report.json"), "utf8")),
    review,
  );
  const { manifest, episodes } = partitionModularManifest(JSON.parse(text));
  assert.deepEqual(
    manifest.scenes.map((entry) => entry.scene),
    board.scenes,
  );
  assert.equal(manifest.id, media.runId);
  assert.equal(manifest.projectId, media.runId);
  assert.equal(manifest.revisionId, media.runId);
  assert.equal(episodes.length, 8);
  const runId = randomUUID();
  const directory = join(root, "data", "cli", runId);
  await mkdir(directory, { mode: 0o700 });
  await mkdir(join(directory, "audio-manifests"), { mode: 0o700 });
  await writeFile(
    join(directory, "audio-manifests", media.manifestSha256 + ".json"),
    text,
    { flag: "wx", mode: 0o600 },
  );
  await save("render-intent.json", {
    runId,
    manifestSha256: media.manifestSha256,
    editorialApproval: false,
    privateDiagnostic: true,
  });
  await runSupervised(
    process.execPath,
    [
      "--import",
      "tsx",
      resolve(root, "apps/cli/src/render-worker.ts"),
      runId,
      media.manifestSha256,
      manifest.id,
      manifest.projectId,
      manifest.revisionId,
      "--modular",
    ],
    {
      cwd: resolve(root, "apps/worker"),
      signal,
      timeoutMs: narratedRenderDeadlines(manifest.durationInFrames)
        .supervisorMs,
    },
  );
  const exported = join(
    directory,
    "narrated-exports",
    media.manifestSha256 + "-burned-in",
  );
  // The Worker verifies the standard export artifacts and final media. This
  // is a detached real-duration qualification, not a database publication.
  const metadata = await verifyExport(
    exported,
    manifest,
    (await import("@framepilot/storage")).manifestHash(manifest),
    config,
    signal,
    "modular",
  );
  const report = {
    status: "verified-private-full-preview",
    output: exported,
    sourceManifestSha256,
    runId,
    metadata,
    scenes: 64,
    episodes: 8,
    durationSec: manifest.durationInFrames / manifest.format.fps,
    newHostedRequests: 0,
    editorialApproval: false,
    visualPropsReviewed: false,
    databasePublication: false,
    productionDeployment: false,
  };
  await save("full-preview-report.json", report);
  console.log(serial(report));
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Private full preview failed.",
  );
  process.exitCode = 1;
});
