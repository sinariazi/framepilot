import { spawnSync } from "node:child_process";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { resolve } from "node:path";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  IdSchema,
  narratedRenderDeadlines,
  type VideoManifest,
} from "@framepilot/schemas";
import {
  AssetError,
  LocalAssetStore,
  inspectPcmWav,
  localMediaInputOptions,
  stageVerifiedIllustrations,
} from "@framepilot/media";
import {
  narrationFileName,
  type CaptionMode,
} from "@framepilot/video/contracts";
import { selectNarratedRender } from "@framepilot/video/narrated-illustration-contracts";
import { stageStandardArchitecture } from "./stage-standard-architecture.ts";
import { masterNarratedExport } from "./audio-mastering.ts";
import { CliError, sha256, verifyProbe } from "./workflow.ts";

export function parseNarratedArgs(args: readonly string[]) {
  const [runId, hash, mode, approval, ...extra] = args;
  if (
    !IdSchema.safeParse(runId).success ||
    !hash ||
    !/^[a-f0-9]{64}$/.test(hash) ||
    (mode !== "--burned-in" && mode !== "--sidecar") ||
    approval !== "--approve" ||
    extra.length
  )
    throw new CliError(
      "Usage: render:audio <run-id> <manifest-sha256> --burned-in|--sidecar --approve",
    );
  return {
    runId: runId!,
    hash,
    captionMode:
      mode === "--burned-in" ? ("burned-in" as const) : ("sidecar" as const),
  };
}

function stamp(ms: number, separator: string) {
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return (
    pad(Math.floor(ms / 3600000)) +
    ":" +
    pad(Math.floor(ms / 60000) % 60) +
    ":" +
    pad(Math.floor(ms / 1000) % 60) +
    separator +
    pad(ms % 1000, 3)
  );
}

export function videoCaptions(manifest: VideoManifest) {
  const { narration: checked } = selectNarratedRender(manifest, "sidecar");
  const fps = checked.format.fps;
  const cues = checked.scenes.flatMap((entry) =>
    entry.captions.map((cue) => {
      const offset = Math.round((entry.startFrame * 1000) / fps);
      return {
        startMs: offset + cue.startMs,
        endMs: offset + cue.endMs,
        text: cue.text,
      };
    }),
  );
  return {
    srt:
      cues
        .map(
          (cue, index) =>
            index +
            1 +
            "\n" +
            stamp(cue.startMs, ",") +
            " --> " +
            stamp(cue.endMs, ",") +
            "\n" +
            cue.text,
        )
        .join("\n\n") + "\n",
    vtt:
      "WEBVTT\n\n" +
      cues
        .map(
          (cue) =>
            stamp(cue.startMs, ".") +
            " --> " +
            stamp(cue.endMs, ".") +
            "\n" +
            cue.text.replace(/&/g, "&amp;"),
        )
        .join("\n\n") +
      "\n",
  };
}

export function verifyNarratedProbe(
  input: unknown,
  manifest: Pick<VideoManifest, "format" | "durationInFrames">,
) {
  if (!input || typeof input !== "object")
    throw new CliError("Invalid narrated ffprobe response.");
  const report = input as {
    streams?: unknown;
    format?: { duration?: unknown };
  };
  if (!Array.isArray(report.streams) || report.streams.length !== 2)
    throw new CliError("Expected one video and one audio stream.");
  const video = report.streams.find((s) => s?.codec_type === "video");
  const audio = report.streams.find((s) => s?.codec_type === "audio");
  if (
    !video ||
    !audio ||
    audio.codec_name !== "aac" ||
    ![1, 2].includes(audio.channels) ||
    !["24000", "44100", "48000"].includes(audio.sample_rate)
  )
    throw new CliError("Expected H.264 video and AAC audio.");
  const verified = verifyProbe(
    { streams: [video], format: { duration: video.duration } },
    manifest,
  );
  const expected = manifest.durationInFrames / manifest.format.fps;
  const durations = [audio.duration, report.format?.duration].map((value) =>
    typeof value === "string" && value.trim() ? Number(value) : NaN,
  );
  if (
    durations.some(
      (value) => !Number.isFinite(value) || Math.abs(value - expected) > 0.12,
    )
  )
    throw new CliError("Audio/container duration differs from timeline.");
  for (const stream of [audio, video]) {
    const start =
      typeof stream.start_time === "string" ? Number(stream.start_time) : NaN;
    if (!Number.isFinite(start) || Math.abs(start) > 0.05)
      throw new CliError("Unexpected stream start time.");
  }
  return {
    ...verified,
    audioCodec: "aac",
    audioSampleRate: Number(audio.sample_rate),
    audioChannels: audio.channels as number,
    audioDurationSec: durations[0]!,
    containerDurationSec: durations[1]!,
  };
}

