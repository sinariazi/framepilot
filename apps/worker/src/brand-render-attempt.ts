import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, rm, statfs, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { isDeepStrictEqual, promisify } from "node:util";
import {
  LocalAssetStore,
  inspectPcmWav,
  localMediaInputOptions,
  stageVerifiedIllustrations,
} from "@framepilot/media";
import { MIN_RENDER_FREE_BYTES } from "@framepilot/runtime";
import { narratedRenderDeadlines } from "@framepilot/schemas";
import {
  BRAND_COMPOSITION_ID,
  brandCompositionInputs,
} from "@framepilot/video/brand-composition-contracts";
import { brandVideoCaptions } from "@framepilot/video/brand-captions";
import {
  narrationFileName,
  type CaptionMode,
} from "@framepilot/video/contracts";
import { verifyNarratedProbe } from "../../cli/src/narrated-render.ts";
import { stageStandardArchitecture } from "../../cli/src/stage-standard-architecture.ts";
import {
  checkedBrandExportPlan,
  verifyBrandExport,
} from "./export-artifacts.ts";
import { runSupervised } from "./process-supervisor.ts";
import { renderProgressReader } from "./render-progress.ts";

const run = promisify(execFile);
const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

export type BrandAttemptOptions = {
  root: string;
  dataDir: string;
  directory: string;
  ffmpegPath: string;
  ffprobePath: string;
  renderConcurrency: number;
  signal: AbortSignal;
  progress?: (value: number) => Promise<void>;
};

