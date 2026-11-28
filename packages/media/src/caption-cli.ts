import { randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { resolve } from "node:path";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  CreativeBriefSchema,
  IdSchema,
  StoryboardSchema,
} from "@framepilot/schemas";
import {
  AssetError,
  CaptionError,
  LocalAssetStore,
  WhisperCaptionProvider,
  loadCaptionSource,
  generateCaptionRecord,
  validateCaptionRecord,
  serializeSrt,
  serializeVtt,
} from "./index.ts";

async function readJson(path: string): Promise<unknown> {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 2 * 1024 * 1024)
    throw new CaptionError("INVALID_INPUT", "Invalid local JSON file.");
  return JSON.parse(await readFile(path, "utf8")) as unknown;
}
async function exists(path: string) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    )
      return false;
    throw error;
  }
}
async function atomicWrite(path: string, content: string) {
  const temporary = path + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temporary, content, { mode: 0o600, flag: "wx" });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
async function main() {
  const [command, runId, sceneId, flag, ...extra] = process.argv.slice(2);
  if (
    !["generate", "export"].includes(command ?? "") ||
    !IdSchema.safeParse(runId).success ||
    !IdSchema.safeParse(sceneId).success ||
    extra.length ||
    (flag !== undefined && (command !== "generate" || flag !== "--replace"))
  )
    throw new CaptionError(
      "INVALID_INPUT",
      "Usage: captions:scene generate|export <run-id> <scene-id> [--replace for generate]",
    );
  const root = findWorkspaceRoot();
  const dir = resolve(root, "data", "cli", runId!);
  const brief = CreativeBriefSchema.parse(
    await readJson(resolve(dir, "brief.json")),
  );
  const storyboard = StoryboardSchema.parse(
    await readJson(resolve(dir, "storyboard.json")),
  );
  const scene = storyboard.scenes.find((entry) => entry.id === sceneId);
  if (!scene) throw new CaptionError("INVALID_INPUT", "Unknown scene.");
  const config = loadRuntimeConfig();
  const store = await LocalAssetStore.create(config.dataDir);
  const speechPath = resolve(dir, "speech", scene.id + ".json");
  const source = await loadCaptionSource(
    scene,
    await readJson(speechPath),
    brief.language,
    store,
  );
  const captionsDir = resolve(dir, "captions");
  await mkdir(captionsDir, { recursive: true, mode: 0o700 });
  const info = await lstat(captionsDir);
  if (!info.isDirectory() || info.isSymbolicLink())
    throw new CaptionError("INVALID_INPUT", "Invalid captions directory.");
  const lock = resolve(captionsDir, scene.id + ".lock");
  try {
    await mkdir(lock, { mode: 0o700 });
  } catch {
    throw new CaptionError(
      "INVALID_INPUT",
      "Caption operation already active or stale lock exists.",
    );
  }
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  try {
    const recordPath = resolve(captionsDir, scene.id + ".json");
    if (command === "generate") {
      if ((await exists(recordPath)) && flag !== "--replace")
        throw new CaptionError(
          "INVALID_INPUT",
          "Caption record exists. Use --replace only to discard existing edits.",
        );
      const provider = new WhisperCaptionProvider({
        whisperPath: process.env.WHISPER_PATH ?? "whisper-cli",
        ffmpegPath: config.ffmpegPath,
        modelPath: resolve(root, "models", "whisper", "ggml-base.en.bin"),
      });
      const start = performance.now();
      const record = await generateCaptionRecord(
        provider,
        store,
        source,
        controller.signal,
      );
      const current = StoryboardSchema.parse(
        await readJson(resolve(dir, "storyboard.json")),
      ).scenes.find((entry) => entry.id === sceneId);
      const latest = await loadCaptionSource(
        current,
        await readJson(speechPath),
        brief.language,
        store,
      );
      validateCaptionRecord(record, latest);
      if (controller.signal.aborted)
        throw new CaptionError("ABORTED", "Caption generation cancelled.");
      await atomicWrite(recordPath, JSON.stringify(record, null, 2) + "\n");
      console.log(
        JSON.stringify(
          {
            status: "generated",
            elapsedMs: Math.round(performance.now() - start),
            recordPath,
            ...record,
          },
          null,
          2,
        ),
      );
    } else {
      const record = validateCaptionRecord(await readJson(recordPath), source);
      const srtPath = resolve(captionsDir, scene.id + ".srt");
      const vttPath = resolve(captionsDir, scene.id + ".vtt");
      await atomicWrite(
        srtPath,
        serializeSrt(record.cues, record.audioDurationMs),
      );
      await atomicWrite(
        vttPath,
        serializeVtt(record.cues, record.audioDurationMs),
      );
      console.log(
        JSON.stringify(
          {
            status: "exported",
            sceneId: scene.id,
            cues: record.cues.length,
            audioDurationMs: record.audioDurationMs,
            srtPath,
            vttPath,
          },
          null,
          2,
        ),
      );
    }
  } finally {
    process.removeListener("SIGINT", cancel);
    await rm(lock, { recursive: true, force: true });
  }
}
main().catch((error: unknown) => {
  console.error(
    error instanceof CaptionError || error instanceof AssetError
      ? error.code + ": " + error.message
      : "Caption command failed. Check local run files and permissions.",
  );
  process.exitCode = 1;
});
