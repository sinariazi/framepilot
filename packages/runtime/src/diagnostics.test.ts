import { describe, expect, it, vi } from "vitest";
import {
  safeCheck,
  readDiagnosticModels,
  storageCapacityCheck,
  MIN_RENDER_FREE_BYTES,
  LOW_AVAILABLE_MEMORY_BYTES,
  memoryCapacityCheck,
  resourceScope,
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
            { name: "gemma4:12b", digest: "private" },
            null,
            { name: "x".repeat(201) },
          ],
        }),
      ),
    ).toEqual(["gemma4:12b"]);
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
      detail: expect.stringContaining(
        "2.0 GiB free reported by the runtime-visible data filesystem",
      ),
    });
  });
  it("rejects invalid capacity readings instead of reporting readiness", () => {
    for (const bytes of [-1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1])
      expect(() => storageCapacityCheck(bytes)).toThrow(
        "Invalid storage capacity",
      );
  });
});

describe("resource measurement scope", () => {
  it("recognizes the explicit Compose flag or a container marker", () => {
    expect(resourceScope("1", false)).toBe("container");
    expect(resourceScope("0", true)).toBe("container");
    expect(resourceScope("0", false)).toBe("native");
  });

  it("does not claim host readiness from very large container filesystem readings", () => {
    const check = storageCapacityCheck(
      5005 * MIN_RENDER_FREE_BYTES,
      "container",
    );
    expect(check.status).toBe("warning");
    expect(check.label).toBe("Container-visible storage");
    expect(check.detail).toContain(
      "5005.0 GiB free reported by the container-visible",
    );
    expect(check.detail).toContain("Physical host capacity is not verified");
    expect(check.detail).toContain("df -h .");
    expect(check.detail).toContain("docker system df");
    expect(check.detail).not.toContain("below the 1 GiB");
  });

  it("distinguishes measured low container space from the unverified host", () => {
    const check = storageCapacityCheck(MIN_RENDER_FREE_BYTES - 1, "container");
    expect(check.status).toBe("warning");
    expect(check.detail).toContain("below the 1 GiB render minimum");
    expect(check.detail).toContain("Physical host capacity is not verified");
  });

  it("qualifies native filesystem readings without a physical disk guarantee", () => {
    const check = storageCapacityCheck(2 * MIN_RENDER_FREE_BYTES);
    expect(check.status).toBe("ok");
    expect(check.detail).toContain("runtime-visible");
    expect(check.detail).toContain("not a guarantee of physical disk capacity");
  });
});

describe("memory capacity diagnostics", () => {
  const gib = 1024 ** 3;
  it("separates OS/VM memory from the process constraint and available memory", () => {
    const check = memoryCapacityCheck(
      "container",
      8 * gib,
      6 * gib,
      2 * gib,
      gib,
    );
    expect(check.status).toBe("ok");
    expect(check.detail).toContain("8.0 GiB total and 6.0 GiB free");
    expect(check.detail).toContain("2.0 GiB process memory constraint");
    expect(check.detail).toContain("1.0 GiB available to the process");
    expect(check.detail).toContain(
      "Not physical host memory or the Worker budget",
    );
  });

  it("warns when the container constraint is unknown or unlimited", () => {
    const check = memoryCapacityCheck(
      "container",
      8 * gib,
      6 * gib,
      0,
      6 * gib,
    );
    expect(check.status).toBe("warning");
    expect(check.detail).toContain("unknown or unlimited");
    expect(check.detail).not.toContain("0.0 GiB process memory constraint");
  });

  it("reports native memory with scope and no finite constraint claim", () => {
    const check = memoryCapacityCheck("native", 16 * gib, 8 * gib, 0, 8 * gib);
    expect(check.status).toBe("ok");
    expect(check.detail).toContain("no finite constraint reported");
    expect(check.detail).toContain("Not a guarantee of available physical RAM");
  });

  it("honors the advisory threshold and warns on zero available memory", () => {
    for (const available of [0, LOW_AVAILABLE_MEMORY_BYTES - 1])
      expect(
        memoryCapacityCheck("container", 8 * gib, 6 * gib, 2 * gib, available)
          .status,
      ).toBe("warning");
    expect(
      memoryCapacityCheck(
        "container",
        8 * gib,
        6 * gib,
        2 * gib,
        LOW_AVAILABLE_MEMORY_BYTES,
      ).status,
    ).toBe("ok");
  });

  it("rejects invalid and inconsistent memory observations without exposing raw values", () => {
    for (const [total, free, constraint, available] of [
      [0, 0, 0, 0],
      [gib, 2 * gib, 0, 0],
      [gib, 0, NaN, 0],
      [gib, 0, gib, Infinity],
      [gib, 0, gib, 2 * gib],
      [gib, 0, -1, 0],
    ] as const) {
      const check = memoryCapacityCheck(
        "container",
        total,
        free,
        constraint,
        available,
      );
      expect(check.status).toBe("unavailable");
      expect(check.detail).not.toMatch(/NaN|Infinity/);
    }
  });
});
