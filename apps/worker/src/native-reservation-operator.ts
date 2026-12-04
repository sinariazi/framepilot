import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { open, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { promisify } from "node:util";
import {
  nativeGenerationLockStatus,
  nativeReservationToken,
  type nativeRunnerConfig,
} from "./native-illustration-runner.ts";

type Config = ReturnType<typeof nativeRunnerConfig>;
type Binding = {
  schemaVersion: 1;
  databaseName: string;
  databaseRole: string;
  databasePort: string;
  dataDir: string;
};
type OwnerRecord = Binding & { token: string };

export function requireNativeOperator(env: NodeJS.ProcessEnv) {
  if (env.FP_NATIVE_OPERATOR_ENABLED !== "1")
    throw new Error("Native operator commands are disabled.");
}

async function recordLocation(config: Config, path: string) {
  if (!isAbsolute(path))
    throw new Error("Expected an absolute private ownership record path.");
  const root = await realpath(config.dataDir);
  const parent = await realpath(dirname(path));
  const owner = await stat(parent);
  if (
    !owner.isDirectory() ||
    owner.uid !== process.getuid?.() ||
    (owner.mode & 0o077) !== 0 ||
    !(await stat(root)).isDirectory()
  )
    throw new Error("Expected an owner-only record directory.");
  const file = join(parent, basename(path));
  const fromData = relative(root, file);
  if (
    !fromData ||
    (!isAbsolute(fromData) &&
      fromData !== ".." &&
      !fromData.startsWith(".." + sep))
  )
    throw new Error("Ownership record must be outside the asset data root.");
  const binding: Binding = {
    schemaVersion: 1,
    databaseName: config.databaseName,
    databaseRole: config.databaseRole,
    databasePort: new URL(config.databaseUrl).port,
    dataDir: root,
  };
  return { file, parent, binding };
}

export async function createNativeOwnerRecord(config: Config, path: string) {
  const { file, parent, binding } = await recordLocation(config, path);
  const record: OwnerRecord = { ...binding, token: randomUUID() };
  const handle = await open(
    file,
    constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_EXCL |
      constants.O_NOFOLLOW,
    0o600,
  );
  try {
    await handle.writeFile(JSON.stringify(record) + "\n");
    await handle.sync();
  } finally {
    await handle.close();
  }
  // Persist the directory entry before attempting database acquisition.
  const directory = await open(parent, constants.O_RDONLY);
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
  return record.token;
}

export async function readNativeOwnerRecord(config: Config, path: string) {
  const { file, binding } = await recordLocation(config, path);
  const handle = await open(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = await handle.stat();
    if (
      !info.isFile() ||
      info.uid !== process.getuid?.() ||
      (info.mode & 0o077) !== 0 ||
      info.nlink !== 1 ||
      info.size < 1 ||
      info.size > 4096
    )
      throw new Error("Expected a bounded owner-only ownership record.");
    const buffer = Buffer.alloc(4097);
    let used = 0;
    while (used < buffer.length) {
      const { bytesRead } = await handle.read(
        buffer,
        used,
        buffer.length - used,
        null,
      );
      if (!bytesRead) break;
      used += bytesRead;
    }
    const after = await handle.stat();
    if (
      used !== info.size ||
      used > 4096 ||
      after.size !== info.size ||
      after.mtimeMs !== info.mtimeMs ||
      after.ctimeMs !== info.ctimeMs
    )
      throw new Error("Ownership record changed.");
    const record = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        buffer.subarray(0, used),
      ),
    ) as OwnerRecord;
    if (
      !record ||
      typeof record !== "object" ||
      Object.keys(record).length !== Object.keys(binding).length + 1 ||
      Object.entries(binding).some(
        ([key, value]) => record[key as keyof Binding] !== value,
      ) ||
      typeof record.token !== "string"
    )
      throw new Error("Ownership record binding mismatch.");
    return nativeReservationToken({ FP_NATIVE_WORKLOAD_TOKEN: record.token });
  } finally {
    await handle.close();
  }
}

// A negative listener observation is not proof of process quiescence. The
// operator must independently verify shutdown and exclude concurrent launch.
export async function assertNativeBoundaryClear(config: Config) {
  if ((await nativeGenerationLockStatus(config.dataDir)) !== "absent")
    throw new Error("Native generation lock requires operator investigation.");
  try {
    await promisify(execFile)(
      "/usr/sbin/lsof",
      ["-nP", "-iTCP:8188", "-sTCP:LISTEN", "-Fpfn"],
      { timeout: 10_000, maxBuffer: 64 * 1024 },
    );
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === 1 &&
      "stdout" in error &&
      error.stdout === "" &&
      "stderr" in error &&
      error.stderr === ""
    )
      return;
    throw new Error("Unable to confirm clear native listener.");
  }
  throw new Error("Native listener still present.");
}
