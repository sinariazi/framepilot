import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
  link,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { AssetSchema } from "@framepilot/schemas";
import {
  LocalAssetStore,
  MAX_ASSET_BYTES,
  hasMediaSignature,
  type AudioDescription,
} from "./index.ts";
import { fixtureWav } from "./fixture.ts";

const description: AudioDescription = {
  kind: "audio",
  mimeType: "audio/wav",
  durationMs: 250,
  provenance: { source: "built-in", provider: "test" },
};
let dir: string;
let store: LocalAssetStore;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "framepilot-media-"));
  store = await LocalAssetStore.create(dir);
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("local asset repository", () => {
  it("stores a real WAV fixture and resolves it by ID after reopening", async () => {
    const bytes = fixtureWav();
    const asset = await store.put(bytes, description);
    expect(AssetSchema.safeParse(asset).success).toBe(true);
    expect(asset.sizeBytes).toBe(8044);
    expect(asset.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
    const reopened = await LocalAssetStore.create(dir);
    const result = await reopened.resolve(asset.id);
    expect(result.asset).toEqual(asset);
    expect(await readFile(result.path)).toEqual(Buffer.from(bytes));
    expect((await reopened.read(asset.id)).bytes).toEqual(Buffer.from(bytes));
    expect(await readdir(store.root)).toEqual([asset.id]);
  });
  it("opens existing assets without initializing missing storage", async () => {
    const asset = await store.put(fixtureWav(), description);
    const opened = await LocalAssetStore.openExisting(dir);
    expect((await opened.read(asset.id)).asset).toEqual(asset);
    const missing = join(dir, "missing");
    await expect(LocalAssetStore.openExisting(missing)).rejects.toMatchObject({
      code: "IO",
    });
    expect(await readdir(dir)).toEqual(["assets"]);
  });
  it("creates immutable independent IDs for identical media", async () => {
    const first = await store.put(fixtureWav(), description);
    const second = await store.put(fixtureWav(), description);
    expect(first.id).not.toBe(second.id);
    expect(first.sha256).toBe(second.sha256);
  });
  it("snapshots input bytes before asynchronous writes", async () => {
    const bytes = fixtureWav();
    const pending = store.put(bytes, description);
    bytes.fill(0);
    const asset = await pending;
    expect((await store.read(asset.id)).bytes).toEqual(
      Buffer.from(fixtureWav()),
    );
  });
  it.each([
    "../outside",
    "a/b",
    "/tmp/file",
    "https://example.com/media",
    "file:///tmp/media",
    "..",
    "a\\b",
    "a".repeat(65),
  ])("rejects unsafe asset ID %s", async (id) => {
    await expect(store.resolve(id)).rejects.toMatchObject({
      code: "INVALID_ID",
    });
  });
  it("fails safely for missing IDs", async () => {
    await expect(store.resolve("unknown")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
  it("rejects empty, invalid-signature and oversized bytes without publishing", async () => {
    await expect(
      store.put(new Uint8Array(), description),
    ).rejects.toMatchObject({ code: "INVALID_ASSET" });
    await expect(
      store.put(new Uint8Array(44), description),
    ).rejects.toMatchObject({ code: "INVALID_ASSET" });
    await expect(
      store.put(new Uint8Array(MAX_ASSET_BYTES + 1), description),
    ).rejects.toMatchObject({ code: "INVALID_ASSET" });
    expect(await readdir(store.root)).toEqual([]);
  });
  it("rejects invalid metadata and supplied media paths", async () => {
    await expect(
      store.put(fixtureWav(), { ...description, durationMs: 0 }),
    ).rejects.toMatchObject({ code: "INVALID_ASSET" });
    const unsafe = { ...description, path: "https://example.com/media" };
    await expect(store.put(fixtureWav(), unsafe)).rejects.toMatchObject({
      code: "INVALID_ASSET",
    });
    expect(await readdir(store.root)).toEqual([]);
  });
  it("detects tampered file contents even with unchanged length", async () => {
    const asset = await store.put(fixtureWav(), description);
    const { path } = await store.resolve(asset.id);
    const bytes = await readFile(path);
    bytes[50] = 1;
    await writeFile(path, bytes);
    await expect(store.resolve(asset.id)).rejects.toMatchObject({
      code: "CORRUPT",
    });
  });
  it("detects corrupt and mismatched metadata", async () => {
    const asset = await store.put(fixtureWav(), description);
    const metadata = join(store.root, asset.id, "asset.json");
    await writeFile(metadata, "invalid json");
    await expect(store.resolve(asset.id)).rejects.toMatchObject({
      code: "CORRUPT",
    });
    await writeFile(metadata, JSON.stringify({ ...asset, id: "wrong" }));
    await expect(store.resolve(asset.id)).rejects.toMatchObject({
      code: "CORRUPT",
    });
  });
  it("rejects missing payload and metadata", async () => {
    const asset = await store.put(fixtureWav(), description);
    const result = await store.resolve(asset.id);
    await rm(result.path);
    await expect(store.resolve(asset.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await rm(join(store.root, asset.id, "asset.json"));
    await expect(store.resolve(asset.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
  it("rejects a symlinked store directory", async () => {
    const other = join(dir, "other");
    await mkdir(other);
    await symlink(other, join(other, "assets"), "dir");
    await expect(LocalAssetStore.create(other)).rejects.toMatchObject({
      code: "UNSAFE_PATH",
    });
  });
  it("rejects symlinked asset directories", async () => {
    const asset = await store.put(fixtureWav(), description);
    await symlink(join(store.root, asset.id), join(store.root, "alias"), "dir");
    await expect(store.resolve("alias")).rejects.toMatchObject({
      code: "UNSAFE_PATH",
    });
  });
  it("rejects symlinked and hard-linked payload files", async () => {
    const asset = await store.put(fixtureWav(), description);
    const { path } = await store.resolve(asset.id);
    const external = join(dir, "outside.wav");
    await writeFile(external, fixtureWav());
    await rm(path);
    await symlink(external, path);
    await expect(store.resolve(asset.id)).rejects.toMatchObject({
      code: "UNSAFE_PATH",
    });
    await rm(path);
    await link(external, path);
    await expect(store.resolve(asset.id)).rejects.toMatchObject({
      code: "UNSAFE_PATH",
    });
  });
  it("rejects symlinked metadata files", async () => {
    const asset = await store.put(fixtureWav(), description);
    const metadata = join(store.root, asset.id, "asset.json");
    const external = join(dir, "outside.json");
    await writeFile(external, JSON.stringify(asset));
    await rm(metadata);
    await symlink(external, metadata);
    await expect(store.resolve(asset.id)).rejects.toMatchObject({
      code: "UNSAFE_PATH",
    });
  });
  it("checks media signature without claiming decoded duration", () => {
    expect(hasMediaSignature(fixtureWav(), "audio/wav")).toBe(true);
    expect(hasMediaSignature(fixtureWav(), "image/png")).toBe(false);
    expect(hasMediaSignature(new Uint8Array(), "video/mp4")).toBe(false);
  });
  it("rejects relative storage roots", async () => {
    await expect(LocalAssetStore.create("relative")).rejects.toMatchObject({
      code: "UNSAFE_PATH",
    });
  });
});
