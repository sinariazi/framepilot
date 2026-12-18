import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, lstat, symlink, link, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { cleanPurgeExport, inspectPurgeExport, purgeRoot } from "./project-purge-files.ts";

async function fixture(run: (root: string, target: string) => Promise<void>) {
  const scratch = await mkdtemp(join(tmpdir(), "framepilot-purge-test-"));
  try {
    const root = await purgeRoot(scratch);
    const target = join(root, "exports", "selected");
    await mkdir(target, { recursive: true });
    await run(root, target);
  } finally { await rm(scratch, { recursive: true, force: true }); }
}

test("deletes only planned export files and leaves neighboring exports and assets", async () => {
  await fixture(async (root, target) => {
    const neighbor = join(root, "exports", "other");
    await mkdir(neighbor);
    await mkdir(join(root, "assets"));
    await writeFile(join(neighbor, "video.mp4"), "keep");
    await writeFile(join(root, "assets", "shared"), "shared");
    await writeFile(join(target, "video.mp4"), "selected video");
    await writeFile(join(target, "captions.srt"), "selected captions");
    const files = await inspectPurgeExport(root, "selected");
    assert.equal(files.length, 2);
    await cleanPurgeExport(root, "selected", files);
    await assert.rejects(lstat(target), { code: "ENOENT" });
    assert.equal(await readFile(join(neighbor, "video.mp4"), "utf8"), "keep");
    assert.equal(await readFile(join(root, "assets", "shared"), "utf8"), "shared");
    await cleanPurgeExport(root, "selected", files); // interrupted cleanup retry
  });
});
test("changed fingerprint prevents deleting any remaining file", async () => {
  await fixture(async (root, target) => {
    await writeFile(join(target, "video.mp4"), "old");
    await writeFile(join(target, "captions.srt"), "intact");
    const files = await inspectPurgeExport(root, "selected");
    await writeFile(join(target, "video.mp4"), "new");
    await assert.rejects(cleanPurgeExport(root, "selected", files));
    assert.equal(await readFile(join(target, "captions.srt"), "utf8"), "intact");
    assert.equal(await readFile(join(target, "video.mp4"), "utf8"), "new");
  });
});
test("unknown file, symlinks, hardlinks and path traversal fail closed", async () => {
  await fixture(async (root, target) => {
    const outside = join(root, "outside");
    await writeFile(outside, "untouched");
    await assert.rejects(inspectPurgeExport(root, "../outside"));
    await writeFile(join(target, "unexpected"), "unknown");
    await assert.rejects(inspectPurgeExport(root, "selected"));
    await rm(join(target, "unexpected"));
    await symlink(outside, join(target, "video.mp4"));
    await assert.rejects(inspectPurgeExport(root, "selected"));
    await rm(join(target, "video.mp4"));
    await link(outside, join(target, "video.mp4"));
    await assert.rejects(inspectPurgeExport(root, "selected"));
    assert.equal(await readFile(outside, "utf8"), "untouched");
    await symlink(target, join(root, "exports", "alias"), "dir");
    await assert.rejects(inspectPurgeExport(root, "alias"));
  });
});
test("new unplanned files stop cleanup; partial planned removal can be retried", async () => {
  await fixture(async (root, target) => {
    await writeFile(join(target, "video.mp4"), "video");
    await writeFile(join(target, "captions.srt"), "captions");
    const files = await inspectPurgeExport(root, "selected");
    await writeFile(join(target, "captions.vtt"), "new");
    await assert.rejects(cleanPurgeExport(root, "selected", files));
    assert.equal(await readFile(join(target, "video.mp4"), "utf8"), "video");
    await rm(join(target, "captions.vtt"));
    await rm(join(target, "captions.srt"));
    await cleanPurgeExport(root, "selected", files);
    await assert.rejects(lstat(target), { code: "ENOENT" });
  });
});
