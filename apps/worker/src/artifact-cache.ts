import { createHash } from "node:crypto";
import { createReadStream, constants } from "node:fs";
import { access, realpath, stat } from "node:fs/promises";
import { delimiter, isAbsolute, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify, isDeepStrictEqual } from "node:util";
import { artifactHash } from "@framepilot/storage";
import {
  AssetSchema,
  type Scene,
  type NarrationSettings,
} from "@framepilot/schemas";
import {
  loadCaptionSource,
  kokoroAdapterForVoice,
  inspectPcmWav,
  validateCaptionRecord,
  type AssetStore,
  type CaptionSource,
  type CaptionRecord,
} from "@framepilot/media";

const exec = promisify(execFile);
export async function fileDigest(path: string, signal?: AbortSignal) {
  const info = await stat(path);
  if (!info.isFile() || info.size < 1 || info.size > 4 * 1024 ** 3)
    throw new Error("Invalid fingerprint file.");
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path, { signal }))
    hash.update(chunk);
  const after = await stat(path);
  if (
    info.size !== after.size ||
    info.mtimeMs !== after.mtimeMs ||
    info.ino !== after.ino
  )
    throw new Error("Provider file changed during fingerprinting.");
  return hash.digest("hex");
}
async function executable(name: string) {
  const candidates = isAbsolute(name)
    ? [name]
    : (process.env.PATH ?? "")
        .split(delimiter)
        .filter(Boolean)
        .map((dir) => resolve(dir, name));
  for (const candidate of candidates) {
    try {
      await access(candidate, constants.X_OK);
      return await realpath(candidate);
    } catch {
      /* Try next PATH entry. */
    }
  }
  throw new Error("Provider executable unavailable.");
}
async function digests(paths: string[], signal: AbortSignal) {
  const values: string[] = [];
  for (const file of paths) values.push(await fileDigest(file, signal));
  return values;
}
export async function speechFingerprint(
  root: string,
  signal: AbortSignal,
  voiceId = "af_sarah",
) {
  if (voiceId === "sina_clone_v1") {
    const { verifiedQwenFingerprint } = await import("./qwen-runtime.ts");
    return verifiedQwenFingerprint(root, signal);
  }
  const kokoro = resolve(root, "models", "kokoro"),
    media = resolve(root, "packages", "media", "src"),
    python =
      process.env.KOKORO_PYTHON_PATH ??
      resolve(kokoro, ".venv", "bin", "python");
  const pythonInfo = await exec(
    python,
    [
      "-c",
      "import sys, importlib.metadata as m, json; print(json.dumps([sys.version, sorted((d.metadata.get('Name',''), d.version) for d in m.distributions())]))",
    ],
    { signal, timeout: 15000, maxBuffer: 256 * 1024 },
  );
  const speechFiles = [
    resolve(kokoro, "kokoro-v1.0.onnx"),
    resolve(kokoro, "voices-v1.0.bin"),
    kokoroAdapterForVoice(
      resolve(root, "packages", "media", "python", "kokoro_synthesize.py"),
      voiceId,
    ),
    resolve(media, "kokoro.ts"),
    resolve(media, "scene-speech.ts"),
    resolve(media, "wav.ts"),
  ];
  return artifactHash({
    version: 1,
    environment: { platform: process.platform, arch: process.arch },
    python: pythonInfo.stdout.trim(),
    files: await digests(speechFiles, signal),
  });
}
export async function providerFingerprints(
  root: string,
  ffmpeg: string,
  whisper: string,
  signal: AbortSignal,
  captionModelPath = resolve(root, "models", "whisper", "ggml-base.en.bin"),
  voiceId = "af_sarah",
) {
  const media = resolve(root, "packages", "media", "src");
  const ffmpegPath = await executable(ffmpeg),
    whisperPath = await executable(whisper);
  const ffmpegInfo = await exec(ffmpegPath, ["-version"], {
    signal,
    timeout: 15000,
    maxBuffer: 256 * 1024,
  });
  const captionFiles = [
    captionModelPath,
    whisperPath,
    ffmpegPath,
    resolve(media, "whisper.ts"),
    resolve(media, "captions.ts"),
    resolve(media, "caption-record.ts"),
  ];
  const captionDigests = await digests(captionFiles, signal);
  if (
    captionModelPath ===
      resolve(root, "models", "whisper", "ggml-small.en.bin") &&
    captionDigests[0] !==
      "c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d"
  )
    throw new Error("Whisper Small English fingerprint mismatch.");
  return {
    speech: await speechFingerprint(root, signal, voiceId),
    caption: artifactHash({
      version: 1,
      environment: { platform: process.platform, arch: process.arch },
      ffmpeg: ffmpegInfo.stdout.trim(),
      files: captionDigests,
    }),
  };
}
export const VOICE_SAMPLE_TEXT =
  "Welcome to FramePilot. This is a short sample of your selected narration voice and speech speed.";