async function readManifest(
  path: string,
  hash: string,
  mode: CaptionMode,
  runId: string,
  expected?: { id: string; projectId: string; revisionId: string },
) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 2 * 1024 * 1024)
    throw new CliError("Invalid manifest file.");
  const content = await readFile(path, "utf8");
  if (sha256(content) !== hash)
    throw new CliError("Manifest SHA-256 does not match approved snapshot.");
  const selection = selectNarratedRender(JSON.parse(content) as unknown, mode);
  const { manifest } = selection;
  if (
    expected
      ? manifest.id !== expected.id ||
        manifest.projectId !== expected.projectId ||
        manifest.revisionId !== expected.revisionId
      : manifest.id !== runId || manifest.projectId !== runId
  )
    throw new CliError("Manifest belongs to another run.");
  return { content, ...selection };
}

export async function renderNarrated(
  args: readonly string[],
  expected?: { id: string; projectId: string; revisionId: string },
  masterAudio = false,
) {
  const { runId, hash, captionMode } = parseNarratedArgs(args);
  const root = findWorkspaceRoot();
  const dir = resolve(root, "data", "cli", runId);
  const config = loadRuntimeConfig();
  const { content, manifest, compositionId, visuals, narration } =
    await readManifest(
      resolve(dir, "audio-manifests", hash + ".json"),
      hash,
      captionMode,
      runId,
      expected,
    );
  const deadlines = narratedRenderDeadlines(manifest.durationInFrames);
  const exportsDir = resolve(dir, "narrated-exports");
  await mkdir(exportsDir, { recursive: true, mode: 0o700 });
  const info = await lstat(exportsDir);
  if (!info.isDirectory() || info.isSymbolicLink())
    throw new CliError("Invalid export directory.");
  const output = resolve(exportsDir, hash + "-" + captionMode);
  const lock = resolve(exportsDir, ".render-lock");
  try {
    await mkdir(lock, { mode: 0o700 });
  } catch {
    throw new CliError("Narrated render lock exists. Check for active render.");
  }
  let temporary: string | undefined;
  try {
    try {
      await lstat(output);
      throw new CliError("Completed narrated export already exists.");
    } catch (error) {
      if (!(
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT"
      ))
        throw error;
    }
    temporary = await mkdtemp(resolve(exportsDir, ".pending-"));
    const staging = resolve(temporary, "public");
    const store = await LocalAssetStore.create(config.dataDir);
    if (visuals)
      await stageVerifiedIllustrations(
        store,
        visuals,
        staging,
        config.ffmpegPath,
      );
    await mkdir(resolve(staging, "narration"), {
      recursive: true,
      mode: 0o700,
    });
    const artworkReceipt = await stageStandardArchitecture(
      root,
      manifest,
      staging,
    );
    let stagedBytes = 0;
    for (const asset of narration.assets) {
      const loaded = await store.read(asset.id);
      if (
        loaded.asset.kind !== "audio" ||
        asset.kind !== "audio" ||
        loaded.asset.sha256 !== asset.sha256 ||
        loaded.asset.durationMs !== asset.durationMs ||
        loaded.asset.sizeBytes !== asset.sizeBytes ||
        loaded.asset.mimeType !== "audio/wav"
      )
        throw new CliError("Audio asset no longer matches approved manifest.");
      const pcm = inspectPcmWav(loaded.bytes);
      if (
        pcm.sampleRate !== 24000 ||
        pcm.peak === 0 ||
        pcm.durationMs !== asset.durationMs
      )
        throw new CliError("Invalid narration PCM.");
      stagedBytes += loaded.bytes.byteLength;
      if (stagedBytes > 128 * 1024 * 1024)
        throw new CliError("Narration staging size exceeds 128 MiB.");
      await writeFile(
        resolve(staging, narrationFileName(asset.id)),
        loaded.bytes,
        { mode: 0o600, flag: "wx" },
      );
    }
    const props = JSON.stringify({ manifest, captionMode }, null, 2) + "\n";
    const propsPath = resolve(temporary, "render-props.json");
    await writeFile(propsPath, props, { mode: 0o600 });
    await writeFile(resolve(temporary, "manifest.json"), content, {
      mode: 0o600,
    });
    await writeFile(
      resolve(temporary, "approval.json"),
      JSON.stringify(
        {
          approvedAt: new Date().toISOString(),
          manifestSha256: hash,
          propsSha256: sha256(props),
          captionMode,
          ...(artworkReceipt ? { standardArchitecture: artworkReceipt } : {}),
          method: expected
            ? "approved-workflow-snapshot"
            : "explicit-cli-approve",
        },
        null,
        2,
      ) + "\n",
      { mode: 0o600 },
    );
    const captions = videoCaptions(manifest);
    await writeFile(resolve(temporary, "captions.srt"), captions.srt, {
      mode: 0o600,
    });
    await writeFile(resolve(temporary, "captions.vtt"), captions.vtt, {
      mode: 0o600,
    });
    const pending = resolve(temporary, "video.mp4");
    const started = performance.now();
    const render = spawnSync(
      "pnpm",
      [
        "--filter",
        "@framepilot/video",
        "exec",
        "remotion",
        "render",
        "src/entry.ts",
        compositionId,
        pending,
        "--props=" + propsPath,
        "--public-dir=" + staging,
        "--codec=h264",
        "--audio-codec=aac",
        "--pixel-format=yuv420p",
        "--concurrency=" + config.renderConcurrency,
        "--disallow-parallel-encoding",
        ...(process.env.REMOTION_BROWSER_EXECUTABLE
          ? ["--browser-executable=" + process.env.REMOTION_BROWSER_EXECUTABLE]
          : []),
      ],
      {
        cwd: root,
        stdio: "inherit",
        timeout: deadlines.renderMs,
        killSignal: "SIGKILL",
      },
    );
    if (render.error || render.status !== 0)
      throw new CliError(
        "Narrated Remotion render failed (exit " +
          (render.status ?? render.signal ?? "unavailable") +
          ").",
      );
    const renderElapsedMs = Math.round(performance.now() - started);
    if (masterAudio) {
      const mastered = resolve(temporary, "video-mastered.mp4");
      const audioMastering = masterNarratedExport(root, pending, mastered, manifest, config);
      await rename(mastered, pending);
      const approvalPath = resolve(temporary, "approval.json");
      const approval = JSON.parse(await readFile(approvalPath, "utf8")) as Record<string, unknown>;
      await writeFile(approvalPath, JSON.stringify({ ...approval, audioMastering }, null, 2) + "\n", { mode: 0o600 });
    }
    const probe = spawnSync(
      config.ffprobePath,
      [
        "-v",
        "error",
        ...localMediaInputOptions("mov"),
        "-show_entries",
        "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames,duration,start_time,sample_rate,channels:format=duration",
        "-of",
        "json",
        pending,
      ],
      { encoding: "utf8", timeout: 15000, maxBuffer: 1024 * 1024 },
    );
    if (probe.error || probe.status !== 0)
      throw new CliError("Narrated FFprobe failed.");
    const report = JSON.parse(probe.stdout) as unknown;
    const verified = verifyNarratedProbe(report, manifest);
    const decode = spawnSync(
      config.ffmpegPath,
      [
        "-nostdin",
        "-hide_banner",
        "-v",
        "info",
        "-xerror",
        ...localMediaInputOptions("mov"),
        "-i",
        pending,
        "-map",
        "0:a:0",
        "-af",
        "volumedetect",
        "-f",
        "null",
        "-",
      ],
      {
        encoding: "utf8",
        timeout: deadlines.decodeMs,
        maxBuffer: 2 * 1024 * 1024,
      },
    );
    const peak = /max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(
      decode.stderr ?? "",
    );
    if (decode.error || decode.status !== 0 || !peak || Number(peak[1]) <= -60)
      throw new CliError(
        "Rendered AAC audio failed decoding or is effectively silent.",
      );
    await writeFile(
      resolve(temporary, "ffprobe.json"),
      JSON.stringify(report, null, 2) + "\n",
      { mode: 0o600 },
    );
    await writeFile(
      resolve(temporary, "verification.json"),
      JSON.stringify(
        { ...verified, renderElapsedMs, decodedPeakDbfs: Number(peak[1]) },
        null,
        2,
      ) + "\n",
      { mode: 0o600 },
    );
    await rm(staging, { recursive: true, force: true });
    await rename(temporary, output);
    temporary = undefined;
    console.log(
      JSON.stringify(
        {
          status: "rendered",
          output: resolve(output, "video.mp4"),
          srtPath: resolve(output, "captions.srt"),
          vttPath: resolve(output, "captions.vtt"),
          manifestSha256: hash,
          captionMode,
          ...verified,
          renderElapsedMs,
          decodedPeakDbfs: Number(peak[1]),
        },
        null,
        2,
      ),
    );
  } finally {
    if (temporary) await rm(temporary, { recursive: true, force: true });
    await rm(lock, { recursive: true, force: true });
  }
}

export function reportNarratedError(error: unknown) {
  console.error(
    error instanceof CliError || error instanceof AssetError
      ? error.message
      : error instanceof Error
        ? error.message
        : "Narrated rendering failed.",
  );
  process.exitCode = 1;
}
