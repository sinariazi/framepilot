import { createHash } from "node:crypto";
import { brandVideoCaptions } from "@framepilot/video/brand-captions";
import { brandCompositionInputs } from "@framepilot/video/brand-composition-contracts";
import type { CaptionMode } from "@framepilot/video/contracts";
import { constants, type Stats } from "node:fs";
import { lstat, mkdir, open, readdir, rm, statfs } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  BrandRenderPlanSchema,
  type BrandRenderPlan,
  VideoManifestSchema,
  MAX_RENDER_ELAPSED_MS,
  narratedRenderDeadlines,
  type VideoManifest,
} from "@framepilot/schemas";
import { localMediaInputOptions } from "@framepilot/media";
import { MIN_RENDER_FREE_BYTES } from "@framepilot/runtime";
import {
  manifestHash,
  artifactHash,
  renderAttemptId,
  type ExportArtifactMetadata,
} from "@framepilot/storage";
import {
  verifyNarratedProbe,
  videoCaptions,
} from "../../cli/src/narrated-render.ts";
import { checkedAudioMastering } from "../../cli/src/audio-mastering.ts";
import { partitionModularManifest } from "../../cli/src/modular-render.ts";
import {
  standardArchitectureConcepts,
  verifyStandardArchitectureReceipt,
} from "../../cli/src/stage-standard-architecture.ts";
import { runSupervised } from "./process-supervisor.ts";

const run = promisify(execFile);
export const EXPORT_FILES = [
  "approval.json",
  "captions.srt",
  "captions.vtt",
  "ffprobe.json",
  "manifest.json",
  "render-props.json",
  "verification.json",
  "video.mp4",
] as const;
const MAX_VIDEO_BYTES = 512 * 1024 * 1024;
const MAX_OTHER_BYTES = 2 * 1024 * 1024;

