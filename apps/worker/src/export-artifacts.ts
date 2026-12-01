import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, mkdir, readdir, readFile, rm, statfs } from "node:fs/promises";
import { resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { VideoManifestSchema, type VideoManifest } from "@framepilot/schemas";
import {
  manifestHash,
  renderAttemptId,
  type ExportArtifactMetadata,
} from "@framepilot/storage";
import { verifyNarratedProbe } from "../../cli/src/narrated-render.ts";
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
    if (space.bavail * space.bsize < 1024 ** 3)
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
export async function fingerprintExport(path: string, signal?: AbortSignal) {
  await directory(path);
  const names = (await readdir(path)).sort();
  if (names.join("|") !== [...EXPORT_FILES].sort().join("|"))
    throw new Error("Unexpected export files.");
  const files: ExportArtifactMetadata["files"] = {};
  for (const name of EXPORT_FILES) {
    signal?.throwIfAborted();
    const file = resolve(path, name);
    const before = await lstat(file);
    if (
      !before.isFile() ||
      before.isSymbolicLink() ||
      before.nlink !== 1 ||
      before.size <= 0 ||
      before.size > (name === "video.mp4" ? MAX_VIDEO_BYTES : MAX_OTHER_BYTES)
    )
      throw new Error("Invalid export artifact.");
    const hash = createHash("sha256");
    let bytes = 0;
    for await (const chunk of createReadStream(file)) {
      signal?.throwIfAborted();
      bytes += (chunk as Buffer).length;
      if (bytes > before.size) throw new Error("Export changed while hashing.");
      hash.update(chunk as Buffer);
    }
    const after = await lstat(file);
    if (
      bytes !== before.size ||
      after.size !== before.size ||
      after.ino !== before.ino ||
      after.dev !== before.dev ||
      after.mtimeMs !== before.mtimeMs ||
      after.ctimeMs !== before.ctimeMs
    )
      throw new Error("Export changed while hashing.");
    files[name] = { sizeBytes: bytes, sha256: hash.digest("hex") };
  }
  return files;
}
export async function verifyExport(
  path: string,
  manifest: VideoManifest,
  expectedHash: string,
  config: { ffprobePath: string; ffmpegPath: string },
  signal: AbortSignal,
): Promise<ExportArtifactMetadata> {
  const files = await fingerprintExport(path, signal);
  const stored = VideoManifestSchema.parse(
    JSON.parse(await readFile(resolve(path, "manifest.json"), "utf8")),
  );
  if (
    manifestHash(stored) !== expectedHash ||
    manifestHash(manifest) !== expectedHash
  )
    throw new Error("Export snapshot mismatch.");
  const report = await run(
    config.ffprobePath,
    [
      "-v",
      "error",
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
    { cwd: path, signal, timeoutMs: 120000 },
  );
  const info = JSON.parse(
    await readFile(resolve(path, "verification.json"), "utf8"),
  ) as { renderElapsedMs?: unknown; decodedPeakDbfs?: unknown };
  const elapsed = info.renderElapsedMs,
    peak = info.decodedPeakDbfs;
  if (
    typeof elapsed !== "number" ||
    !Number.isSafeInteger(elapsed) ||
    elapsed < 0 ||
    elapsed > 1100000 ||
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
    schemaVersion: 1,
    manifestSha256: expectedHash,
    files,
    video,
    renderElapsedMs: elapsed,
    decodedPeakDbfs: peak,
  };
}
