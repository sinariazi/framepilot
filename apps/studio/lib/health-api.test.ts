import { afterEach, describe, expect, it, vi } from "vitest";
import type { HealthReport } from "@framepilot/runtime";
import { createHealthHandler } from "./health-api.ts";

const origin = "http://127.0.0.1:3000";
const report: HealthReport = {
  checkedAt: "2026-12-01T12:00:00Z",
  status: "ready",
  checks: [],
};
const request = (headers?: HeadersInit, base = origin) =>
  new Request(base + "/api/health", { headers });
afterEach(() => vi.unstubAllEnvs());

describe("local health endpoint", () => {
  it("rejects nonlocal and cross-origin requests before any diagnostic work", async () => {
    vi.stubEnv("FRAMEPILOT_CONTAINER_STUDIO", "0");
    const probe = vi.fn(async () => report);
    const handle = createHealthHandler(probe);
    const rejected = [
      request({ host: "remote.example" }),
      request(undefined, "http://remote.example"),
      request(undefined, "https://127.0.0.1:3000"),
      request({ origin: "http://127.0.0.1:3001" }),
      request({ origin: "null" }),
      request({ "sec-fetch-site": "cross-site" }),
      request({ "sec-fetch-site": "same-site" }),
      request({ host: "localhost:3000" }, "http://0.0.0.0:3000"),
    ];
    for (const input of rejected) {
      const response = await handle(input);
      expect(response.status).toBe(403);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(await response.json()).toMatchObject({
        error: { code: "FORBIDDEN" },
      });
    }
    expect(probe).not.toHaveBeenCalled();
  });

  it("preserves native healthcheck and explicit Compose healthcheck access", async () => {
    const probe = vi.fn(async () => report);
    const handle = createHealthHandler(probe);
    vi.stubEnv("FRAMEPILOT_CONTAINER_STUDIO", "1");
    expect((await handle(request())).status).toBe(200);
    expect(
      (await handle(request({ host: "127.0.0.1:3000" }, "http://0.0.0.0:3000")))
        .status,
    ).toBe(200);
    expect(
      (await handle(request(undefined, "http://0.0.0.0:3000"))).status,
    ).toBe(403);
    expect(
      (await handle(request({ host: "evil.example" }, "http://0.0.0.0:3000")))
        .status,
    ).toBe(403);
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it("coalesces concurrent probes but runs a fresh probe for a later refresh", async () => {
    let finish!: (value: HealthReport) => void;
    const probe = vi
      .fn<() => Promise<HealthReport>>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValue(report);
    const handle = createHealthHandler(probe);
    const pending = Array.from({ length: 12 }, () => handle(request()));
    await Promise.resolve();
    expect(probe).toHaveBeenCalledTimes(1);
    finish(report);
    for (const response of await Promise.all(pending)) {
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(report);
    }
    expect((await handle(request())).status).toBe(200);
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it("sanitizes probe rejection and allows a subsequent healthy refresh", async () => {
    const probe = vi
      .fn<() => Promise<HealthReport>>()
      .mockRejectedValueOnce(new Error("postgresql://user:secret@localhost/db"))
      .mockResolvedValue(report);
    const handle = createHealthHandler(probe);
    const failed = await handle(request());
    expect(failed.status).toBe(503);
    expect(await failed.text()).not.toContain("secret");
    const recovered = await handle(request());
    expect(recovered.status).toBe(200);
    expect(await recovered.json()).toEqual(report);
  });

  it("retains invalid and degraded readiness status semantics", async () => {
    const handle = createHealthHandler(
      vi
        .fn<() => Promise<HealthReport>>()
        .mockResolvedValueOnce({ ...report, status: "invalid" })
        .mockResolvedValueOnce({ ...report, status: "degraded" }),
    );
    expect((await handle(request())).status).toBe(503);
    const degraded = await handle(request());
    expect(degraded.status).toBe(200);
    expect(await degraded.json()).toMatchObject({ status: "degraded" });
  });

  it("preserves resource-scope warnings without treating the endpoint as unavailable", async () => {
    const scoped: HealthReport = {
      ...report,
      status: "degraded",
      checks: [
        {
          id: "storage",
          label: "Container-visible storage",
          status: "warning",
          detail: "Physical host capacity is not verified.",
        },
      ],
    };
    const response = await createHealthHandler(async () => scoped)(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(scoped);
  });
});
