import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseRuntimeConfig } from "@framepilot/runtime";
import {
  DOCUMENTARY_PACING_PROFILE_ID,
  MICRO_DOCUMENTARY_ENGINE,
  MODULAR_DOCUMENTARY_ENGINE,
  JobInputSchema,
} from "@framepilot/schemas";
import { type QueueJob, type WorkflowService } from "@framepilot/storage";
import { hostedGeneration } from "./hosted-generation.ts";

const workspaces: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await Promise.all(
    workspaces
      .splice(0)
      .map((root) => rm(root, { recursive: true, force: true })),
  );
});

async function fixture(budgetNanoUsd = 100_000_000, retired = false) {
  const root = await mkdtemp(join(tmpdir(), "fp061-worker-"));
  workspaces.push(root);
  vi.stubEnv("FRAMEPILOT_ENABLE_HOSTED_GENERATION", "1");
  vi.stubEnv("AI_GATEWAY_API_KEY", "test-key-not-real");
  const config = parseRuntimeConfig({ FRAMEPILOT_DATA_DIR: root }, root);
  const now = new Date().toISOString();
  const job: QueueJob = {
    id: "hosted-job",
    input: JobInputSchema.parse({
      schemaVersion: 1,
      projectId: "test-project",
      revisionId: "test-revision",
      kind: "generate-storyboard",
      brief: {
        schemaVersion: 1,
        topic: "HTTP requests",
        audience: "Beginners",
        tone: "educational",
        language: "en",
        targetDurationSec: 30,
        format: { width: 1920, height: 1080, fps: 30 },
        themeId: "minimal-ink",
      },
      generationSelection: {
        provider: "vercel-ai-gateway",
        model: retired ? "alibaba/qwen4-35b-a3b" : "openai/gpt-5-mini",
        upstream: retired ? "alibaba" : "gateway-default",
        authorized: true,
        budgetNanoUsd,
        rates: {
          inputNanoUsd: 250,
          outputNanoUsd: 2000,
          verifiedDate: now.slice(0, 10),
        },
      },
    }),
    status: "running",
    attempt: 1,
    maxAttempts: 1,
    progress: 5,
    leaseToken: "test-lease",
    availableAt: now,
    createdAt: now,
    updatedAt: now,
  };
  const path = join(root, "hosted-generation", job.id + ".jsonl");
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  const withLease = vi.fn(
    async (_lease: unknown, callback: () => Promise<void>) => callback(),
  );
  const publish = vi.fn();
  const service = {
    queue: { withLease },
    generationCompletion: publish,
  } as unknown as WorkflowService;
  const run = (input = job) =>
    hostedGeneration(
      service,
      input,
      new AbortController().signal,
      async () => {},
      config,
    );
  const events = async () =>
    (await readFile(path, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
  return { job, root, path, run, events, fetcher, withLease, publish };
}

describe("hosted generation job fences (no real network)", () => {
  it("leaves retired jobs readable and refuses to execute them", async () => {
    const f = await fixture(100_000_000, true);
    await expect(f.run()).rejects.toThrow("disabled");
    expect(await readdir(f.root)).toEqual([]);
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(f.withLease).not.toHaveBeenCalled();
  });

  it("refuses calibrated hosted generation before opening a journal or transmitting", async () => {
    const f = await fixture();
    vi.stubEnv("FRAMEPILOT_ENABLE_CALIBRATED_PACING", "0");
    const input = f.job.input;
    if (input.kind !== "generate-storyboard") throw new Error("Wrong fixture");
    await expect(
      f.run({
        ...f.job,
        input: {
          ...input,
          pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
          brief: { ...input.brief, targetDurationSec: 900 },
        },
      }),
    ).rejects.toThrow("pacing is disabled");
    expect(await readdir(f.root)).toEqual([]);
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(f.withLease).not.toHaveBeenCalled();
  });

  it("refuses disabled micro documentary before reading pacing assets or opening a journal", async () => {
    const f = await fixture();
    vi.stubEnv("FRAMEPILOT_ENABLE_MICRO_DOCUMENTARY", "0");
    const input = f.job.input;
    if (input.kind !== "generate-storyboard" || !input.generationSelection)
      throw new Error("Wrong fixture");
    await expect(
      f.run({
        ...f.job,
        input: {
          ...input,
          brief: { ...input.brief, targetDurationSec: 900 },
          pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
          generationSelection: {
            ...input.generationSelection,
            documentaryEngine: MICRO_DOCUMENTARY_ENGINE,
          },
        },
      }),
    ).rejects.toThrow("Micro documentary generation is disabled");
    expect(await readdir(f.root)).toEqual([]);
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(f.withLease).not.toHaveBeenCalled();
  });

  it("does not fall back to micro generation for a modular selection", async () => {
    const f = await fixture();
    vi.stubEnv("FRAMEPILOT_ENABLE_MICRO_DOCUMENTARY", "1");
    vi.stubEnv("FRAMEPILOT_ENABLE_CALIBRATED_PACING", "1");
    const input = f.job.input;
    if (input.kind !== "generate-storyboard" || !input.generationSelection)
      throw Error("Wrong fixture");
    await expect(
      f.run({
        ...f.job,
        input: {
          ...input,
          brief: { ...input.brief, targetDurationSec: 900 },
          pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
          generationSelection: {
            ...input.generationSelection,
            documentaryEngine: MODULAR_DOCUMENTARY_ENGINE,
          },
        },
      }),
    ).rejects.toThrow(
      "Micro documentary generation is disabled or incompatible",
    );
    expect(await readdir(f.root)).toEqual([]);
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(f.withLease).not.toHaveBeenCalled();
    expect(f.publish).not.toHaveBeenCalled();
  });

  it("does not transmit if worker enablement is absent", async () => {
    const f = await fixture();
    vi.stubEnv("FRAMEPILOT_ENABLE_HOSTED_GENERATION", "0");
    await expect(f.run()).rejects.toThrow("disabled");
    expect(await readdir(f.root)).toEqual([]);
    expect(f.fetcher).not.toHaveBeenCalled();
  });

  it("refuses a replay or multi-attempt hosted job before transmission", async () => {
    const f = await fixture();
    await expect(f.run({ ...f.job, attempt: 2 })).rejects.toThrow("disabled");
    await expect(f.run({ ...f.job, maxAttempts: 3 })).rejects.toThrow(
      "disabled",
    );
    expect(f.fetcher).not.toHaveBeenCalled();
  });

  it("persists the reservation before HTTP and refuses a repeated job ID", async () => {
    const f = await fixture();
    f.fetcher.mockImplementationOnce(async () => {
      expect((await f.events()).map((event) => event.event)).toEqual([
        "authorized",
        "reserved",
      ]);
      return new Response("throttled", { status: 429 });
    });
    await expect(f.run()).rejects.toMatchObject({ code: "HTTP_ERROR" });
    expect(f.fetcher).toHaveBeenCalledTimes(1);
    expect(f.withLease).toHaveBeenCalledTimes(1);
    expect(f.publish).not.toHaveBeenCalled();
    const events = await f.events();
    expect(events.map((event) => event.event)).toEqual([
      "authorized",
      "reserved",
      "unknown",
      "attempt-rejected",
    ]);
    expect(JSON.stringify(events)).not.toContain("test-key-not-real");
    await expect(f.run()).rejects.toMatchObject({ code: "EEXIST" });
    expect(f.fetcher).toHaveBeenCalledTimes(1);
    expect(await f.events()).toEqual(events);
  });

  it("fails closed when the lease fence is lost", async () => {
    const f = await fixture();
    f.withLease.mockRejectedValueOnce(new Error("lost lease"));
    await expect(f.run()).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect(f.fetcher).not.toHaveBeenCalled();
    expect((await f.events()).map((event) => event.event)).toEqual([
      "authorized",
      "reserved",
      "unknown",
      "attempt-rejected",
    ]);
  });

  it("does not transmit when the first request cannot be reserved", async () => {
    const f = await fixture(1);
    await expect(f.run()).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(f.withLease).not.toHaveBeenCalled();
    expect(f.fetcher).not.toHaveBeenCalled();
    expect((await f.events()).map((event) => event.event)).toEqual([
      "authorized",
      "attempt-rejected",
    ]);
  });
});
