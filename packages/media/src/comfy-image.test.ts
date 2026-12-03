import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ComfyImageProvider } from "./comfy-image.ts";
import { LocalAssetStore } from "./store.ts";
import { fixturePng } from "./png-fixture.ts";

// Unit tests mock only the external decoder; the local smoke runs real FFmpeg.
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

const options = {
  origin: "http://127.0.0.1:8188",
  checkpoint: "fixture.safetensors",
  checkpointSha256: "a".repeat(64),
  license: "Synthetic fixture only",
  ffmpegPath: "/unused-mocked-ffmpeg",
};
const request = {
  prompt: "Private illustration",
  width: 256,
  height: 256,
  seed: 7,
};
const id = "b48f8f77-85ab-4b6c-8981-398df862fb1f";
const digest = (bytes: string | Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

function responses(bytes = fixturePng({ metadata: true })) {
  return vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ prompt_id: id }))
    .mockResolvedValueOnce(
      Response.json({
        [id]: {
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
}

describe("explicit ComfyUI image provider", () => {
  it("requires declared model digest, license and decoder before network access", () => {
    const fetcher = vi.fn<typeof fetch>();
    for (const change of [
      { checkpointSha256: "" },
      { checkpointSha256: "bad" },
      { license: " " },
      { ffmpegPath: "" },
      { decodeTimeoutMs: 0 },
    ])
      expect(
        () => new ComfyImageProvider({ ...options, ...change }, fetcher),
      ).toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("returns sanitized image bytes and explicit provenance", async () => {
    const fetcher = responses();
    const provider = new ComfyImageProvider(options, fetcher);
    expect(fetcher).not.toHaveBeenCalled();
    const media = await provider.generate(request);
    expect(media.bytes).toEqual(fixturePng());
    expect(media.description).toEqual({
      kind: "image",
      mimeType: "image/png",
      width: 256,
      height: 256,
      provenance: {
        source: "generated",
        provider: "comfyui",
        license: options.license,
      },
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("records hashes and declared model identity without exposing raw prompt", async () => {
    const raw = fixturePng({ metadata: true });
    const provider = new ComfyImageProvider(options, responses(raw));
    const { evidence } = await provider.generateRecorded(request);
    expect(evidence).toMatchObject({
      workflowVersion: "checkpoint-txt2img-v1",
      promptSha256: digest(request.prompt),
      checkpoint: options.checkpoint,
      declaredCheckpointSha256: options.checkpointSha256,
      declaredLicense: options.license,
      sourceImageSha256: digest(raw),
      imageSha256: digest(fixturePng()),
      seed: 7,
    });
    expect(evidence.workflowSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(evidence)).not.toContain(request.prompt);
  });

  it("publishes and reads back a verified image in an isolated store", async () => {
    const dir = await mkdtemp(join(tmpdir(), "framepilot-image-test-"));
    try {
      const store = await LocalAssetStore.create(dir);
      const provider = new ComfyImageProvider(options, responses());
      const { asset, evidence } = await provider.generateAndStore(
        store,
        request,
      );
      const reopened = await LocalAssetStore.create(dir);
      const loaded = await reopened.read(asset.id);
      expect(loaded.asset).toEqual(asset);
      expect(loaded.bytes).toEqual(fixturePng());
      expect(asset.sha256).toBe(evidence.imageSha256);
      expect(await readdir(store.root)).toEqual([asset.id]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("does not publish an invalid image", async () => {
    const dir = await mkdtemp(join(tmpdir(), "framepilot-image-test-"));
    try {
      const store = await LocalAssetStore.create(dir);
      const provider = new ComfyImageProvider(
        options,
        responses(Buffer.from("invalid")),
      );
      await expect(
        provider.generateAndStore(store, request),
      ).rejects.toMatchObject({ code: "INVALID_IMAGE" });
      expect(await readdir(store.root)).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects a cancelled request before submission", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const controller = new AbortController();
    controller.abort();
    await expect(
      new ComfyImageProvider(options, fetcher).generate({
        ...request,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: "ABORTED" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects concurrent generation and releases the local guard on failure", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error("Fixture transport failure"));
    const provider = new ComfyImageProvider(options, fetcher);
    const first = provider.generate(request);
    await expect(provider.generate(request)).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(first).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    await expect(provider.generate(request)).rejects.toMatchObject({
      code: "UNAVAILABLE",
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
