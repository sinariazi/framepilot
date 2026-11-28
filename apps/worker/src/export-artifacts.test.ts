import { describe, expect, it } from "vitest";
import { mkdtemp, mkdir, writeFile, rm, symlink, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  attemptPaths,
  cleanAttempt,
  EXPORT_FILES,
  fingerprintExport,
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
