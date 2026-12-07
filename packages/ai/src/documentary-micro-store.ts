import { randomUUID } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  linkSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import {
  MicroSectionCheckpointSchema,
  type MicroSectionCheckpoint,
} from "./documentary-micro-section.ts";
import { AiError } from "./types.ts";

export function requirePrivateDirectory(path: string) {
  const resolved = resolve(path);
  const info = lstatSync(resolved);
  if (
    !info.isDirectory() ||
    realpathSync(resolved) !== resolved ||
    info.mode & 0o077
  )
    throw new AiError(
      "INVALID_REQUEST",
      "Expected a private checkpoint directory.",
    );
  return resolved;
}

export function sequence(value: MicroSectionCheckpoint) {
  if (
    value.plan.length > value.input.sceneCount ||
    (value.scenes.length > 0 && value.plan.length !== value.input.sceneCount) ||
    value.scenes.length > value.input.sceneCount ||
    value.scenes.some(
      (scene, index) => !scene.visual && index !== value.scenes.length - 1,
    )
  )
    throw new AiError(
      "INVALID_REQUEST",
      "Checkpoint has an incomplete prefix.",
    );
  return (
    value.plan.length +
    value.scenes.length +
    value.scenes.filter((scene) => scene.visual).length
  );
}

function same(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function requireExtension(
  previous: MicroSectionCheckpoint,
  next: MicroSectionCheckpoint,
) {
  if (
    !same(previous.input, next.input) ||
    next.plan.length < previous.plan.length ||
    previous.plan.some((item, index) => !same(item, next.plan[index])) ||
    sequence(next) !== sequence(previous) + 1 ||
    next.scenes.length < previous.scenes.length ||
    previous.scenes.some(
      (scene, index) =>
        !same(scene.narration, next.scenes[index]?.narration) ||
        (scene.visual !== undefined &&
          !same(scene.visual, next.scenes[index]?.visual)),
    )
  )
    throw new AiError(
      "INVALID_REQUEST",
      "Checkpoint must extend the accepted prefix.",
    );
}

function filename(index: number) {
  return "checkpoint-" + String(index).padStart(3, "0") + ".json";
}

export function syncDirectory(dir: string) {
  const fd = openSync(dir, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

// A single-writer detached benchmark store. Production must additionally
// enforce its existing DB job lease and hosted usage authorization fences.
export function openMicroCheckpointStore(path: string) {
  const dir = requirePrivateDirectory(path);
  const lock = join(dir, "micro-writer.lock");
  const lockFd = openSync(lock, "wx", 0o600);
  let latest: MicroSectionCheckpoint | undefined;
  let index = 0;
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    closeSync(lockFd);
    unlinkSync(lock);
    syncDirectory(dir);
  }
  try {
    const names = readdirSync(dir)
      .filter((name) => /^checkpoint-.*\.json$/.test(name))
      .sort();
    for (const name of names) {
      index++;
      if (name !== filename(index))
        throw new AiError(
          "INVALID_REQUEST",
          "Checkpoint sequence is incomplete.",
        );
      const path = join(dir, name);
      const info = lstatSync(path);
      if (!info.isFile() || info.mode & 0o077 || info.size > 2 * 1024 * 1024)
        throw new AiError("INVALID_REQUEST", "Unsafe checkpoint file.");
      const value = MicroSectionCheckpointSchema.parse(
        JSON.parse(readFileSync(path, "utf8")),
      );
      if (sequence(value) !== index)
        throw new AiError("INVALID_REQUEST", "Checkpoint sequence differs.");
      if (latest) requireExtension(latest, value);
      latest = value;
    }
  } catch (error) {
    close();
    throw error;
  }
  return {
    load() {
      if (closed)
        throw new AiError("INVALID_REQUEST", "Checkpoint store closed.");
      return latest ? structuredClone(latest) : undefined;
    },
    async save(input: MicroSectionCheckpoint) {
      if (closed)
        throw new AiError("INVALID_REQUEST", "Checkpoint store closed.");
      const value = MicroSectionCheckpointSchema.parse(input);
      const next = index + 1;
      if (sequence(value) !== next)
        throw new AiError("INVALID_REQUEST", "Checkpoint sequence differs.");
      if (latest) requireExtension(latest, value);
      const temp = join(dir, ".micro-" + randomUUID() + ".tmp");
      const fd = openSync(temp, "wx", 0o600);
      try {
        try {
          writeFileSync(fd, JSON.stringify(value, null, 2) + "\n");
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
        // Hard-link publication cannot overwrite a previously accepted stage.
        linkSync(temp, join(dir, filename(next)));
        syncDirectory(dir);
        index = next;
        latest = structuredClone(value);
      } finally {
        unlinkSync(temp);
      }
    },
    close,
  };
}
