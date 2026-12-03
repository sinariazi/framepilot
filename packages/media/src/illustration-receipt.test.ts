import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fixturePng } from "./png-fixture.ts";
import { LocalAssetStore } from "./store.ts";

async function withFixture(
  exercise: (
    fixture: Awaited<ReturnType<typeof createFixture>>,
  ) => Promise<void>,
) {
  const dir = await mkdtemp(join(tmpdir(), "fp-illustration-receipt-"));
  try {
    await exercise(await createFixture(dir));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function createFixture(dir: string) {
  const store = await LocalAssetStore.create(dir);
  const bytes = fixturePng();
  const hash = createHash("sha256").update(bytes).digest("hex");
  const asset = await store.put(bytes, {
    kind: "image",
    mimeType: "image/png",
    width: 256,
    height: 256,
    provenance: {
      source: "generated",
      provider: "comfyui",
      license: "Fixture only",
    },
  });
  const receipt = {
    asset,
    evidence: {
      schemaVersion: 1 as const,
      provider: "comfyui" as const,
      workflowVersion: "checkpoint-txt2img-v1" as const,
      workflowSha256: "a".repeat(64),
      promptSha256: "b".repeat(64),
      checkpoint: "fixture.safetensors",
      declaredCheckpointSha256: "c".repeat(64),
      declaredLicense: "Fixture only",
      seed: 42,
      width: 256,
      height: 256,
      sourceImageSha256: hash,
      imageSha256: hash,
      elapsedMs: 100,
    },
  };
  return {
    dir,
    store,
    bytes,
    receipt,
    path: join(store.root, asset.id, "generation.json"),
  };
}

describe("durable illustration receipt", () => {
  it("persists verified evidence without changing the original asset", async () => {
    await withFixture(async ({ dir, store, bytes, receipt }) => {
      const metadata = join(store.root, receipt.asset.id, "asset.json");
      const original = await readFile(metadata);
      expect(await store.recordIllustration(receipt)).toEqual(receipt);
      const reopened = await LocalAssetStore.create(dir);
      expect(await reopened.readIllustration(receipt.asset.id)).toEqual(
        receipt,
      );
      expect(await readFile(metadata)).toEqual(original);
      expect((await reopened.read(receipt.asset.id)).bytes).toEqual(bytes);
    });
  });

  it("rejects mismatched evidence without publishing a receipt", async () => {
    await withFixture(async ({ store, receipt }) => {
      for (const change of [
        { imageSha256: "d".repeat(64) },
        { width: 512 },
        { declaredLicense: "Other" },
        { checkpoint: "../fixture.safetensors" },
        { prompt: "unexpected private prompt" },
      ]) {
        await expect(
          store.recordIllustration({
            ...receipt,
            evidence: { ...receipt.evidence, ...change },
          }),
        ).rejects.toMatchObject({ code: "INVALID_ASSET" });
      }
      await expect(
        store.readIllustration(receipt.asset.id),
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
    });
  });

  it("never overwrites an existing receipt", async () => {
    await withFixture(async ({ store, receipt, path }) => {
      await store.recordIllustration(receipt);
      const before = await readFile(path);
      await expect(
        store.recordIllustration({
          ...receipt,
          evidence: { ...receipt.evidence, seed: 43 },
        }),
      ).rejects.toMatchObject({ code: "IO" });
      expect(await readFile(path)).toEqual(before);
    });
  });

  it("rejects modified receipt identity and corrupted asset bytes", async () => {
    await withFixture(async ({ store, receipt, path }) => {
      await store.recordIllustration(receipt);
      await writeFile(
        path,
        JSON.stringify({
          ...receipt,
          evidence: { ...receipt.evidence, imageSha256: "d".repeat(64) },
        }),
      );
      await expect(
        store.readIllustration(receipt.asset.id),
      ).rejects.toMatchObject({
        code: "CORRUPT",
      });
      await writeFile(path, JSON.stringify(receipt));
      await writeFile(join(store.root, receipt.asset.id, "content.png"), "bad");
      await expect(
        store.readIllustration(receipt.asset.id),
      ).rejects.toMatchObject({
        code: "CORRUPT",
      });
    });
  });

  it("does not follow a receipt symlink", async () => {
    await withFixture(async ({ dir, store, receipt, path }) => {
      const target = join(dir, "outside.json");
      await writeFile(target, "untouched");
      await symlink(target, path);
      await expect(store.recordIllustration(receipt)).rejects.toMatchObject({
        code: "IO",
      });
      await expect(
        store.readIllustration(receipt.asset.id),
      ).rejects.toMatchObject({
        code: "UNSAFE_PATH",
      });
      expect(await readFile(target, "utf8")).toBe("untouched");
    });
  });
});
