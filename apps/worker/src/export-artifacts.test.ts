import { describe, expect, it } from "vitest";
import { mkdtemp, mkdir, writeFile, rm, symlink, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  attemptPaths,
  cleanAttempt,
  EXPORT_FILES,
  fingerprintExport,
  prepareAttempt,
} from "./export-artifacts.ts";
const id = "12345678-1234-1234-1234-123456789abc";
async function fixture(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(resolve(tmpdir(), "framepilot-artifacts-"));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
async function output(path: string) {
  await mkdir(path, { recursive: true });
  for (const name of EXPORT_FILES) await writeFile(resolve(path, name), name);
}
describe("export artifact fencing", () => {
  it("rejects unsafe IDs", () => {
    expect(() => attemptPaths("/tmp", "/tmp", "../outside")).toThrow();
  });
  it("fingerprints exactly eight files and detects changed bytes", async () =>
    fixture(async (root) => {
      await output(root);
      const before = await fingerprintExport(root);
      expect(Object.keys(before)).toHaveLength(8);
      await writeFile(resolve(root, "video.mp4"), "changed");
      expect((await fingerprintExport(root))["video.mp4"]?.sha256).not.toBe(
        before["video.mp4"]?.sha256,
      );
    }));
  it("rejects missing, additional and empty files", async () =>
    fixture(async (root) => {
      await output(root);
      await writeFile(resolve(root, "extra"), "bad");
      await expect(fingerprintExport(root)).rejects.toThrow();
      await rm(resolve(root, "extra"));
      await writeFile(resolve(root, "video.mp4"), "");
      await expect(fingerprintExport(root)).rejects.toThrow();
      await rm(resolve(root, "video.mp4"));
      await expect(fingerprintExport(root)).rejects.toThrow();
    }));
  it("rejects symlink artifacts", async () =>
    fixture(async (root) => {
      await output(root);
      await rm(resolve(root, "video.mp4"));
      await symlink(resolve(root, "manifest.json"), resolve(root, "video.mp4"));
      await expect(fingerprintExport(root)).rejects.toThrow();
    }));
  it("rejects a symlinked workspace data directory before creating attempts", async () =>
    fixture(async (root) => {
      const workspace = resolve(root, "workspace");
      const outside = resolve(root, "outside");
      await mkdir(workspace);
      await mkdir(outside);
      await symlink(outside, resolve(workspace, "data"), "dir");
      const p = attemptPaths(workspace, resolve(root, "media"), id);
      await expect(prepareAttempt(p)).rejects.toThrow(
        "Unsafe artifact directory",
      );
      await expect(stat(resolve(outside, "cli"))).rejects.toThrow();
      await expect(stat(p.exports)).rejects.toThrow();
    }));
  it("does not delete attempts through a symlinked workspace data directory", async () =>
    fixture(async (root) => {
      const workspace = resolve(root, "workspace");
      const outside = resolve(root, "outside");
      const externalAttempt = resolve(outside, "cli", id);
      await mkdir(workspace);
      await output(externalAttempt);
      await symlink(outside, resolve(workspace, "data"), "dir");
      const p = attemptPaths(workspace, resolve(root, "media"), id);
      await expect(cleanAttempt(p, false)).rejects.toThrow(
        "Unsafe artifact directory",
      );
      expect((await stat(resolve(externalAttempt, "video.mp4"))).isFile()).toBe(
        true,
      );
    }));
  it("rejects a symlinked CLI directory before preparation or cleanup", async () =>
    fixture(async (root) => {
      const p = attemptPaths(root, resolve(root, "media"), id);
      const outside = resolve(root, "outside");
      const externalAttempt = resolve(outside, id);
      await mkdir(p.workspaceData);
      await output(externalAttempt);
      await symlink(outside, p.cli, "dir");
      await expect(prepareAttempt(p)).rejects.toThrow(
        "Unsafe artifact directory",
      );
      await expect(cleanAttempt(p, false)).rejects.toThrow(
        "Unsafe artifact directory",
      );
      expect((await stat(resolve(externalAttempt, "video.mp4"))).isFile()).toBe(
        true,
      );
    }));
  it("validates the export parent before removing a CLI attempt", async () =>
    fixture(async (root) => {
      const p = attemptPaths(root, resolve(root, "media"), id);
      const outside = resolve(root, "outside");
      const externalAttempt = resolve(outside, id);
      await output(p.directory);
      await mkdir(p.dataRoot);
      await output(externalAttempt);
      await symlink(outside, p.exports, "dir");
      await expect(prepareAttempt(p)).rejects.toThrow(
        "Unsafe artifact directory",
      );
      await expect(cleanAttempt(p, false)).rejects.toThrow(
        "Unsafe artifact directory",
      );
      expect((await stat(resolve(p.directory, "video.mp4"))).isFile()).toBe(
        true,
      );
      expect((await stat(resolve(externalAttempt, "video.mp4"))).isFile()).toBe(
        true,
      );
    }));
  it("treats absent managed directories as already cleaned", async () =>
    fixture(async (root) => {
      const p = attemptPaths(root, resolve(root, "media"), id);
      await expect(cleanAttempt(p, false)).resolves.toBeUndefined();
      await expect(stat(p.workspaceData)).rejects.toThrow();
      await expect(stat(p.dataRoot)).rejects.toThrow();
    }));
  it("cleans only registered paths and preserves published output", async () =>
    fixture(async (root) => {
      const p = attemptPaths(root, resolve(root, "data"), id);
      await output(p.directory);
      await output(p.pending);
      await output(p.target);
      const other = resolve(p.exports, "historical");
      await output(other);
      await cleanAttempt(p, true);
      await expect(stat(p.directory)).rejects.toThrow();
      await expect(stat(p.pending)).rejects.toThrow();
      expect((await stat(p.target)).isDirectory()).toBe(true);
      expect((await stat(other)).isDirectory()).toBe(true);
      await cleanAttempt(p, false);
      await expect(stat(p.target)).rejects.toThrow();
      expect((await stat(other)).isDirectory()).toBe(true);
    }));
});
