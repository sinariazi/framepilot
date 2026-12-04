import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, realpath, rmdir, stat } from "node:fs/promises";
import { basename, isAbsolute, join, resolve } from "node:path";
import { IllustrationGenerationRequestSchema } from "@framepilot/schemas";

export function nativeRunnerConfig(env: NodeJS.ProcessEnv) {
  if (env.FP_NATIVE_ILLUSTRATION_ENABLED !== "1")
    throw new Error("Native illustration runner is disabled.");
  const databaseUrl = env.FP_NATIVE_DATABASE_URL;
  const dataDir = env.FP_NATIVE_DATA_DIR;
  const ffmpegPath = env.FP_NATIVE_FFMPEG_PATH ?? "ffmpeg";
  let db: URL;
  try {
    db = new URL(databaseUrl ?? "");
  } catch {
    throw new Error("Explicit native database URL required.");
  }
  if (
    !["postgres:", "postgresql:"].includes(db.protocol) ||
    db.hostname !== "127.0.0.1" ||
    !db.username ||
    !db.password ||
    !/^\/[A-Za-z0-9_-]+$/.test(db.pathname) ||
    !db.port ||
    Number(db.port) < 1024 ||
    db.search ||
    db.hash ||
    !dataDir ||
    !isAbsolute(dataDir) ||
    resolve(dataDir) === "/" ||
    !ffmpegPath.trim()
  )
    throw new Error(
      "Explicit loopback database and absolute data directory required.",
    );
  return {
    databaseUrl: databaseUrl!,
    databaseName: db.pathname.slice(1),
    databaseRole: decodeURIComponent(db.username),
    dataDir,
    ffmpegPath,
  };
}

export function nativeReservationToken(env: NodeJS.ProcessEnv) {
  const token = env.FP_NATIVE_WORKLOAD_TOKEN;
  if (
    !token ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
      token,
    )
  )
    throw new Error("Explicit native workload reservation token required.");
  return token;
}

export function nativeModelConfig(env: NodeJS.ProcessEnv) {
  const checkpointPath = env.FP_NATIVE_CHECKPOINT_PATH;
  const checkpointSha256 = env.FP_NATIVE_CHECKPOINT_SHA256;
  const license = env.FP_NATIVE_CHECKPOINT_LICENSE;
  const origin = env.FP_NATIVE_COMFY_ORIGIN;
  if (
    !checkpointPath ||
    !isAbsolute(checkpointPath) ||
    !/^[a-zA-Z0-9][a-zA-Z0-9 _.-]*\.safetensors$/.test(
      basename(checkpointPath),
    ) ||
    basename(checkpointPath).includes("..") ||
    !checkpointSha256 ||
    !/^[a-f0-9]{64}$/.test(checkpointSha256) ||
    !license?.trim() ||
    license.length > 200 ||
    origin !== "http://127.0.0.1:8188"
  )
    throw new Error(
      "Explicit local checkpoint, digest, license and ComfyUI origin required.",
    );
  return { checkpointPath, checkpointSha256, license, origin };
}

export async function readNativePrompt(path: string) {
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size < 1 || info.size > 16384)
      throw new Error("Expected a bounded local JSON prompt file.");
    const buffer = Buffer.alloc(16385);
    let used = 0;
    while (used < buffer.length) {
      const { bytesRead } = await file.read(
        buffer,
        used,
        buffer.length - used,
        null,
      );
      if (!bytesRead) break;
      used += bytesRead;
    }
    if (used > 16384 || used !== info.size)
      throw new Error("Prompt file size changed.");
    return IllustrationGenerationRequestSchema.parse(
      JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(
          buffer.subarray(0, used),
        ),
      ),
    );
  } finally {
    await file.close();
  }
}

export async function verifyNativeCheckpoint(
  path: string,
  expected: string,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const before = await file.stat();
    if (!before.isFile() || before.size < 1)
      throw new Error("Expected a regular local checkpoint file.");
    const hash = createHash("sha256");
    for await (const chunk of file.createReadStream({ autoClose: false })) {
      signal?.throwIfAborted();
      hash.update(chunk);
    }
    const after = await file.stat();
    if (
      hash.digest("hex") !== expected ||
      before.size !== after.size ||
      before.mtimeMs !== after.mtimeMs ||
      before.ctimeMs !== after.ctimeMs
    )
      throw new Error("Checkpoint digest or file identity changed.");
  } finally {
    await file.close();
  }
}

// Observe the lock without creating a directory, following a lock symlink,
// removing a stale lock, or interpreting absence as permission to generate.
export async function nativeGenerationLockStatus(
  dataDir: string,
): Promise<"absent" | "present" | "unexpected"> {
  const root = await realpath(dataDir);
  if (!(await stat(root)).isDirectory())
    throw new Error("Expected an existing data directory.");
  try {
    const lock = await lstat(join(root, ".native-illustration.lock"));
    return lock.isDirectory() ? "present" : "unexpected";
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    )
      return "absent";
    throw error;
  }
}

// Exclusive lock for cooperating native runners sharing this data root.
// On any ambiguous failure retain the lock; no time-based re-submission.
export async function withNativeGenerationLock<T>(
  dataDir: string,
  run: () => Promise<T>,
): Promise<T> {
  const root = await realpath(dataDir);
  if (!(await stat(root)).isDirectory())
    throw new Error("Expected an existing data directory.");
  const path = join(root, ".native-illustration.lock");
  try {
    await mkdir(path, { mode: 0o700 });
  } catch {
    throw new Error(
      "Native generation lock unavailable; inspect before retrying.",
    );
  }
  const result = await run();
  await rmdir(path);
  return result;
}
