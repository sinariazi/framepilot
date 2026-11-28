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
  LocalAssetStore,
  KokoroSpeechProvider,
  SpeechError,
  synthesizeScene,
} from "./index.ts";

async function readJson(path: string): Promise<unknown> {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024)
    throw new SpeechError("INVALID_REQUEST", "Invalid local JSON file.");
  return JSON.parse(await readFile(path, "utf8")) as unknown;
}

async function main() {
  const [runId, sceneId, voiceId = "af_sarah", speedArg = "1", ...extra] =
    process.argv.slice(2);
  if (
    !IdSchema.safeParse(runId).success ||
    !IdSchema.safeParse(sceneId).success ||
    extra.length
  )
    throw new SpeechError(
      "INVALID_REQUEST",
      "Usage: pnpm --filter @framepilot/media speech:scene <run-id> <scene-id> [voice] [speed]",
    );
  const speed = Number(speedArg);
  const root = findWorkspaceRoot();
  const dir = resolve(root, "data", "cli", runId!);
  const brief = CreativeBriefSchema.parse(
    await readJson(resolve(dir, "brief.json")),
  );
  const storyboard = StoryboardSchema.parse(
    await readJson(resolve(dir, "storyboard.json")),
  );
  const scene = storyboard.scenes.find((entry) => entry.id === sceneId);
  if (!scene)
    throw new SpeechError(
      "INVALID_REQUEST",
      "Scene ID not found in the current storyboard.",
    );
  const config = loadRuntimeConfig();
  const modelDir = resolve(root, "models", "kokoro");
  const provider = new KokoroSpeechProvider({
    pythonPath: resolve(modelDir, ".venv", "bin", "python"),
    scriptPath: resolve(
      root,
      "packages",
      "media",
      "python",
      "kokoro_synthesize.py",
    ),
    modelPath: resolve(modelDir, "kokoro-v1.0.onnx"),
    voicesPath: resolve(modelDir, "voices-v1.0.bin"),
  });
  const store = await LocalAssetStore.create(config.dataDir);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  try {
    const speechDir = resolve(dir, "speech");
    await mkdir(speechDir, { recursive: true, mode: 0o700 });
    const stat = await lstat(speechDir);
    if (!stat.isDirectory() || stat.isSymbolicLink())
      throw new SpeechError("INVALID_REQUEST", "Invalid speech directory.");
    const lock = resolve(speechDir, scene.id + ".lock");
    try {
      await mkdir(lock, { mode: 0o700 });
    } catch {
      throw new SpeechError(
        "INVALID_REQUEST",
        "Scene synthesis already active or stale lock exists.",
      );
    }
    const destination = resolve(speechDir, scene.id + ".json");
    const temporary = resolve(
      speechDir,
      "." + scene.id + "-" + randomUUID() + ".tmp",
    );
    try {
      console.error("Synthesizing " + scene.id + " using local Kokoro...");
      const record = await synthesizeScene(provider, store, scene, {
        language: brief.language,
        voiceId,
        speed,
        signal: controller.signal,
      });
      const resolved = await store.resolve(record.asset.id);
      if (controller.signal.aborted)
        throw new SpeechError("ABORTED", "Speech synthesis cancelled.");
      await writeFile(temporary, JSON.stringify(record, null, 2) + "\n", {
        mode: 0o600,
        flag: "wx",
      });
      await rename(temporary, destination);
      console.log(
        JSON.stringify(
          {
            status: "generated",
            ...record,
            path: resolved.path,
            recordPath: destination,
          },
          null,
          2,
        ),
      );
    } finally {
      await rm(temporary, { force: true });
      await rm(lock, { recursive: true, force: true });
    }
  } finally {
    process.removeListener("SIGINT", cancel);
  }
}
main().catch((error: unknown) => {
  console.error(
    error instanceof SpeechError || error instanceof AssetError
      ? error.code + ": " + error.message
      : "Speech command failed. Check the local run files and permissions.",
  );
  process.exitCode = 1;
});
