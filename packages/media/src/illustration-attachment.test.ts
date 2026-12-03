import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { VideoManifestSchema } from "@framepilot/schemas";
import { fixturePng } from "./png-fixture.ts";
import { LocalAssetStore } from "./store.ts";
import {
  attachVerifiedIllustration,
  stageVerifiedIllustrations,
  verifyStoredIllustration,
  MAX_STAGED_ILLUSTRATION_BYTES,
} from "./illustration-attachment.ts";

vi.mock("./png-validation.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./png-validation.ts")>();
  return {
    ...actual,
    decodeIllustrationPng: vi.fn(
      async (bytes: Uint8Array, width: number, height: number) =>
        actual.sanitizeIllustrationPng(bytes, width, height),
    ),
  };
});

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "fp-illustration-stage-"));
  const store = await LocalAssetStore.create(dir);
  const bytes = fixturePng();
  const asset = await store.put(bytes, {
    kind: "image",
    mimeType: "image/png",
    width: 256,
    height: 256,
    provenance: {
      source: "generated",
      provider: "comfyui",
      license: "Fixture",
    },
  });
  const evidence = {
    schemaVersion: 1 as const,
    provider: "comfyui" as const,
    workflowVersion: "checkpoint-txt2img-v1" as const,
    workflowSha256: "a".repeat(64),
    promptSha256: "b".repeat(64),
    checkpoint: "fixture.safetensors",
    declaredCheckpointSha256: "c".repeat(64),
    declaredLicense: "Fixture",
    seed: 42,
    width: 256,
    height: 256,
    sourceImageSha256: asset.sha256,
    imageSha256: asset.sha256,
    elapsedMs: 1,
  };
  const manifest = VideoManifestSchema.parse(
    JSON.parse(
      await readFile(
        new URL("../../../examples/registry/typography.json", import.meta.url),
        "utf8",
      ),
    ).manifest,
  );
  return { dir, store, bytes, asset, evidence, manifest };
}

async function exercise(
  fn: (value: Awaited<ReturnType<typeof fixture>>) => Promise<void>,
) {
  const value = await fixture();
  try {
    await fn(value);
  } finally {
    await rm(value.dir, { recursive: true, force: true });
  }
}

const options = (assetId: string) => ({
  manifestId: "successor",
  sceneId: "intro",
  assetId,
});

describe("verified illustration attachment and staging", () => {
  it("creates a successor without changing the source scene or timing", async () => {
    await exercise(async ({ store, asset, evidence, manifest }) => {
      await store.recordIllustration({ asset, evidence });
      const original = structuredClone(manifest);
      const next = await attachVerifiedIllustration(
        store,
        manifest,
        options(asset.id),
      );
      expect(manifest).toEqual(original);
      expect(next.id).toBe("successor");
      expect(next.assets).toEqual([asset]);
      expect(next.scenes[0]?.scene).toEqual(original.scenes[0]?.scene);
      expect(next.scenes[0]?.illustration?.assetId).toBe(asset.id);
      expect(next.durationInFrames).toBe(original.durationInFrames);
    });
  });

  it("rejects assets without a receipt and invalid successor identity", async () => {
    await exercise(async ({ store, asset, manifest }) => {
      await expect(
        attachVerifiedIllustration(store, manifest, options(asset.id)),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        attachVerifiedIllustration(store, manifest, {
          ...options(asset.id),
          manifestId: manifest.id,
        }),
      ).rejects.toThrow("new manifest ID");
    });
  });

  it("rejects an unknown or non-typography target", async () => {
    await exercise(async ({ store, asset, manifest }) => {
      await expect(
        attachVerifiedIllustration(store, manifest, {
          ...options(asset.id),
          sceneId: "unknown",
        }),
      ).rejects.toThrow("typography fallback");
    });
  });

  it("stages exact verified bytes and refuses staging-directory reuse", async () => {
    await exercise(async ({ dir, store, asset, bytes, evidence, manifest }) => {
      await store.recordIllustration({ asset, evidence });
      const next = await attachVerifiedIllustration(
        store,
        manifest,
        options(asset.id),
      );
      const target = join(dir, "public");
      await stageVerifiedIllustrations(store, next, target, "unused");
      const staged = await readFile(
        join(target, "illustrations", asset.id + ".png"),
      );
      expect(staged).toEqual(bytes);
      expect(createHash("sha256").update(staged).digest("hex")).toBe(
        asset.sha256,
      );
      await expect(
        stageVerifiedIllustrations(store, next, target, "unused"),
      ).rejects.toThrow();
    });
  });

  it("shares receipt and exact byte verification with publication", async () => {
    await exercise(async ({ store, asset, bytes, evidence }) => {
      await expect(
        verifyStoredIllustration(store, asset, "unused"),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await store.recordIllustration({ asset, evidence });
      expect(await verifyStoredIllustration(store, asset, "unused")).toEqual(
        bytes,
      );
      await expect(
        verifyStoredIllustration(
          store,
          { ...asset, sha256: "d".repeat(64) },
          "unused",
        ),
      ).rejects.toThrow("metadata mismatch");
      const controller = new AbortController();
      controller.abort();
      await expect(
        verifyStoredIllustration(store, asset, "unused", controller.signal),
      ).rejects.toMatchObject({ name: "AbortError" });
    });
  });

  it("bounds aggregate illustration staging before reading assets", async () => {
    await exercise(async ({ dir, store, asset, manifest }) => {
      const first = {
        ...asset,
        sizeBytes: MAX_STAGED_ILLUSTRATION_BYTES,
      };
      const second = { ...asset, id: "another-image" };
      const entry = manifest.scenes[0]!;
      const oversized = VideoManifestSchema.parse({
        ...manifest,
        assets: [first, second],
        durationInFrames: manifest.durationInFrames * 2,
        scenes: [
          {
            ...entry,
            assetIds: [first.id],
            illustration: { assetId: first.id, fit: "contain" },
          },
          {
            ...entry,
            scene: { ...entry.scene, id: "second" },
            startFrame: manifest.durationInFrames,
            assetIds: [second.id],
            illustration: { assetId: second.id, fit: "contain" },
          },
        ],
      });
      const read = vi.spyOn(store, "readIllustration");
      await expect(
        stageVerifiedIllustrations(
          store,
          oversized,
          join(dir, "public"),
          "unused",
        ),
      ).rejects.toThrow("64 MiB");
      expect(read).not.toHaveBeenCalled();
    });
  });

  it("rejects frozen asset identity mismatches before creating staging", async () => {
    await exercise(async ({ dir, store, asset, evidence, manifest }) => {
      await store.recordIllustration({ asset, evidence });
      const next = await attachVerifiedIllustration(
        store,
        manifest,
        options(asset.id),
      );
      next.assets[0]!.sha256 = "d".repeat(64);
      await expect(
        stageVerifiedIllustrations(store, next, join(dir, "public"), "unused"),
      ).rejects.toThrow("metadata mismatch");
    });
  });
});
