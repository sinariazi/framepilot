import { describe, expect, it, vi } from "vitest";
import { ComfyTransport } from "./comfy-transport.ts";

const options = {
  origin: "http://127.0.0.1:8188",
  checkpoint: "fixture.safetensors",
};
const request = {
  prompt: "An illustrative tree",
  width: 512,
  height: 512,
  seed: 42,
};
const id = "b48f8f77-85ab-4b6c-8981-398df862fb1f";
const filename = "framepilot_00001_.png";
const submitted = () => Response.json({ prompt_id: id });
const history = (
  image: unknown = { filename, subfolder: "", type: "output" },
) =>
  Response.json({
    [id]: {
      status: { completed: true, status_str: "success" },
      outputs: { "7": { images: [image] } },
    },
  });
const image = () =>
  new Response(new Uint8Array([1, 2, 3]), {
    headers: { "content-type": "image/png" },
  });

describe("bounded ComfyUI transport", () => {
  it("submits once, polls only its prompt, and retrieves the declared output", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(submitted())
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(history())
      .mockResolvedValueOnce(image());
    const transport = new ComfyTransport(options, fetcher);
    expect(await transport.retrieve(request)).toEqual(Buffer.from([1, 2, 3]));
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      options.origin + "/prompt",
      options.origin + "/history/" + id,
      options.origin + "/history/" + id,
      options.origin + "/view?filename=" + filename + "&subfolder=&type=output",
    ]);
    const init = fetcher.mock.calls[0]?.[1];
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body)).prompt["2"].inputs.text).toBe(
      request.prompt,
    );
    for (const [, init] of fetcher.mock.calls) {
      expect(init?.redirect).toBe("error");
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it("rejects malformed or foreign prompt IDs without another request", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ prompt_id: "../other" }));
    await expect(
      new ComfyTransport(options, fetcher).retrieve(request),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("rejects failed execution without fetching an image", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(submitted())
      .mockResolvedValueOnce(
        Response.json({ [id]: { status: { status_str: "error" } } }),
      );
    await expect(
      new ComfyTransport(options, fetcher).retrieve(request),
    ).rejects.toMatchObject({ code: "REJECTED" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("rejects output paths, arbitrary URLs and non-output folders", async () => {
    for (const badImage of [
      { filename: "../secret.png", subfolder: "", type: "output" },
      {
        filename: "https://example.com/image.png",
        subfolder: "",
        type: "output",
      },
      { filename, subfolder: "../other", type: "output" },
      { filename, subfolder: "", type: "input" },
    ]) {
      const fetcher = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(submitted())
        .mockResolvedValueOnce(history(badImage));
      await expect(
        new ComfyTransport(options, fetcher).retrieve(request),
      ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
      expect(fetcher).toHaveBeenCalledTimes(2);
    }
  });

  it("rejects unexpected history keys or multiple output images", async () => {
    for (const payload of [
      { other: {} },
      {
        [id]: {
          status: { completed: true, status_str: "success" },
          outputs: { "7": { images: [{}, {}] } },
        },
      },
    ]) {
      const fetcher = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(submitted())
        .mockResolvedValueOnce(Response.json(payload));
      await expect(
        new ComfyTransport(options, fetcher).retrieve(request),
      ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
      expect(fetcher).toHaveBeenCalledTimes(2);
    }
  });

  it("bounds declared and actual body size and requires the expected MIME", async () => {
    for (const response of [
      new Response("x", {
        headers: {
          "content-type": "application/json",
          "content-length": String(1024 * 1024 + 1),
        },
      }),
      new Response("x".repeat(1024 * 1024 + 1), {
        headers: { "content-type": "application/json" },
      }),
      new Response("{}", { headers: { "content-type": "text/html" } }),
    ]) {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(response);
      await expect(
        new ComfyTransport(options, fetcher).retrieve(request),
      ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    }
  });

  it("never resubmits an ambiguous failed POST", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error("private upstream error"));
    await expect(
      new ComfyTransport(options, fetcher).retrieve(request),
    ).rejects.toMatchObject({
      code: "UNAVAILABLE",
      message:
        "ComfyUI communication failed. A submitted job may still be running.",
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("honors pre-cancellation and cancellation while polling", async () => {
    const controller = new AbortController();
    controller.abort();
    const unused = vi.fn<typeof fetch>();
    await expect(
      new ComfyTransport(options, unused).retrieve({
        ...request,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: "ABORTED" });
    expect(unused).not.toHaveBeenCalled();

    const active = new AbortController();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(submitted())
      .mockImplementationOnce(async () => {
        active.abort();
        return Response.json({});
      });
    await expect(
      new ComfyTransport(options, fetcher).retrieve({
        ...request,
        signal: active.signal,
      }),
    ).rejects.toMatchObject({ code: "ABORTED" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("enforces the total polling deadline without interrupting the service", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(submitted())
      .mockImplementation(async () => Response.json({}));
    await expect(
      new ComfyTransport({ ...options, timeoutMs: 1000 }, fetcher).retrieve(
        request,
      ),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
    expect(
      fetcher.mock.calls.filter(([url]) => url === options.origin + "/prompt"),
    ).toHaveLength(1);
    expect(
      fetcher.mock.calls.every(
        ([url]) =>
          url === options.origin + "/prompt" ||
          url === options.origin + "/history/" + id,
      ),
    ).toBe(true);
  });
});
