import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ComfyImageProvider, LocalAssetStore } from "@framepilot/media";
import { fixturePng } from "../../../packages/media/src/png-fixture.ts";
import { NativeIllustrationService } from "./native-illustration.ts";

vi.mock(
  "../../../packages/media/src/png-validation.ts",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("../../../packages/media/src/png-validation.ts")
      >();
    return {
      ...actual,
      decodeIllustrationPng: vi.fn(
        async (bytes: Uint8Array, width: number, height: number) =>
          actual.sanitizeIllustrationPng(bytes, width, height),
      ),
    };
  },
);

const input = {
  prompt: "Editorial tree illustration",
  width: 256,
  height: 256,
  seed: 42,
};
const promptId = "b48f8f77-85ab-4b6c-8981-398df862fb1f";
const bytes = fixturePng();

async function exercise(
  run: (value: Awaited<ReturnType<typeof prepare>>) => Promise<void>,
) {
  const directory = await mkdtemp(join(tmpdir(), "fp-native-illustration-"));
  try {
    await run(await prepare(directory));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function prepare(directory: string) {
  const store = await LocalAssetStore.create(directory);
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ prompt_id: promptId }))
    .mockResolvedValueOnce(
      Response.json({
        [promptId]: {
          status: { completed: true, status_str: "success" },
          outputs: {
            "7": {
              images: [
                {
                  filename: "framepilot_00001_.png",
                  subfolder: "",
                  type: "output",
                },
              ],
            },
          },
        },
      }),
    )
    .mockResolvedValueOnce(
      new Response(new Uint8Array(bytes), {
        headers: { "content-type": "image/png" },
      }),
    );
  const provider = new ComfyImageProvider(
    {
      origin: "http://127.0.0.1:8188",
      checkpoint: "fixture.safetensors",
      checkpointSha256: "a".repeat(64),
      license: "Synthetic fixture only",
      ffmpegPath: "unused",
    },
    fetcher,
  );
  const repository = {
    registerIllustration: vi.fn(
      async (
        receipt: import("@framepilot/schemas").StoredIllustrationReceipt,
      ) => receipt.asset,
    ),
  };
  const service = new NativeIllustrationService(
    store,
    repository,
    provider,
    "unused",
  );
  return { store, fetcher, repository, service };
}

describe("native illustration generation and registration boundary", () => {
  it("persists a durable receipt before any database registration", async () => {
    await exercise(async ({ store, fetcher, repository, service }) => {
      const receipt = await service.generateReceipt(input);
      expect(await store.readIllustration(receipt.asset.id)).toEqual(receipt);
      expect(receipt.asset.sha256).toBe(
        createHash("sha256").update(bytes).digest("hex"),
      );
      expect(repository.registerIllustration).not.toHaveBeenCalled();
      expect(fetcher).toHaveBeenCalledTimes(3);
      const registered = await service.register(
        receipt.asset.id,
        receipt.asset.sha256,
      );
      expect(registered).toEqual({ asset: receipt.asset, receipt });
      expect(repository.registerIllustration).toHaveBeenCalledExactlyOnceWith(
        receipt,
      );
      expect(fetcher).toHaveBeenCalledTimes(3);
    });
  });

  it("recovers a registration failure without another inference or receipt rewrite", async () => {
    await exercise(async ({ store, fetcher, repository, service }) => {
      const receipt = await service.generateReceipt(input);
      repository.registerIllustration.mockRejectedValueOnce(
        new Error("Fixture database unavailable"),
      );
      await expect(
        service.register(receipt.asset.id, receipt.asset.sha256),
      ).rejects.toThrow("database unavailable");
      expect(await store.readIllustration(receipt.asset.id)).toEqual(receipt);
      expect(
        (await service.register(receipt.asset.id, receipt.asset.sha256)).asset,
      ).toEqual(receipt.asset);
      expect(fetcher).toHaveBeenCalledTimes(3);
      expect(repository.registerIllustration).toHaveBeenCalledTimes(2);
    });
  });

  it("rejects missing receipts, incorrect digests and corrupted bytes before registration", async () => {
    await exercise(async ({ store, repository, service }) => {
      const receipt = await service.generateReceipt(input);
      await expect(
        service.register("missing", receipt.asset.sha256),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        service.register(receipt.asset.id, "f".repeat(64)),
      ).rejects.toThrow("digest mismatch");
      await writeFile(
        join(store.root, receipt.asset.id, "content.png"),
        "corrupt",
      );
      await expect(
        service.register(receipt.asset.id, receipt.asset.sha256),
      ).rejects.toMatchObject({ code: "CORRUPT" });
      expect(repository.registerIllustration).not.toHaveBeenCalled();
    });
  });

  it("rejects overlapping generation and pre-cancelled registration", async () => {
    await exercise(async ({ fetcher, repository, service }) => {
      const first = service.generateReceipt(input);
      await expect(service.generateReceipt(input)).rejects.toThrow(
        "already active",
      );
      const receipt = await first;
      const controller = new AbortController();
      controller.abort();
      await expect(
        service.register(
          receipt.asset.id,
          receipt.asset.sha256,
          controller.signal,
        ),
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(repository.registerIllustration).not.toHaveBeenCalled();
      expect(fetcher).toHaveBeenCalledTimes(3);
    });
  });
});
