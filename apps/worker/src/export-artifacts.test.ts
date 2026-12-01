import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { renameSync, writeFileSync } from "node:fs";
import {
  mkdtemp,
  mkdir,
  writeFile,
  rm,
  symlink,
  stat,
  link,
  truncate,
} from "node:fs/promises";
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
  it("rejects a hard-linked artifact", async () =>
    fixture(async (root) => {
      await output(root);
      await link(resolve(root, "video.mp4"), resolve(root, "alias"));
      await rm(resolve(root, "captions.srt"));
      await link(resolve(root, "alias"), resolve(root, "captions.srt"));
      await rm(resolve(root, "alias"));
      await expect(fingerprintExport(root)).rejects.toThrow(
        "Invalid export artifact",
      );
    }));
  it("rejects non-regular artifacts", async () =>
    fixture(async (root) => {
      await output(root);
      await rm(resolve(root, "video.mp4"));
      await mkdir(resolve(root, "video.mp4"));
      await expect(fingerprintExport(root)).rejects.toThrow(
        "Invalid export artifact",
      );
    }));
  it("rejects oversized metadata and video before reading", async () =>
    fixture(async (root) => {
      await output(root);
      await truncate(resolve(root, "manifest.json"), 2 * 1024 * 1024 + 1);
      await expect(fingerprintExport(root)).rejects.toThrow(
        "Invalid export artifact",
      );
      await writeFile(resolve(root, "manifest.json"), "{}");
      await truncate(resolve(root, "video.mp4"), 512 * 1024 * 1024 + 1);
      await expect(fingerprintExport(root)).rejects.toThrow(
        "Invalid export artifact",
      );
    }));
  it("hashes exact bytes across multiple bounded reads", async () =>
    fixture(async (root) => {
      await output(root);
      const bytes = Buffer.from("bounded export bytes\n".repeat(10000));
      await writeFile(resolve(root, "video.mp4"), bytes);
      expect((await fingerprintExport(root))["video.mp4"]).toEqual({
        sizeBytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      });
    }));
  it("honors cancellation after opening an artifact", async () =>
    fixture(async (root) => {
      await output(root);
      const controller = new AbortController();
      const check = controller.signal.throwIfAborted.bind(controller.signal);
      let calls = 0;
      const spy = vi
        .spyOn(controller.signal, "throwIfAborted")
        .mockImplementation(() => {
          if (++calls === 2) controller.abort();
          check();
        });
      try {
        await expect(
          fingerprintExport(root, controller.signal),
        ).rejects.toMatchObject({ name: "AbortError" });
        expect(calls).toBe(2);
      } finally {
        spy.mockRestore();
      }
      expect(Object.keys(await fingerprintExport(root))).toHaveLength(8);
    }));
  it("rejects pathname replacement after opening an artifact", async () =>
    fixture(async (root) => {
      await output(root);
      const controller = new AbortController();
      const file = resolve(root, "approval.json");
      let calls = 0;
      const spy = vi
        .spyOn(controller.signal, "throwIfAborted")
        .mockImplementation(() => {
          if (++calls === 2) {
            renameSync(file, resolve(root, "original"));
            writeFileSync(file, "approval.json");
          }
        });
      try {
        await expect(
          fingerprintExport(root, controller.signal),
        ).rejects.toThrow("Export changed while hashing");
      } finally {
        spy.mockRestore();
      }
    }));
  it("rejects a symlinked export parent", async () =>
    fixture(async (root) => {
      const outside = resolve(root, "outside");
      await output(resolve(outside, id));
      const parent = resolve(root, "exports");
      await symlink(outside, parent, "dir");
      await expect(fingerprintExport(resolve(parent, id))).rejects.toThrow(
        "Unsafe artifact directory",
      );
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
