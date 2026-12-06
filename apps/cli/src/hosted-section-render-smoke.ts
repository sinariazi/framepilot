import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  generateCaptionRecord,
  inspectPcmWav,
  KokoroSpeechProvider,
  loadCaptionSource,
  LocalAssetStore,
  synthesizeScene,
  validateCaptionRecord,
  WhisperCaptionProvider,
} from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import { ScriptSchema, StoryboardSchema } from "@framepilot/schemas";
import {
  compileAudioTimeline,
  type VerifiedSceneAudio,
} from "@framepilot/timeline";
import { COMPONENT_VERSION } from "@framepilot/video/contracts";
import { selectNarratedRender } from "@framepilot/video/narrated-illustration-contracts";
import theme from "../../../examples/theme.json" with { type: "json" };

const EVIDENCE = "fp061-benchmark-sSSg9M";
const MANIFEST_HASH =
  "ee00f14b05e225d432f96ea5aba4f9f5513e8b7484930ed37ca550fe50dfcbf8";
const digest = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");

async function main() {
  const root = findWorkspaceRoot();
  const tmp = await realpath(resolve(root, "tmp"));
  const source = await realpath(join(tmp, EVIDENCE));
  const out = await realpath(process.env.FP061_RENDER_OUTPUT ?? "");
  assert.equal(dirname(source), tmp);
  assert.equal(basename(source), EVIDENCE);
  assert.equal(dirname(out), tmp);
  assert.match(basename(out), /^fp061-render-[a-zA-Z0-9_-]+$/);
  const manifestBytes = await readFile(join(source, "SHA256SUMS"));
  assert.equal(digest(manifestBytes), MANIFEST_HASH);
  const names = Array.from(
    { length: 8 },
    (_, index) => "visual-" + String(index + 1).padStart(2, "0") + ".json",
  );
  const remaining = new Set([
    "result.json",
    "report.json",
    "usage.jsonl",
    ...names,
  ]);
  const files = new Map<string, Buffer>();
  for (const line of manifestBytes.toString("utf8").trim().split("\n")) {
    const match = /^([a-f0-9]{64})  \.\/([a-z0-9.-]+)$/.exec(line);
    assert(match, "Invalid source manifest entry.");
    const [, hash, name] = match;
    assert(name && remaining.delete(name));
    const path = join(source, name);
    assert.equal(await realpath(path), path);
    const bytes = await readFile(path);
    assert.equal(digest(bytes), hash);
    files.set(name, bytes);
  }
  assert.equal(remaining.size, 0);
  const read = (name: string) => JSON.parse(files.get(name)!.toString("utf8"));
  const result = read("result.json");
  const report = read("report.json");
  assert.equal(report.passed, true);
  assert.equal(result.scriptReused, true);
  assert.equal(result.editorialApproval, false);
  assert.equal(result.visualPolicyVersion, "technical-props-2.0.0");
  assert.equal(result.candidateModel, "alibaba/qwen4-35b-a3b");
  assert.deepEqual(result.stages, names.map(read));
  const script = ScriptSchema.parse(result.script);
  const storyboard = StoryboardSchema.parse(result.storyboard);
  assert.deepEqual(script, result.originalScriptGeneration.data);
  assert.equal(storyboard.scenes.length, 8);
  assert.equal(storyboard.themeId, theme.id);
  assert.deepEqual(
    storyboard.scenes,
    result.stages.map((stage: { data: unknown }) => stage.data),
  );
  assert.deepEqual(
    storyboard.scenes.map(({ id, narration }) => ({ id, narration })),
    script.segments.map(({ id, narration }) => ({ id, narration })),
  );
  const save = async (name: string, value: unknown) =>
    writeFile(join(out, name), JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  await save("storyboard.json", storyboard);
  await save("script.json", script);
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
    ffmpegPath: "ffmpeg",
    modelPath: resolve(root, "models/whisper/ggml-base.en.bin"),
  });
  const store = await LocalAssetStore.create(join(out, "data"));
  await mkdir(join(out, "public", "narration"), {
    recursive: true,
    mode: 0o700,
  });
  const sources: VerifiedSceneAudio[] = [];
  for (const [index, scene] of storyboard.scenes.entries()) {
    console.log("Preparing local media:", scene.id);
    const speech = await synthesizeScene(speechProvider, store, scene, {
      language: "en-us",
      voiceId: "af_sarah",
      speed: 1,
    });
    const captionSource = await loadCaptionSource(
      scene,
      speech,
      "en-us",
      store,
    );
    const loaded = await store.read(captionSource.asset.id);
    const pcm = inspectPcmWav(loaded.bytes);
    assert.equal(pcm.sampleRate, 24000);
    assert.equal(pcm.durationMs, captionSource.asset.durationMs);
    assert.ok(pcm.peak > 0);
    const captions = validateCaptionRecord(
      await generateCaptionRecord(captionProvider, store, captionSource),
      captionSource,
    );
    await save(scene.id + "-speech.json", speech);
    await save(scene.id + "-captions.json", captions);
    await save(scene.id + "-pcm.json", pcm);
    await writeFile(
      join(out, "public", "narration", captionSource.asset.id + ".wav"),
      loaded.bytes,
      { flag: "wx", mode: 0o600 },
    );
    sources.push({
      sceneId: scene.id,
      asset: captionSource.asset,
      captions: captions.cues,
      pauseAfterMs: index === storyboard.scenes.length - 1 ? 0 : 250,
    });
  }
  const manifest = compileAudioTimeline(storyboard, theme, sources, {
    manifestId: "fp061-section",
    projectId: "fp061-section",
    revisionId: "qualification",
    componentVersion: COMPONENT_VERSION,
    seed: 42,
  });
  const selected = selectNarratedRender(manifest, "burned-in");
  assert.equal(selected.compositionId, "FramePilot");
  assert.deepEqual(
    manifest.scenes.map((entry) => entry.scene),
    storyboard.scenes,
  );
  await save("render-props.json", {
    manifest: selected.manifest,
    captionMode: "burned-in",
  });
  await save("media-report.json", {
    sourceManifestSha256: MANIFEST_HASH,
    scenes: manifest.scenes.length,
    audioDurationMs: sources.reduce(
      (sum, item) => sum + item.asset.durationMs!,
      0,
    ),
    durationInFrames: manifest.durationInFrames,
    fps: manifest.format.fps,
    measuredDurationSec: manifest.durationInFrames / manifest.format.fps,
    captions: manifest.scenes.reduce(
      (sum, entry) => sum + entry.captions.length,
      0,
    ),
    newLanguageModelRequests: 0,
    measuredChoreographyGenerated: false,
    editorialApproval: false,
  });
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Local media preparation failed.",
  );
  process.exitCode = 1;
});
