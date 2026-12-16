import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  parseResourceResponse,
  awaitInferenceReadiness,
  withHostResources,
  type ResourceRequest,
} from "./host-resources.ts";
import type { HandlerContext } from "./worker.ts";

const request: ResourceRequest = {
  version: 1,
  jobId: "f8d321d6-9b83-418f-82d5-7b39bbc432e1",
  nonce: "a1b321d6-9b83-418f-82d5-7b39bbc432e1",
  kind: "generate-storyboard",
};
const metrics = { diskFreeGiB: 41, memoryFreePercent: 45, swapUsedMiB: 8775 };
function response(overrides = {}) {
  return JSON.stringify({
    ...request,
    phase: "preflight",
    sampledAt: 100000,
    ready: true,
    reasons: [],
    sample: metrics,
    ...overrides,
  });
}
afterEach(() => vi.unstubAllEnvs());

describe("host resource readiness", () => {
  it("allows sufficient reported resources even with occupied swap", () => {
    expect(parseResourceResponse(response(), request, 100000).ready).toBe(true);
  });
  it("rejects stale, mismatched and falsely ready samples", () => {
    for (const raw of [
      response({ sampledAt: 70000 }),
      response({ nonce: "other" }),
      response({ sample: { ...metrics, memoryFreePercent: 10 } }),
      response({ sample: { ...metrics, diskFreeGiB: 10 } }),
    ])
      expect(() => parseResourceResponse(raw, request, 100000)).toThrow();
  });
  it("reports blocked readiness without requiring successful metrics", () => {
    expect(
      parseResourceResponse(
        response({ ready: false, sample: {}, reasons: ["unavailable"] }),
        request,
        100000,
      ).ready,
    ).toBe(false);
  });
  it("does not start a new inference using a stale or pressured sample", async () => {
    const read = vi
      .fn()
      .mockImplementationOnce(async () =>
        parseResourceResponse(
          response({ sampledAt: Date.now() - 1000 }),
          request,
        ),
      )
      .mockImplementationOnce(async () =>
        parseResourceResponse(
          response({
            sampledAt: Date.now(),
            ready: false,
            reasons: ["pressure"],
          }),
          request,
        ),
      )
      .mockImplementation(async () =>
        parseResourceResponse(response({ sampledAt: Date.now() }), request),
      );
    await awaitInferenceReadiness(read, new AbortController().signal, 1000, 5);
    expect(read).toHaveBeenCalledTimes(3);
  });
  it("stops at a safe boundary on persistent pressure or cancellation", async () => {
    const read = vi.fn(async () =>
      parseResourceResponse(
        response({
          sampledAt: Date.now(),
          ready: false,
          reasons: ["pressure"],
        }),
        request,
      ),
    );
    await expect(
      awaitInferenceReadiness(read, new AbortController().signal, 30, 5),
    ).rejects.toThrow("Host resources did not recover");
    const controller = new AbortController();
    controller.abort();
    await expect(
      awaitInferenceReadiness(read, controller.signal, 100, 5),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
  it("does not call generation when the native agent refuses readiness", async () => {
    vi.stubEnv("FRAMEPILOT_HOST_RESOURCES", "1");
    const dir = await mkdtemp(join(tmpdir(), "fp-resources-"));
    const context = {
      job: { id: request.jobId, input: { kind: request.kind } },
      signal: new AbortController().signal,
      progress: async () => {},
    } as unknown as HandlerContext;
    const handler = vi.fn(async () => {});
    const run = withHostResources(dir, context, handler);
    const rejected = expect(run).rejects.toThrow("blocked production");
    try {
      const bridge = join(dir, ".host-resources");
      let name: string | undefined;
      for (let i = 0; i < 100 && !name; i++) {
        const names = await readdir(bridge).catch(() => []);
        name = names.find((file) => file.endsWith(".request.json"));
        if (!name) await sleep(20);
      }
      if (!name) throw new Error("Missing host request");
      const nonce = name.split(".")[1];
      await writeFile(
        join(bridge, name.replace(".request.", ".response.")),
        response({
          nonce,
          sampledAt: Date.now(),
          ready: false,
          reasons: ["memory pressure"],
        }),
      );
      await rejected;
      expect(handler).not.toHaveBeenCalled();
      expect(await readdir(bridge)).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
