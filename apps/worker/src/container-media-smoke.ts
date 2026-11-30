import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  KokoroSpeechProvider,
  WhisperCaptionProvider,
  LocalAssetStore,
  inspectPcmWav,
} from "@framepilot/media";

import { providerFingerprints, VOICE_SAMPLE_TEXT } from "./artifact-cache.ts";

async function main() {
  const root = findWorkspaceRoot();
  const config = loadRuntimeConfig();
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
