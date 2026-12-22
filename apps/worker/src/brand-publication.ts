import { randomUUID } from "node:crypto";
import { lstat, mkdir, rename, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { BrandRenderQueue, renderAttemptId } from "@framepilot/storage";
import {
  prepareBrandExport,
  type BrandAttemptOptions,
} from "./brand-render-attempt.ts";
import { fingerprintExport } from "./export-artifacts.ts";
import { PermanentJobError, type JobHandler } from "./worker.ts";

export function brandAttemptPaths(dataDir: string, id: string) {
  const safe = renderAttemptId(id);
  const root = resolve(dataDir);
  const exports = resolve(root, "brand-exports");
  return {
    root,
    exports,
    pending: resolve(exports, ".pending-" + safe),
    target: resolve(exports, safe),
  };
}

async function directory(path: string) {
  try {
    const info = await lstat(path);
    if (!info.isDirectory() || info.isSymbolicLink())
      throw new Error("Unsafe branded artifact directory.");
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function parents(
  paths: ReturnType<typeof brandAttemptPaths>,
  create: boolean,
) {
  if (create) {
    await mkdir(paths.root, { recursive: true, mode: 0o700 });
    if (!(await directory(paths.root)))
      throw new Error("Missing branded data root.");
    try {
      await mkdir(paths.exports, { mode: 0o700 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  return (await directory(paths.root)) && (await directory(paths.exports));
}

async function absent(path: string) {
  try {
    await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  throw new Error("Brand attempt destination already exists.");
}

export async function cleanBrandAttempt(
  dataDir: string,
  id: string,
  published: boolean,
) {
  const paths = brandAttemptPaths(dataDir, id);
  if (!(await parents(paths, false))) return;
  // Validate both deletion candidates before removing either. Published
  // targets are never removed, including after an ambiguous DB commit.
  const pending = await directory(paths.pending);
  const target = !published && (await directory(paths.target));
  if (pending) await rm(paths.pending, { recursive: true, force: true });
  if (target) await rm(paths.target, { recursive: true, force: true });
}

type Config = Omit<BrandAttemptOptions, "directory" | "signal">;

export function brandRenderHandler(
  brand: BrandRenderQueue,
  config: () => Config,
): JobHandler {
  return async ({ job, signal, progress }) => {
    if (job.input.kind !== "render-brand")
      throw new PermanentJobError("Wrong brand render job.");
    const input = job.input;
    const snapshot = await brand.snapshot(job);
    const options = config();
    const id = randomUUID();
    const paths = brandAttemptPaths(options.dataDir, id);
    signal.throwIfAborted();
    if (!(await parents(paths, true)))
      throw new Error("Missing branded export parent.");
    await absent(paths.pending);
    await absent(paths.target);
    await brand.register(job, id);
    await progress(5);
    const metadata = await prepareBrandExport(snapshot, input.captionMode, {
      ...options,
      directory: paths.pending,
      signal,
      progress,
    });
    signal.throwIfAborted();
    await progress(95);

    // All work after the handler returns is fenced by Queue.complete's
    // transaction. The attempt row is locked before rename. If rename or
    // commit fails, reconciliation owns removal; never guess commit outcome.
    return async (client, completed) => {
      if (!(await parents(paths, false)))
        throw new Error("Missing branded export parent.");
      await absent(paths.target);
      const files = await fingerprintExport(paths.pending, signal);
      if (!isDeepStrictEqual(files, metadata.files))
        throw new Error("Brand artifacts changed before publication.");
      await brand.recordExport(client, job, completed, id, metadata);
      await rename(paths.pending, paths.target);
    };
  };
}
