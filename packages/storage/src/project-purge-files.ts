import { createHash } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { lstat, open, readdir, realpath, rmdir, unlink } from "node:fs/promises";
import { basename, isAbsolute, join } from "node:path";

// Only the known standard export bundle is eligible. No recursive removal,
// arbitrary relative paths, directories supplied by browsers, or asset GC.
const names = new Set([
  "approval.json", "captions.srt", "captions.vtt", "ffprobe.json",
  "manifest.json", "render-props.json", "verification.json", "video.mp4",
]);
export type PurgeFile = {
  exportId: string;
  name: string;
  sizeBytes: number;
  sha256: string;
};
const idPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const absent = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
const unsafe = () => new Error("Unsafe or changed export files; no unverified file was removed.");
const same = (a: Stats, b: Stats) =>
  a.dev === b.dev && a.ino === b.ino && a.size === b.size &&
  a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs && b.isFile() && b.nlink === 1;

export async function purgeRoot(dataDir: string) {
  if (!isAbsolute(dataDir)) throw unsafe();
  const root = await realpath(dataDir);
  if (!(await lstat(root)).isDirectory()) throw unsafe();
  return root;
}
async function directory(path: string, device: number): Promise<boolean> {
  try {
    const info = await lstat(path);
    if (!info.isDirectory() || info.isSymbolicLink() || info.dev !== device ||
        (await realpath(path)) !== path) throw unsafe();
    return true;
  } catch (error) {
    if (absent(error)) return false;
    throw error;
  }
}
async function folder(root: string, exportId: string): Promise<string | null> {
  if (!idPattern.test(exportId) || (await purgeRoot(root)) !== root) throw unsafe();
  const device = (await lstat(root)).dev;
  const parent = join(root, "exports");
  if (!(await directory(parent, device))) return null;
  const path = join(parent, exportId);
  return (await directory(path, device)) ? path : null;
}
async function fingerprint(path: string, device: number) {
  const before = await lstat(path);
  if (!before.isFile() || before.nlink !== 1 || before.dev !== device ||
      before.size < 0 || before.size > (basename(path) === "video.mp4" ? 512 * 1024 * 1024 : 2 * 1024 * 1024) || !Number.isSafeInteger(before.size)) throw unsafe();
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!same(before, await handle.stat())) throw unsafe();
    const hash = createHash("sha256");
    for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk);
    if (!same(before, await handle.stat()) || !same(before, await lstat(path))) throw unsafe();
    return { sizeBytes: before.size, sha256: hash.digest("hex"), before };
  } finally { await handle.close(); }
}
export function validatePurgeFile(value: PurgeFile) {
  if (!idPattern.test(value.exportId) || !names.has(value.name) ||
      !Number.isSafeInteger(value.sizeBytes) || value.sizeBytes < 0 ||
      !/^[a-f0-9]{64}$/.test(value.sha256)) throw unsafe();
}
export async function inspectPurgeExport(root: string, exportId: string): Promise<PurgeFile[]> {
  const path = await folder(root, exportId);
  if (!path) return [];
  const device = (await lstat(path)).dev;
  const entries = (await readdir(path)).sort();
  if (entries.some((name) => !names.has(name))) throw unsafe();
  const result: PurgeFile[] = [];
  for (const name of entries) {
    const { sizeBytes, sha256 } = await fingerprint(join(path, name), device);
    result.push({ exportId, name, sizeBytes, sha256 });
  }
  return result;
}
// All remaining files are checked against the committed plan before any
// unlink. Previously removed files are allowed when retrying after interruption.
export async function cleanPurgeExport(root: string, exportId: string, files: PurgeFile[]) {
  if (files.some((file) => file.exportId !== exportId) ||
      new Set(files.map((file) => file.name)).size !== files.length) throw unsafe();
  files.forEach(validatePurgeFile);
  const path = await folder(root, exportId);
  if (!path) return;
  const device = (await lstat(path)).dev;
  const checked: { name: string; before: Stats }[] = [];
  for (const name of await readdir(path)) {
    const expected = files.find((file) => file.name === name);
    if (!expected) throw unsafe();
    const actual = await fingerprint(join(path, name), device);
    if (actual.sizeBytes !== expected.sizeBytes || actual.sha256 !== expected.sha256) throw unsafe();
    checked.push({ name, before: actual.before });
  }
  for (const { name, before } of checked) {
    if ((await folder(root, exportId)) !== path || !same(before, await lstat(join(path, name)))) throw unsafe();
    await unlink(join(path, name));
  }
  // Only an empty, already validated bundle can be removed.
  await rmdir(path);
}
