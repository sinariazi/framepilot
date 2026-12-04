import {
  mkdtemp,
  mkdir,
  lstat,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { brandAttemptPaths, cleanBrandAttempt } from "./brand-publication.ts";

const id = "e7046bfe-1234-4321-8765-123456789abc";
let root: string;

beforeEach(async () => {
  root = await mkdtemp(resolve(tmpdir(), "fp-brand-clean-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("brand publication filesystem boundaries", () => {
  it("uses a separate namespace and rejects traversal", () => {
    const paths = brandAttemptPaths(root, id);
    expect(paths.pending).toBe(
      resolve(root, "brand-exports", ".pending-" + id),
    );
    expect(paths.target).toBe(resolve(root, "brand-exports", id));
    expect(() => brandAttemptPaths(root, "../escape")).toThrow();
  });

  it("preserves published and unrelated files", async () => {
    const paths = brandAttemptPaths(root, id);
    await mkdir(paths.pending, { recursive: true });
    await mkdir(paths.target);
    await writeFile(resolve(paths.target, "video.mp4"), "published");
    await mkdir(resolve(root, "exports", id), { recursive: true });
    const legacy = resolve(root, "exports", id, "video.mp4");
    await writeFile(legacy, "legacy");
    await cleanBrandAttempt(root, id, true);
    await expect(lstat(paths.pending)).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(await readFile(resolve(paths.target, "video.mp4"), "utf8")).toBe(
      "published",
    );
    expect(await readFile(legacy, "utf8")).toBe("legacy");
    await cleanBrandAttempt(root, id, true);
  });

  it("removes both unpublished paths idempotently", async () => {
    const paths = brandAttemptPaths(root, id);
    await mkdir(paths.pending, { recursive: true });
    await mkdir(paths.target);
    await cleanBrandAttempt(root, id, false);
    await expect(lstat(paths.pending)).rejects.toMatchObject({
      code: "ENOENT",
    });
    await expect(lstat(paths.target)).rejects.toMatchObject({ code: "ENOENT" });
    await cleanBrandAttempt(root, id, false);
  });

  it("rejects a symlinked export parent before deleting anything", async () => {
    const paths = brandAttemptPaths(root, id);
    const other = resolve(root, "other");
    await mkdir(resolve(other, id), { recursive: true });
    await symlink(other, paths.exports);
    await expect(cleanBrandAttempt(root, id, false)).rejects.toThrow(/Unsafe/);
    expect((await lstat(resolve(other, id))).isDirectory()).toBe(true);
  });

  it("rejects a symlinked target and preserves pending files", async () => {
    const paths = brandAttemptPaths(root, id);
    await mkdir(paths.pending, { recursive: true });
    const other = resolve(root, "other");
    await mkdir(other);
    await symlink(other, paths.target);
    await expect(cleanBrandAttempt(root, id, false)).rejects.toThrow(/Unsafe/);
    expect((await lstat(paths.pending)).isDirectory()).toBe(true);
    expect((await lstat(other)).isDirectory()).toBe(true);
  });
});
