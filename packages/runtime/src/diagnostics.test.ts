import { describe, expect, it, vi } from "vitest";
import {
  safeCheck,
  readDiagnosticModels,
  storageCapacityCheck,
  MIN_RENDER_FREE_BYTES,
} from "./diagnostics.ts";

describe("diagnostic isolation", () => {
  it("reports successful checks", async () => {
    expect(
      await safeCheck("test", "Test", "Unavailable", async () => "Ready"),
    ).toEqual({ id: "test", label: "Test", status: "ok", detail: "Ready" });
  });

  it("isolates failures and never returns raw exception secrets", async () => {
    const result = await safeCheck(
      "test",
      "Test",
      "Check configuration.",
      async () => {
        throw new Error("postgresql://user:secret@localhost/db");
      },
    );
    expect(result).toEqual({
      id: "test",
      label: "Test",
      status: "unavailable",
      detail: "Check configuration.",
    });
    expect(JSON.stringify(result)).not.toContain("secret");
  });
});

describe("bounded diagnostic model discovery", () => {
  it("reads valid models without forwarding irrelevant provider data", async () => {
    expect(
      await readDiagnosticModels(
        Response.json({
          models: [
            { name: "qwen3:4b", digest: "private" },
            null,
            { name: "x".repeat(201) },
          ],
        }),
      ),
    ).toEqual(["qwen3:4b"]);
  });
  it("rejects invalid HTTP responses, missing bodies and excessive declared size", async () => {
    const cancel = vi.fn();
    const stream = () => new ReadableStream<Uint8Array>({ cancel });
    for (const response of [
      new Response(stream(), { status: 500 }),
      new Response(stream(), { headers: { "content-length": "2097153" } }),
      new Response(stream(), { headers: { "content-length": "invalid" } }),
      new Response(null),
    ])
      await expect(readDiagnosticModels(response)).rejects.toThrow();
    expect(cancel).toHaveBeenCalledTimes(3);
  });
  it("cancels actual oversized streamed bytes even with a smaller declared length", async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(1024 * 1024).fill(32));
        controller.enqueue(new Uint8Array(1024 * 1024).fill(32));
        controller.enqueue(new Uint8Array([32]));
      },
      cancel,
    });
    await expect(
      readDiagnosticModels(
        new Response(stream, { headers: { "content-length": "1" } }),
      ),
    ).rejects.toThrow();
    expect(cancel).toHaveBeenCalledTimes(1);
  });
  it("rejects malformed JSON, invalid UTF-8 and oversized model lists", async () => {
    for (const response of [
      new Response("{"),
      new Response(new Uint8Array([0xc3, 0x28])),
      Response.json({ models: "invalid" }),
      Response.json({
        models: Array.from({ length: 1001 }, () => ({ name: "fixture" })),
      }),
    ])
      await expect(readDiagnosticModels(response)).rejects.toThrow();
  });
});

describe("storage capacity diagnostics", () => {
  it("warns below the minimum even when rounded free space reads 1.0 GiB", () => {
    expect(storageCapacityCheck(MIN_RENDER_FREE_BYTES - 1)).toMatchObject({
      id: "storage",
      status: "warning",
      detail: expect.stringContaining("below the 1 GiB render minimum"),
    });
    expect(storageCapacityCheck(0).status).toBe("warning");
  });
  it("preserves ready status at and above the worker's minimum", () => {
    expect(storageCapacityCheck(MIN_RENDER_FREE_BYTES).status).toBe("ok");
    expect(storageCapacityCheck(2 * MIN_RENDER_FREE_BYTES)).toMatchObject({
      status: "ok",
      detail: "2.0 GiB free; data directory is writable.",
    });
  });
  it("rejects invalid capacity readings instead of reporting readiness", () => {
    for (const bytes of [-1, NaN, Infinity])
      expect(() => storageCapacityCheck(bytes)).toThrow(
        "Invalid storage capacity",
      );
  });
});
