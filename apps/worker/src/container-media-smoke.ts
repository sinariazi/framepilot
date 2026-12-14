import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { AssetSchema, StoryboardSchema } from "@framepilot/schemas";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  findWorkspaceRoot,
  loadRuntimeConfig,
  studioWhisperModel,
} from "@framepilot/runtime";
import {
  KokoroSpeechProvider,
  WhisperCaptionProvider,
  LocalAssetStore,
  inspectPcmWav,
  validateCaptionRecord,
  reconcileCaptionRecord,
  WHISPER_SMALL_ID,
} from "@framepilot/media";

import { providerFingerprints, VOICE_SAMPLE_TEXT } from "./artifact-cache.ts";

// Private preflight of the exact qualified retained queue WAV in the actual
// Linux worker. No speech synthesis, model prompt, storage or project write.
async function retainedQueue(root: string, ffmpegPath: string) {
  const model = studioWhisperModel(root);
  assert.equal(model.modelVariant, "small.en");
  const input = readFileSync(0);
  assert.ok(input.byteLength < 2 * 1024 * 1024);
  const evidence = JSON.parse(input.toString("utf8"));
  const board = StoryboardSchema.parse(evidence.storyboard);
  assert.equal(board.scenes.length, 1);
  const scene = board.scenes[0]!;
  assert.ok(scene.type === "diagram" && scene.queueExample);
  const asset = AssetSchema.parse(evidence.speech.asset);
  assert.ok(asset.kind === "audio" && asset.mimeType === "audio/wav");
  const wav = Buffer.from(evidence.wav, "base64");
  const sha = (bytes: Uint8Array) =>
    createHash("sha256").update(bytes).digest("hex");
  assert.equal(
    sha(wav),
    "fdb001e322c7d99996ce6927b824a08cb1b16cc7f0ce883013b07ab0a6bcf51a",
  );
  assert.equal(asset.sha256, sha(wav));
  assert.equal(asset.durationMs, 12969);
  const pcm = inspectPcmWav(wav);
  assert.equal(pcm.durationMs, asset.durationMs);
  assert.equal(pcm.sampleRate, 24000);
  assert.ok(pcm.peak > 0);
  const narrationHash = sha(Buffer.from(scene.narration, "utf8"));
  assert.equal(evidence.speech.narrationHash, narrationHash);
  assert.equal(evidence.speech.sceneId, scene.id);
  assert.equal(evidence.speech.provider, "kokoro-onnx-v1.0");
  assert.equal(evidence.speech.language, "en-us");
  const source = {
    sceneId: scene.id,
    narrationHash,
    language: "en-us",
    asset,
    transcript: scene.narration,
  };
  const previous = validateCaptionRecord(evidence.previous, source);
  assert.equal(previous.provider, "whisper-cpp-base.en");
  assert.throws(() => reconcileCaptionRecord(previous, source), /HOLD/);
  const whisperPath = process.env.WHISPER_PATH ?? "whisper-cli";
  const signal = new AbortController().signal;
  const fingerprints = await providerFingerprints(
    root,
    ffmpegPath,
    whisperPath,
    signal,
    model.modelPath,
  );
  const provider = new WhisperCaptionProvider({
    whisperPath,
    ffmpegPath,
    ...model,
  });
  assert.equal(provider.id, WHISPER_SMALL_ID);
  const start = performance.now();
  const cues = await provider.align({
    audio: { asset, bytes: wav },
    transcript: scene.narration,
    language: "en-us",
    signal,
  });
  const raw = validateCaptionRecord(
    { ...previous, provider: provider.id, cues },
    source,
  );
  const result = reconcileCaptionRecord(raw, source);
  assert.equal(
    result.corrected.cues.map((cue) => cue.text).join(" "),
    scene.narration,
  );
  assert.equal(result.timingChanged, false);
  console.log(
    JSON.stringify(
      {
        passed: true,
        scope: "retained-queue-container-asr",
        provider: provider.id,
        platform: process.platform,
        arch: process.arch,
        audioSha256: asset.sha256,
        audioDurationMs: pcm.durationMs,
        captionFingerprint: fingerprints.caption,
        alignmentMs: Math.round(performance.now() - start),
        raw,
        reconciliation: result,
        newSpeech: 0,
        newInference: 0,
        productionMutation: false,
      },
      null,
      2,
    ),
  );
}

async function main() {
  const root = findWorkspaceRoot();
  const config = loadRuntimeConfig();
  if (process.argv[2] === "--retained-queue") {
    assert.equal(process.argv.length, 3);
    return retainedQueue(root, config.ffmpegPath);
  }
  const directory = await mkdtemp(
    resolve(tmpdir(), "framepilot-container-media-"),
  );
  try {
    const modelDir = resolve(root, "models", "kokoro");
    const provider = new KokoroSpeechProvider({
      pythonPath:
        process.env.KOKORO_PYTHON_PATH ??
        resolve(modelDir, ".venv", "bin", "python"),
      scriptPath: resolve(root, "packages/media/python/kokoro_synthesize.py"),
      modelPath: resolve(modelDir, "kokoro-v1.0.onnx"),
      voicesPath: resolve(modelDir, "voices-v1.0.bin"),
    });
    const fingerprints = await providerFingerprints(
      root,
      config.ffmpegPath,
      process.env.WHISPER_PATH ?? "whisper-cli",
      new AbortController().signal,
    );
    assert.match(fingerprints.speech, /^[a-f0-9]{64}$/);
    assert.match(fingerprints.caption, /^[a-f0-9]{64}$/);
    const text = VOICE_SAMPLE_TEXT;
    const start = performance.now();
    const speech = await provider.synthesize({
      text,
      language: "en",
      voiceId: "af_heart",
      speed: 1.15,
    });
    const speechMs = Math.round(performance.now() - start);
    const pcm = inspectPcmWav(speech.bytes);
    assert.equal(pcm.sampleRate, 24000);
    assert.ok(pcm.durationMs > 0 && pcm.peak > 0);
    const store = await LocalAssetStore.create(directory);
    const asset = await store.put(speech.bytes, speech.description);
    assert.equal(asset.kind, "audio");
    const alignStart = performance.now();
    const captions = await new WhisperCaptionProvider({
      whisperPath: process.env.WHISPER_PATH ?? "whisper-cli",
      ffmpegPath: config.ffmpegPath,
      modelPath: resolve(root, "models/whisper/ggml-base.en.bin"),
    }).align({
      audio: { asset, bytes: speech.bytes },
      transcript: text,
      language: "en",
    });
    assert.ok(captions.length > 0);
    assert.ok(
      captions.every(
        (cue) =>
          cue.startMs >= 0 &&
          cue.endMs <= pcm.durationMs &&
          cue.endMs > cue.startMs,
      ),
    );
    console.log(
      JSON.stringify(
        {
          status: "verified",
          providerFingerprints: true,
          voiceId: "af_heart",
          speed: 1.15,
          platform: process.platform,
          arch: process.arch,
          durationMs: pcm.durationMs,
          sampleRate: pcm.sampleRate,
          speechMs,
          alignmentMs: Math.round(performance.now() - alignStart),
          captions,
        },
        null,
        2,
      ),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Media smoke failed.");
  process.exitCode = 1;
});