export function attemptPaths(root: string, dataDir: string, id: string) {
  const safe = renderAttemptId(id);
  const workspaceData = resolve(root, "data"),
    dataRoot = resolve(dataDir),
    cli = resolve(workspaceData, "cli"),
    exports = resolve(dataRoot, "exports");
  return {
    workspaceData,
    dataRoot,
    cli,
    exports,
    directory: resolve(cli, safe),
    pending: resolve(exports, ".pending-" + safe),
    target: resolve(exports, safe),
  };
}
async function directory(path: string) {
  const info = await lstat(path);
  if (!info.isDirectory() || info.isSymbolicLink())
    throw new Error("Unsafe artifact directory.");
}
async function optionalDirectory(path: string) {
  try {
    await directory(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}
// Check each application-managed directory before descending into it.
// The repository root and configured data root are trusted operator inputs.
async function managedDirectory(path: string, create: boolean) {
  if (create) {
    try {
      await mkdir(path, { mode: 0o700 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  return optionalDirectory(path);
}

async function attemptParents(
  paths: ReturnType<typeof attemptPaths>,
  create: boolean,
) {
  const cli =
    (await managedDirectory(paths.workspaceData, create)) &&
    (await managedDirectory(paths.cli, create));
  // Only the operator-configured root may be created recursively.
  if (create) await mkdir(paths.dataRoot, { recursive: true, mode: 0o700 });
  const exports = await managedDirectory(paths.exports, create);
  return { cli, exports };
}

export async function prepareAttempt(paths: ReturnType<typeof attemptPaths>) {
  const parents = await attemptParents(paths, true);
  if (!parents.cli || !parents.exports)
    throw new Error("Missing artifact directory.");
  for (const parent of [paths.cli, paths.exports]) {
    const space = await statfs(parent);
    if (space.bavail * space.bsize < MIN_RENDER_FREE_BYTES)
      throw new Error("Insufficient render disk space.");
  }
  await mkdir(paths.directory, { mode: 0o700 });
}
async function removeDirectory(path: string) {
  if (await optionalDirectory(path))
    await rm(path, { recursive: true, force: true });
}
export async function cleanAttempt(
  paths: ReturnType<typeof attemptPaths>,
  published: boolean,
) {
  // Validate both parent chains before deleting anything.
  const parents = await attemptParents(paths, false);
  if (parents.cli) await removeDirectory(paths.directory);
  if (parents.exports) {
    await removeDirectory(paths.pending);
    if (!published) await removeDirectory(paths.target);
  }
}
function sameFile(a: Stats, b: Stats) {
  return (
    a.isFile() &&
    b.isFile() &&
    a.nlink === 1 &&
    b.nlink === 1 &&
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.mtimeMs === b.mtimeMs &&
    a.ctimeMs === b.ctimeMs
  );
}

async function inspectArtifact(
  file: string,
  limit: number,
  signal?: AbortSignal,
  capture = false,
) {
  signal?.throwIfAborted();
  const before = await lstat(file);
  if (
    !before.isFile() ||
    before.isSymbolicLink() ||
    before.nlink !== 1 ||
    !Number.isSafeInteger(before.size) ||
    before.size <= 0 ||
    before.size > limit
  )
    throw new Error("Invalid export artifact.");
  const handle = await open(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    if (!sameFile(before, await handle.stat()))
      throw new Error("Export changed before hashing.");
    const hash = createHash("sha256");
    const chunk = Buffer.alloc(64 * 1024);
    // Only small JSON metadata is captured; video stays streaming and bounded.
    const content = capture ? Buffer.alloc(before.size) : undefined;
    let offset = 0;
    while (offset < before.size) {
      signal?.throwIfAborted();
      const { bytesRead } = await handle.read(
        chunk,
        0,
        Math.min(chunk.length, before.size - offset),
        offset,
      );
      if (!bytesRead) throw new Error("Export changed while hashing.");
      const bytes = chunk.subarray(0, bytesRead);
      hash.update(bytes);
      content?.set(bytes, offset);
      offset += bytesRead;
    }
    signal?.throwIfAborted();
    if (
      !sameFile(before, await handle.stat()) ||
      !sameFile(before, await lstat(file))
    )
      throw new Error("Export changed while hashing.");
    return {
      fingerprint: { sizeBytes: offset, sha256: hash.digest("hex") },
      content,
    };
  } finally {
    await handle.close();
  }
}

async function inspectExport(
  path: string,
  signal?: AbortSignal,
  captureMetadata: readonly string[] = [],
) {
  // The configured data root is trusted, but its exports child is not.
  await directory(dirname(path));
  await directory(path);
  const names = (await readdir(path)).sort();
  if (
    names.length !== EXPORT_FILES.length ||
    names.some((name, index) => name !== EXPORT_FILES[index])
  )
    throw new Error("Unexpected export files.");
  const files: ExportArtifactMetadata["files"] = {};
  const metadata = new Map<string, Buffer>();
  for (const name of EXPORT_FILES) {
    const result = await inspectArtifact(
      resolve(path, name),
      name === "video.mp4" ? MAX_VIDEO_BYTES : MAX_OTHER_BYTES,
      signal,
      captureMetadata.includes(name),
    );
    files[name] = result.fingerprint;
    if (result.content) metadata.set(name, result.content);
  }
  await directory(dirname(path));
  await directory(path);
  return { files, metadata };
}

export async function fingerprintExport(path: string, signal?: AbortSignal) {
  return (await inspectExport(path, signal)).files;
}

function capturedJson(metadata: Map<string, Buffer>, name: string): unknown {
  const bytes = metadata.get(name);
  if (!bytes) throw new Error("Missing verified export metadata.");
  return JSON.parse(bytes.toString("utf8")) as unknown;
}

export async function verifyExport(
  path: string,
  manifest: VideoManifest,
  expectedHash: string,
  config: { ffprobePath: string; ffmpegPath: string },
  signal: AbortSignal,
  mode: "standard" | "modular" = "standard",
  requireMastered = false,
): Promise<ExportArtifactMetadata> {
  const inspected = await inspectExport(
    path,
    signal,
    mode === "modular" || requireMastered
      ? EXPORT_FILES.filter((name) => name !== "video.mp4")
      : ["manifest.json", "verification.json", "approval.json"],
  );
  const { metadata } = inspected;
  const stored = VideoManifestSchema.parse(
    capturedJson(metadata, "manifest.json"),
  );
  if (
    manifestHash(stored) !== expectedHash ||
    manifestHash(manifest) !== expectedHash
  )
    throw new Error("Export snapshot mismatch.");
  if (mode === "standard" && standardArchitectureConcepts(manifest).length) {
    const approval = capturedJson(metadata, "approval.json") as Record<
      string,
      unknown
    > | null;
    verifyStandardArchitectureReceipt(manifest, approval?.standardArchitecture);
  }
  if (mode === "modular") {
    const { files } = inspected;
    const { episodes } = partitionModularManifest(manifest);
    const approval = capturedJson(metadata, "approval.json") as Record<
      string,
      unknown
    > | null;
    const hashes = approval?.episodeVideoSha256;
    if (
      !approval ||
      approval.method !== "approved-modular-workflow-snapshot" ||
      approval.captionMode !== "burned-in" ||
      approval.manifestSha256 !== files["manifest.json"]!.sha256 ||
      approval.propsSha256 !== files["render-props.json"]!.sha256 ||
      approval.videoSha256 !== files["video.mp4"]!.sha256 ||
      artifactHash(approval.episodeManifestSha256) !==
        artifactHash(episodes.map((item) => item.hash)) ||
      !Array.isArray(hashes) ||
      hashes.length !== episodes.length ||
      hashes.some(
        (value) => typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value),
      ) ||
      approval.sampleRate !== 24000 ||
      approval.samples !==
        (manifest.durationInFrames * 24000) / manifest.format.fps
    )
      throw new Error("Modular export approval mismatch.");
    if (standardArchitectureConcepts(manifest).length) {
      const receipts = approval.episodeStandardArchitecture;
      if (!Array.isArray(receipts) || receipts.length !== episodes.length)
        throw Error("Missing modular standard artwork receipts");
      episodes.forEach((episode, index) =>
        verifyStandardArchitectureReceipt(episode.manifest, receipts[index]),
      );
    }
    if (
      artifactHash(capturedJson(metadata, "render-props.json")) !==
      artifactHash({ manifest, captionMode: "burned-in" })
    )
      throw new Error("Modular render props mismatch.");
    const captions = videoCaptions(manifest);
    if (
      metadata.get("captions.srt")?.toString("utf8") !== captions.srt ||
      metadata.get("captions.vtt")?.toString("utf8") !== captions.vtt
    )
      throw new Error("Modular subtitle artifact mismatch.");
  }
  const approved = capturedJson(metadata, "approval.json") as Record<string, unknown> | null;
  if (requireMastered && mode === "standard") {
    const { files } = inspected;
    if (
      !approved ||
      approved.method !== "approved-workflow-snapshot" ||
      approved.captionMode !== "burned-in" ||
      approved.manifestSha256 !== files["manifest.json"]!.sha256 ||
      approved.propsSha256 !== files["render-props.json"]!.sha256 ||
      artifactHash(capturedJson(metadata, "render-props.json")) !==
        artifactHash({ manifest, captionMode: "burned-in" })
    ) throw new Error("Standard mastered export approval or render props mismatch.");
    const captions = videoCaptions(manifest);
    if (
      metadata.get("captions.srt")?.toString("utf8") !== captions.srt ||
      metadata.get("captions.vtt")?.toString("utf8") !== captions.vtt
    ) throw new Error("Standard mastered subtitle artifact mismatch.");
  }
  const receipt = requireMastered || approved?.audioMastering !== undefined
    ? checkedAudioMastering(approved?.audioMastering, manifest, inspected.files["video.mp4"]!.sha256)
    : undefined;
  const media = await verifyExportMedia(
    path,
    manifest,
    config,
    signal,
    inspected,
  );
  if (receipt) {
    if (receipt.channels !== media.video.audioChannels || receipt.sampleRate !== media.video.audioSampleRate)
      throw new Error("Mastered audio stream differs from receipt.");
  }
  if (mode === "modular" || requireMastered) {
    const recorded = verifyNarratedProbe(
      capturedJson(metadata, "ffprobe.json"),
      manifest,
    );
    if (
      artifactHash(recorded) !== artifactHash(media.video) ||
      artifactHash(capturedJson(metadata, "verification.json")) !==
        artifactHash({
          ...media.video,
          renderElapsedMs: media.renderElapsedMs,
          decodedPeakDbfs: media.decodedPeakDbfs,
        })
    )
      throw new Error(mode === "modular" ? "Modular probe or verification artifact mismatch." : "Standard mastered probe or verification artifact mismatch.");
  }
  return {
    schemaVersion: 1,
    manifestSha256: expectedHash,
    files: media.files,
    video: media.video,
    renderElapsedMs: media.renderElapsedMs,
    decodedPeakDbfs: media.decodedPeakDbfs,
  };
}

export function checkedBrandExportPlan(
  input: unknown,
  expectedHash: string,
  captionMode: CaptionMode,
): BrandRenderPlan {
  if (captionMode !== "burned-in" && captionMode !== "sidecar")
    throw new Error("Invalid brand caption mode.");
  const plan = BrandRenderPlanSchema.parse(input);
  if (artifactHash(plan) !== expectedHash)
    throw new Error("Frozen brand plan digest mismatch.");
  brandCompositionInputs(plan, captionMode);
  return plan;
}

export async function verifyBrandExport(
  path: string,
  input: unknown,
  expectedHash: string,
  captionMode: CaptionMode,
  config: { ffprobePath: string; ffmpegPath: string },
  signal: AbortSignal,
) {
  const plan = checkedBrandExportPlan(input, expectedHash, captionMode);
  const inspected = await inspectExport(
    path,
    signal,
    EXPORT_FILES.filter((name) => name !== "video.mp4"),
  );
  const { metadata, files } = inspected;
  checkedBrandExportPlan(
    capturedJson(metadata, "manifest.json"),
    expectedHash,
    captionMode,
  );
  if (
    artifactHash(capturedJson(metadata, "render-props.json")) !==
    artifactHash({ plan, captionMode })
  )
    throw new Error("Brand render props mismatch.");
  const approval = capturedJson(metadata, "approval.json");
  const standardArchitecture = verifyStandardArchitectureReceipt(
    plan.content,
    (approval as Record<string, unknown> | null)?.standardArchitecture,
  );
  if (
    artifactHash(approval) !==
    artifactHash({
      method: "frozen-brand-plan",
      brandPlanSha256: expectedHash,
      manifestSha256: files["manifest.json"]!.sha256,
      propsSha256: files["render-props.json"]!.sha256,
      captionMode,
      ...(standardArchitecture ? { standardArchitecture } : {}),
    })
  )
    throw new Error("Brand export approval mismatch.");
  const captions = brandVideoCaptions(plan);
  for (const [name, content] of [
    ["captions.srt", captions.srt],
    ["captions.vtt", captions.vtt],
  ] as const)
    if (metadata.get(name)?.toString("utf8") !== content)
      throw new Error("Brand subtitle artifact mismatch.");
  const timing = {
    format: plan.content.format,
    durationInFrames: plan.durationInFrames,
  };
  const recorded = verifyNarratedProbe(
    capturedJson(metadata, "ffprobe.json"),
    timing,
  );
  const media = await verifyExportMedia(
    path,
    timing,
    config,
    signal,
    inspected,
  );
  if (artifactHash(recorded) !== artifactHash(media.video))
    throw new Error("Brand probe artifact mismatch.");
  if (
    artifactHash(capturedJson(metadata, "verification.json")) !==
    artifactHash({
      ...media.video,
      renderElapsedMs: media.renderElapsedMs,
      decodedPeakDbfs: media.decodedPeakDbfs,
    })
  )
    throw new Error("Brand verification artifact mismatch.");
  return {
    ...media,
    brandPlanSha256: expectedHash,
    captionMode,
  };
}

async function verifyExportMedia(
  path: string,
  manifest: Pick<VideoManifest, "format" | "durationInFrames">,
  config: { ffprobePath: string; ffmpegPath: string },
  signal: AbortSignal,
  { files, metadata }: Awaited<ReturnType<typeof inspectExport>>,
) {
  const report = await run(
    config.ffprobePath,
    [
      "-v",
      "error",
      ...localMediaInputOptions("mov"),
      "-show_entries",
      "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames,duration,start_time,sample_rate,channels:format=duration",
      "-of",
      "json",
      resolve(path, "video.mp4"),
    ],
    {
      encoding: "utf8",
      signal,
      timeout: 15000,
      maxBuffer: 1024 * 1024,
      killSignal: "SIGKILL",
    },
  );
  const video = verifyNarratedProbe(JSON.parse(report.stdout), manifest);
  // Decode the actual video and audio streams, not just container metadata.
  await runSupervised(
    config.ffmpegPath,
    [
      "-nostdin",
      "-v",
      "error",
      "-xerror",
      ...localMediaInputOptions("mov"),
      "-i",
      resolve(path, "video.mp4"),
      "-map",
      "0:v:0",
      "-map",
      "0:a:0",
      "-f",
      "null",
      "-",
    ],
    {
      cwd: path,
      signal,
      timeoutMs: narratedRenderDeadlines(manifest.durationInFrames).decodeMs,
    },
  );
  const reportMetadata = capturedJson(metadata, "verification.json");
  if (
    !reportMetadata ||
    typeof reportMetadata !== "object" ||
    Array.isArray(reportMetadata)
  )
    throw new Error("Invalid render verification metadata.");
  const info = reportMetadata as {
    renderElapsedMs?: unknown;
    decodedPeakDbfs?: unknown;
  };
  const elapsed = info.renderElapsedMs,
    peak = info.decodedPeakDbfs;
  if (
    typeof elapsed !== "number" ||
    !Number.isSafeInteger(elapsed) ||
    elapsed < 0 ||
    elapsed > MAX_RENDER_ELAPSED_MS ||
    typeof peak !== "number" ||
    !Number.isFinite(peak) ||
    peak <= -60 ||
    peak > 0
  )
    throw new Error("Invalid render verification metadata.");
  // Detect changes during probing/decoding before publishing.
  const final = await fingerprintExport(path, signal);
  if (JSON.stringify(files) !== JSON.stringify(final))
    throw new Error("Export changed during verification.");
  return {
    schemaVersion: 1 as const,
    files,
    video,
    renderElapsedMs: elapsed,
    decodedPeakDbfs: peak,
  };
}
