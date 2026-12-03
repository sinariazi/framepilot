import { AssetSchema, StoredIllustrationSchema } from "@framepilot/schemas";
import { describe, expect, it, vi } from "vitest";
import { AssetRepository } from "./repositories.ts";

function fixture() {
  const sha256 = "a".repeat(64);
  const asset = AssetSchema.parse({
    schemaVersion: 1,
    id: "image-1",
    sha256,
    sizeBytes: 123,
    createdAt: "2026-12-03T00:00:00Z",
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
  const receipt = StoredIllustrationSchema.parse({
    asset,
    evidence: {
      schemaVersion: 1,
      provider: "comfyui",
      workflowVersion: "checkpoint-txt2img-v1",
      workflowSha256: "b".repeat(64),
      promptSha256: "c".repeat(64),
      checkpoint: "fixture.safetensors",
      declaredCheckpointSha256: "d".repeat(64),
      declaredLicense: "Fixture only",
      seed: 42,
      width: 256,
      height: 256,
      sourceImageSha256: sha256,
      imageSha256: sha256,
      elapsedMs: 1,
    },
  });
  const query =
    vi.fn<
      (
        sql: string,
        values: unknown[],
      ) => Promise<{ rows: { metadata: unknown }[] }>
    >();
  const db = { query } as unknown as ConstructorParameters<
    typeof AssetRepository
  >[0];
  return { asset, receipt, query, repo: new AssetRepository(db) };
}

describe("immutable illustration asset registration", () => {
  it("inserts only verified receipt metadata and returns the registered asset", async () => {
    const { asset, receipt, query, repo } = fixture();
    query.mockResolvedValueOnce({ rows: [{ metadata: asset }] });
    expect(await repo.registerIllustration(receipt)).toEqual(asset);
    expect(query).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("ON CONFLICT (id) DO NOTHING"),
      [
        asset.id,
        asset.sha256,
        asset.kind,
        JSON.stringify(asset),
        asset.createdAt,
      ],
    );
  });

  it("accepts an identical existing registration without updating it", async () => {
    const { asset, receipt, query, repo } = fixture();
    query.mockResolvedValueOnce({ rows: [] });
    query.mockResolvedValueOnce({ rows: [{ metadata: asset }] });
    expect(await repo.registerIllustration(receipt)).toEqual(asset);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[1]).toEqual([
      "SELECT metadata FROM assets WHERE id=$1",
      [asset.id],
    ]);
  });

  it("rejects a conflicting existing registration without changing it", async () => {
    const { asset, receipt, query, repo } = fixture();
    query.mockResolvedValueOnce({ rows: [] });
    query.mockResolvedValueOnce({
      rows: [{ metadata: { ...asset, sha256: "f".repeat(64) } }],
    });
    await expect(repo.registerIllustration(receipt)).rejects.toThrow(
      "identity conflict",
    );
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("rejects mismatched receipt evidence before database access", async () => {
    const { receipt, query, repo } = fixture();
    await expect(
      repo.registerIllustration({
        ...receipt,
        evidence: { ...receipt.evidence, imageSha256: "f".repeat(64) },
      }),
    ).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
  });
});
