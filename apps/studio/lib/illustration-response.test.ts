import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LocalAssetStore } from "@framepilot/media";
import { fixturePng } from "../../../packages/media/src/png-fixture.ts";
import { illustrationResponse } from "./illustration-response.ts";

async function fixture(
  run: (value: Awaited<ReturnType<typeof prepare>>) => Promise<void>,
) {
  const dir = await mkdtemp(join(tmpdir(), "fp-illustration-api-"));
  try {
    await run(await prepare(dir));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function prepare(dir: string) {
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
  return { store, bytes, asset, evidence };
}

const request = () => new Request("http://127.0.0.1:3000/fixture");

describe("digest-bound illustration response", () => {
  it("serves only exact receipt-bound bytes with existing media headers", async () => {
    await fixture(async ({ store, bytes, asset, evidence }) => {
      await store.recordIllustration({ asset, evidence });
      const response = await illustrationResponse(
        request(),
        store,
        asset,
        asset.sha256,
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("etag")).toBe('"' + asset.sha256 + '"');
      expect(response.headers.get("content-type")).toBe("image/png");
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
    });
  });

  it("rejects incorrect frozen digest and missing provenance receipt", async () => {
    await fixture(async ({ store, asset }) => {
      await expect(
        illustrationResponse(request(), store, asset, "d".repeat(64)),
      ).rejects.toThrow("Media bytes");
      await expect(
        illustrationResponse(request(), store, asset, asset.sha256),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  });

  it("rejects mismatched database metadata and corrupted stored content", async () => {
    await fixture(async ({ store, asset, evidence }) => {
      await store.recordIllustration({ asset, evidence });
      await expect(
        illustrationResponse(
          request(),
          store,
          { ...asset, createdAt: "2026-01-01T00:00:00Z" },
          asset.sha256,
        ),
      ).rejects.toThrow("Media bytes");
      await writeFile(join(store.root, asset.id, "content.png"), "corrupt");
      await expect(
        illustrationResponse(request(), store, asset, asset.sha256),
      ).rejects.toMatchObject({ code: "CORRUPT" });
    });
  });
});
