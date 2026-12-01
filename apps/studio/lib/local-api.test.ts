import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiErrorSchema, type ApiErrorCode } from "@framepilot/schemas";
import { createLocalApi } from "./local-api.ts";

const origin = "http://127.0.0.1:3000";
const prefix = "/api/v1/";
afterEach(() => vi.unstubAllEnvs());

function isolatedApi() {
  const database = vi.fn((): never => {
    throw new Error("Unexpected database access");
  });
  const storage = vi.fn((): never => {
    throw new Error("Unexpected storage access");
  });
  const handler = createLocalApi(database, storage);
  return {
    async reject(
      path: string,
      status: number,
      code: ApiErrorCode,
      init?: RequestInit,
      base = origin,
      segments = path.split("?")[0]!.split("/"),
    ) {
      const response = await handler(
        new Request(base + prefix + path, init),
        segments,
      );
      expect(response.status).toBe(status);
      expect(ApiErrorSchema.parse(await response.json()).error.code).toBe(code);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(database).not.toHaveBeenCalled();
      expect(storage).not.toHaveBeenCalled();
    },
  };
}

describe("local HTTP boundary without live database", () => {
  it("rejects nonloopback authorities, HTTPS and cross-origin requests", async () => {
    const api = isolatedApi();
    vi.stubEnv("FRAMEPILOT_CONTAINER_STUDIO", "0");
    await api.reject("projects", 403, "FORBIDDEN", {}, "http://remote.example");
    await api.reject("projects", 403, "FORBIDDEN", {
      headers: { host: "remote.example" },
    });
    await api.reject(
      "projects",
      403,
      "FORBIDDEN",
      {},
      "https://127.0.0.1:3000",
    );
    const rejectedHeaders: HeadersInit[] = [
      { origin: "http://evil.example" },
      { origin: "null" },
      { origin: "http://127.0.0.1:3001" },
      { "sec-fetch-site": "cross-site" },
      { "sec-fetch-site": "same-site" },
    ];
    for (const headers of rejectedHeaders)
      await api.reject("projects", 403, "FORBIDDEN", { headers });
  });

  it("allows the explicit container internal authority only with a loopback Host", async () => {
    const api = isolatedApi();
    const headers = {
      host: "127.0.0.1:3000",
      origin,
      "sec-fetch-site": "same-origin",
    };
    vi.stubEnv("FRAMEPILOT_CONTAINER_STUDIO", "0");
    await api.reject(
      "unknown",
      403,
      "FORBIDDEN",
      { headers },
      "http://0.0.0.0:3000",
    );
    vi.stubEnv("FRAMEPILOT_CONTAINER_STUDIO", "1");
    // An unknown route returning 404 proves the origin guard allowed the request,
    // without constructing a database service.
    await api.reject(
      "unknown",
      404,
      "NOT_FOUND",
      { headers },
      "http://0.0.0.0:3000",
    );
    await api.reject("unknown", 403, "FORBIDDEN", {}, "http://0.0.0.0:3000");
    await api.reject(
      "unknown",
      403,
      "FORBIDDEN",
      { headers },
      "http://0.0.0.0:3001",
    );
    await api.reject(
      "unknown",
      403,
      "FORBIDDEN",
      { headers: { ...headers, origin: "http://evil.example" } },
      "http://0.0.0.0:3000",
    );
  });

  it("rejects unknown routes and disallowed methods before service access", async () => {
    const api = isolatedApi();
    await api.reject("unknown", 404, "NOT_FOUND");
    await api.reject("revisions/r1/unknown", 404, "NOT_FOUND");
    await api.reject("projects/p1", 405, "METHOD_NOT_ALLOWED", {
      method: "DELETE",
    });
    await api.reject("revisions/r1/approve", 405, "METHOD_NOT_ALLOWED");
    await api.reject("exports/e1/files/video.mp4", 405, "METHOD_NOT_ALLOWED", {
      method: "POST",
    });
  });

  it("rejects invalid IDs, duplicate or unknown query fields and invalid pagination", async () => {
    const api = isolatedApi();
    for (const query of [
      "limit=0",
      "limit=101",
      "limit=01",
      "limit=1.5",
      "limit=1&limit=2",
      "after=a&after=b",
      "after=",
      "unknown=x",
    ]) {
      await api.reject("projects?" + query, 400, "INVALID_REQUEST");
    }
    await api.reject("revisions/r1?extra=1", 400, "INVALID_REQUEST");
    await api.reject("revisions/invalid", 400, "INVALID_REQUEST", {}, origin, [
      "revisions",
      "../private",
    ]);
  });

  it("rejects unsupported content types, malformed UTF-8 and invalid JSON", async () => {
    const api = isolatedApi();
    await api.reject("projects", 415, "UNSUPPORTED_MEDIA_TYPE", {
      method: "POST",
      body: "{}",
    });
    for (const body of ["{", "", "null", "{}", new Uint8Array([0xc3, 0x28])]) {
      await api.reject("projects", 400, "INVALID_REQUEST", {
        method: "POST",
        headers: { "content-type": "application/json; charset=utf-8" },
        body,
      });
    }
  });

  it("rejects oversized declared lengths and actual bodies independently", async () => {
    const api = isolatedApi();
    await api.reject("projects", 413, "PAYLOAD_TOO_LARGE", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": "65537",
      },
      body: "{}",
    });
    await api.reject("projects", 413, "PAYLOAD_TOO_LARGE", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "x".repeat(65536) }),
    });
  });
});
