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
  IdSchema,
  StoryboardSchema,
  VideoManifestSchema,
} from "@framepilot/schemas";
import {
  LocalAssetStore,
  loadCaptionSource,
  validateCaptionRecord,
  inspectPcmWav,
  CaptionError,
  AssetError,
} from "@framepilot/media";
import {
  compileAudioTimeline,
  captionFrameRange,
  TimelineError,
  type VerifiedSceneAudio,
} from "@framepilot/timeline";
import { COMPONENT_VERSION } from "@framepilot/video/contracts";
import { checkedInputs, sha256, CliError } from "./workflow.ts";

async function readJson(path: string): Promise<unknown> {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 2 * 1024 * 1024)
    throw new CliError("Invalid local JSON input.");
  return JSON.parse(await readFile(path, "utf8")) as unknown;
}

async function main() {
  const [runId, pauseArg = "250", ...extra] = process.argv.slice(2);
  const pauseAfterMs = Number(pauseArg);
  if (
    !IdSchema.safeParse(runId).success ||
    !/^\d+$/.test(pauseArg) ||
    !Number.isInteger(pauseAfterMs) ||
    pauseAfterMs > 10000 ||
    extra.length
  )
    throw new CliError(
      "Usage: pnpm --filter @framepilot/cli timeline:audio <run-id> [inter-scene-pause-ms 0–10000]",
    );
  const root = findWorkspaceRoot();
  const dir = resolve(root, "data", "cli", runId!);
  const { brief, theme } = checkedInputs(
    await readJson(resolve(dir, "brief.json")),
    await readJson(resolve(dir, "theme.json")),
  );
  const storyboard = StoryboardSchema.parse(
    await readJson(resolve(dir, "storyboard.json")),
  );
  if (
    JSON.stringify(storyboard.format) !== JSON.stringify(brief.format) ||
    storyboard.themeId !== brief.themeId
  )
    throw new CliError("Storyboard format or theme differs from the brief.");
  const store = await LocalAssetStore.create(loadRuntimeConfig().dataDir);
  const sources: VerifiedSceneAudio[] = [];
  for (const [index, scene] of storyboard.scenes.entries()) {
    const speech = await readJson(resolve(dir, "speech", scene.id + ".json"));
    const source = await loadCaptionSource(
      scene,
      speech,
      brief.language,
      store,
    );
    const caption = validateCaptionRecord(
      await readJson(resolve(dir, "captions", scene.id + ".json")),
      source,
    );
    const loaded = await store.read(source.asset.id);
    if (
      loaded.asset.kind !== "audio" ||
      loaded.asset.sha256 !== source.asset.sha256 ||
      loaded.asset.durationMs !== source.asset.durationMs ||
      loaded.asset.mimeType !== "audio/wav"
    )
      throw new CliError("Speech asset changed.");
    const pcm = inspectPcmWav(loaded.bytes);
    if (
      pcm.sampleRate !== 24000 ||
      pcm.peak === 0 ||
      pcm.durationMs !== source.asset.durationMs
    )
      throw new CliError("Invalid measured narration PCM.");
    sources.push({
      sceneId: scene.id,
      asset: source.asset,
      captions: caption.cues,
      pauseAfterMs: index === storyboard.scenes.length - 1 ? 0 : pauseAfterMs,
    });
  }
  const revisionId =
    "audio-" +
    sha256(
      JSON.stringify({
        storyboard,
        theme,
        sources,
        componentVersion: COMPONENT_VERSION,
        seed: 42,
      }),
    ).slice(0, 40);
  const manifest = compileAudioTimeline(storyboard, theme, sources, {
    manifestId: runId!,
    projectId: runId!,
    revisionId,
    componentVersion: COMPONENT_VERSION,
    seed: 42,
  });
  const content = JSON.stringify(manifest, null, 2) + "\n";
  const hash = sha256(content);
  const manifestDir = resolve(dir, "audio-manifests");
  await mkdir(manifestDir, { recursive: true, mode: 0o700 });
  const info = await lstat(manifestDir);
  if (!info.isDirectory() || info.isSymbolicLink())
    throw new CliError("Invalid manifest directory.");
  const manifestPath = resolve(manifestDir, hash + ".json");
  const temporary = resolve(manifestDir, "." + randomUUID() + ".tmp");
  try {
    await writeFile(temporary, content, { mode: 0o600, flag: "wx" });
    VideoManifestSchema.parse(await readJson(temporary));
    await rename(temporary, manifestPath);
  } finally {
    await rm(temporary, { force: true });
  }
  const fps = manifest.format.fps;
  console.log(
    JSON.stringify(
      {
        status: "compiled",
        manifestPath,
        sha256: hash,
        revisionId,
        fps,
        durationInFrames: manifest.durationInFrames,
        durationSec: manifest.durationInFrames / fps,
        scenes: manifest.scenes.map((entry, index) => ({
          sceneId: entry.scene.id,
          startFrame: entry.startFrame,
          endFrameExclusive: entry.startFrame + entry.durationInFrames,
          durationInFrames: entry.durationInFrames,
          audioDurationMs: entry.audioDurationMs,
          requestedPauseMs: sources[index]!.pauseAfterMs,
          actualTrailingMs:
            (entry.durationInFrames * 1000) / fps - entry.audioDurationMs!,
          audioAssetId: entry.audioAssetId,
          captions: entry.captions.map((cue) => {
            const range = captionFrameRange(cue, fps);
            return {
              ...cue,
              startFrame: entry.startFrame + range.startFrame,
              endFrameExclusive:
                entry.startFrame + range.startFrame + range.durationInFrames,
            };
          }),
        })),
      },
      null,
      2,
    ),
  );
}
main().catch((error: unknown) => {
  console.error(
    error instanceof CliError ||
      error instanceof TimelineError ||
      error instanceof CaptionError ||
      error instanceof AssetError
      ? error.message
      : "Audio timeline compilation failed. Check the storyboard, speech, caption records and asset files.",
  );
  process.exitCode = 1;
});