// Trusted caller supplies a fresh, unpublished attempt path. This function
// neither registers a queue job nor publishes an export. Never pass a final
// export directory or an existing attempt.
export async function prepareBrandExport(
  snapshot: { plan: unknown; sha256: string },
  captionMode: CaptionMode,
  options: BrandAttemptOptions,
) {
  const { signal, directory, root } = options;
  signal.throwIfAborted();
  const plan = checkedBrandExportPlan(
    snapshot.plan,
    snapshot.sha256,
    captionMode,
  );
  const { visuals, narration } = brandCompositionInputs(plan, captionMode);
  if (!narration) throw new Error("Missing brand narration.");
  if (!isAbsolute(directory) || resolve(directory) !== directory)
    throw new Error("Expected an absolute normalized attempt path.");
  const parent = await lstat(dirname(directory));
  if (!parent.isDirectory() || parent.isSymbolicLink())
    throw new Error("Unsafe brand attempt parent.");
  const space = await statfs(dirname(directory));
  if (space.bavail * space.bsize < MIN_RENDER_FREE_BYTES)
    throw new Error("Insufficient render disk space.");
  if (
    !Number.isSafeInteger(options.renderConcurrency) ||
    options.renderConcurrency < 1 ||
    options.renderConcurrency > 8
  )
    throw new Error("Invalid render concurrency.");
  const deadlines = narratedRenderDeadlines(plan.durationInFrames);
  // Exclusive creation happens outside cleanup scope: existing paths are
  // never removed on a failed duplicate call.
  await mkdir(directory, { mode: 0o700 });
  try {
    const staging = resolve(directory, "public");
    const store = await LocalAssetStore.create(options.dataDir);
    if (visuals.assets.length)
      await stageVerifiedIllustrations(
        store,
        visuals,
        staging,
        options.ffmpegPath,
      );
    signal.throwIfAborted();
    await mkdir(resolve(staging, "narration"), {
      recursive: true,
      mode: 0o700,
    });
    const artworkReceipt = await stageStandardArchitecture(
      root,
      plan.content,
      staging,
    );
    let stagedBytes = 0;
    for (const asset of narration.assets) {
      signal.throwIfAborted();
      const loaded = await store.read(asset.id);
      if (asset.kind !== "audio" || !isDeepStrictEqual(loaded.asset, asset))
        throw new Error("Frozen brand audio metadata mismatch.");
      const pcm = inspectPcmWav(loaded.bytes);
      if (
        pcm.sampleRate !== 24000 ||
        pcm.peak === 0 ||
        pcm.durationMs !== asset.durationMs
      )
        throw new Error("Invalid brand narration PCM.");
      stagedBytes += loaded.bytes.byteLength;
      if (stagedBytes > 128 * 1024 * 1024)
        throw new Error("Narration staging size exceeds 128 MiB.");
      await writeFile(
        resolve(staging, narrationFileName(asset.id)),
        loaded.bytes,
        { flag: "wx", mode: 0o600 },
      );
    }
    const write = (name: string, value: string) =>
      writeFile(resolve(directory, name), value, {
        flag: "wx",
        mode: 0o600,
      });
    const manifest = json(plan);
    const props = json({ plan, captionMode });
    await write("manifest.json", manifest);
    await write("render-props.json", props);
    await write(
      "approval.json",
      json({
        method: "frozen-brand-plan",
        brandPlanSha256: snapshot.sha256,
        manifestSha256: digest(manifest),
        propsSha256: digest(props),
        captionMode,
        ...(artworkReceipt ? { standardArchitecture: artworkReceipt } : {}),
      }),
    );
    const captions = brandVideoCaptions(plan);
    await write("captions.srt", captions.srt);
    await write("captions.vtt", captions.vtt);
    const video = resolve(directory, "video.mp4");
    const started = performance.now();
    await runSupervised(
      "pnpm",
      [
        "--filter",
        "@framepilot/video",
        "exec",
        "remotion",
        "render",
        "src/entry.ts",
        BRAND_COMPOSITION_ID,
        video,
        "--props=" + resolve(directory, "render-props.json"),
        "--public-dir=" + staging,
        "--codec=h264",
        "--audio-codec=aac",
        "--pixel-format=yuv420p",
        "--concurrency=" + options.renderConcurrency,
        "--disallow-parallel-encoding",
        ...(process.env.REMOTION_BROWSER_EXECUTABLE
          ? ["--browser-executable=" + process.env.REMOTION_BROWSER_EXECUTABLE]
          : []),
      ],
      {
        cwd: root,
        signal,
        timeoutMs: deadlines.renderMs,
        ...(options.progress
          ? {
              measuredProgress: {
                readLine: renderProgressReader([plan.durationInFrames]),
                publish: options.progress,
              },
            }
          : {}),
      },
    );
    await options.progress?.(90);
    const renderElapsedMs = Math.round(performance.now() - started);
    const probe = await run(
      options.ffprobePath,
      [
        "-v",
        "error",
        ...localMediaInputOptions("mov"),
        "-show_entries",
        "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames,duration,start_time,sample_rate,channels:format=duration",
        "-of",
        "json",
        video,
      ],
      {
        encoding: "utf8",
        signal,
        timeout: 15000,
        maxBuffer: 1024 * 1024,
        killSignal: "SIGKILL",
      },
    );
    const report: unknown = JSON.parse(probe.stdout);
    const verified = verifyNarratedProbe(report, {
      format: plan.content.format,
      durationInFrames: plan.durationInFrames,
    });
    const decode = await run(
      options.ffmpegPath,
      [
        "-nostdin",
        "-hide_banner",
        "-v",
        "info",
        "-xerror",
        ...localMediaInputOptions("mov"),
        "-i",
        video,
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
        signal,
        timeout: deadlines.decodeMs,
        maxBuffer: 2 * 1024 * 1024,
        killSignal: "SIGKILL",
      },
    );
    const peak = /max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(decode.stderr);
    if (!peak || Number(peak[1]) <= -60)
      throw new Error("Rendered brand narration is effectively silent.");
    await write("ffprobe.json", json(report));
    await write(
      "verification.json",
      json({ ...verified, renderElapsedMs, decodedPeakDbfs: Number(peak[1]) }),
    );
    await rm(staging, { recursive: true, force: true });
    const metadata = await verifyBrandExport(
      directory,
      plan,
      snapshot.sha256,
      captionMode,
      options,
      signal,
    );
    signal.throwIfAborted();
    return metadata;
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