export function voicePreviewCacheKey(
  settings: NarrationSettings,
  provider: string,
  fingerprint: string,
) {
  return artifactHash({
    version: 1,
    kind: "voice-preview",
    text: VOICE_SAMPLE_TEXT,
    language: "en-us",
    settings,
    provider,
    fingerprint,
  });
}
export async function checkedVoicePreview(
  id: string | undefined,
  store: AssetStore,
  provider: string,
) {
  if (!id) return undefined;
  try {
    const { asset, bytes } = await store.read(id);
    if (
      asset.id !== id ||
      asset.kind !== "audio" ||
      asset.mimeType !== "audio/wav" ||
      asset.provenance.provider !== provider ||
      asset.provenance.source !== "generated"
    )
      return undefined;
    const pcm = inspectPcmWav(bytes);
    if (
      pcm.sampleRate !== 24000 ||
      pcm.peak === 0 ||
      pcm.durationMs !== asset.durationMs
    )
      return undefined;
    return asset;
  } catch {
    return undefined;
  }
}
export function speechCacheKey(input: {
  sceneId: string;
  narration: string;
  language: string;
  voiceId: string;
  speed: number;
  provider: string;
  fingerprint: string;
}) {
  return artifactHash({ version: 1, kind: "speech", ...input });
}
export function captionCacheKey(input: {
  sceneId: string;
  narration: string;
  language: string;
  audioId: string;
  audioSha256: string;
  durationMs: number;
  provider: string;
  fingerprint: string;
}) {
  return artifactHash({ version: 1, kind: "caption", ...input });
}
// Cache hits are untrusted until their exact scene, settings, metadata and bytes validate.
export async function checkedSpeech(
  record: unknown,
  scene: Scene,
  language: string,
  provider: string,
  voiceId: string,
  speed: number,
  store: AssetStore,
): Promise<CaptionSource | undefined> {
  if (!record || typeof record !== "object") return undefined;
  const raw = record as Record<string, unknown>;
  if (
    raw.provider !== provider ||
    raw.voiceId !== voiceId ||
    raw.speed !== speed
  )
    return undefined;
  const parsed = AssetSchema.safeParse(raw.asset);
  if (!parsed.success || parsed.data.kind !== "audio") return undefined;
  try {
    const source = await loadCaptionSource(scene, record, language, store);
    const loaded = await store.read(source.asset.id),
      pcm = inspectPcmWav(loaded.bytes);
    if (
      !isDeepStrictEqual(parsed.data, loaded.asset) ||
      !isDeepStrictEqual(source.asset, loaded.asset) ||
      pcm.sampleRate !== 24000 ||
      pcm.peak === 0 ||
      pcm.durationMs !== source.asset.durationMs
    )
      return undefined;
    return source;
  } catch {
    return undefined;
  }
}
export function checkedCaption(
  record: unknown,
  source: CaptionSource,
  provider: string,
): CaptionRecord | undefined {
  try {
    const parsed = validateCaptionRecord(record, source);
    return parsed.provider === provider ? parsed : undefined;
  } catch {
    return undefined;
  }
}
