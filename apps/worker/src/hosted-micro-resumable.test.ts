import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseRuntimeConfig } from "@framepilot/runtime";
import {
  GPT5_MINI_DIRECTOR_MODEL,
  type MicroDocumentaryCheckpoint,
} from "@framepilot/ai";
import {
  DOCUMENTARY_PACING_PROFILE_ID,
  MICRO_DOCUMENTARY_ENGINE,
  JobInputSchema,
} from "@framepilot/schemas";
import { type QueueJob, type WorkflowService } from "@framepilot/storage";
import { recoverableHostedMicro } from "./hosted-micro-resumable.ts";
import {
  reconcileHostedMicroAttempts,
  type RecoveryBinding,
} from "./hosted-micro-recovery.ts";

// The real Gateway adapter and documentary engine execute; only external
// network, spacing delay and DB operations are simulated in this unit test.
vi.mock("node:timers/promises", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:timers/promises")>()),
  setTimeout: vi.fn(async () => {}),
}));

const roots: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "fp-hosted-recovery-"));
  roots.push(root);
  vi.stubEnv("FRAMEPILOT_ENABLE_HOSTED_RECOVERY", "1");
  vi.stubEnv("FRAMEPILOT_ENABLE_MICRO_DOCUMENTARY", "1");
  const now = new Date().toISOString();
  const job: QueueJob = {
    id: "hosted-micro-job",
    input: JobInputSchema.parse({
      schemaVersion: 1,
      projectId: "test-project",
      revisionId: "test-revision",
      kind: "generate-storyboard",
      brief: {
        schemaVersion: 1,
        topic: "HTTP",
        audience: "Beginners",
        tone: "educational",
        language: "en",
        targetDurationSec: 900,
        format: { width: 1920, height: 1080, fps: 30 },
        themeId: "minimal-ink",
      },
      pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
      generationSelection: {
        provider: "vercel-ai-gateway",
        model: GPT5_MINI_DIRECTOR_MODEL,
        upstream: "gateway-default",
        authorized: true,
        documentaryEngine: MICRO_DOCUMENTARY_ENGINE,
        recoverSettledAttempts: true,
        budgetNanoUsd: 2_500_000_000,
        rates: {
          inputNanoUsd: 250,
          outputNanoUsd: 2000,
          verifiedDate: now.slice(0, 10),
        },
      },
    }),
    status: "running",
    attempt: 1,
    maxAttempts: 3,
    progress: 5,
    leaseToken: "test-lease",
    availableAt: now,
    createdAt: now,
    updatedAt: now,
  };
  if (
    job.input.kind !== "generate-storyboard" ||
    job.input.generationSelection?.provider !== "vercel-ai-gateway"
  )
    throw new Error("Wrong fixture");
  const binding: RecoveryBinding = {
    jobId: job.id,
    revisionId: job.input.revisionId,
    editVersion: 0,
    brief: job.input.brief,
    identity: {
      provider: "vercel-ai-gateway",
      model: GPT5_MINI_DIRECTOR_MODEL,
      upstream: "gateway-default",
      modelRevision: "unpinned-upstream",
    },
    selection: {
      budgetNanoUsd: job.input.generationSelection.budgetNanoUsd,
      rates: job.input.generationSelection.rates,
    },
  };
  let saved: MicroDocumentaryCheckpoint | undefined;
  const context = vi.fn(async () => ({
    state: {
      revision: { status: "draft", brief: binding.brief },
      editVersion: 0,
    },
    run: {
      generation_version: 0,
      generation_result: saved
        ? {
            kind: "micro-documentary-checkpoint",
            jobId: job.id,
            editVersion: 0,
            data: JSON.parse(JSON.stringify(saved)),
          }
        : null,
    },
  }));
  const save = vi.fn(
    async (
      _job: QueueJob,
      next: MicroDocumentaryCheckpoint,
      previous: unknown,
    ) => {
      expect(previous).toEqual(saved);
      saved = structuredClone(next);
    },
  );
  const publish = vi.fn();
  const withLease = vi.fn(
    async (_lease: unknown, callback: () => Promise<void>) => callback(),
  );
  const service = {
    context,
    queue: { withLease },
    saveDocumentaryCheckpoint: save,
    generationCompletion: publish,
  } as unknown as WorkflowService;
  const config = parseRuntimeConfig({ FRAMEPILOT_DATA_DIR: root }, root);
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  const path = (attempt: number) =>
    join(
      root,
      job.id + ".attempt-" + String(attempt).padStart(3, "0") + ".jsonl",
    );
  const run = (attempt = 1) =>
    recoverableHostedMicro(
      service,
      { ...job, attempt },
      new AbortController().signal,
      async () => {},
      config,
      root,
      "test-key-not-real",
    );
  return {
    binding,
    root,
    run,
    path,
    fetcher,
    save,
    publish,
    saved: () => saved,
    context,
  };
}

const response = (value: unknown) =>
  Response.json({
    model: GPT5_MINI_DIRECTOR_MODEL,
    choices: [
      {
        finish_reason: "stop",
        message: { role: "assistant", content: JSON.stringify(value) },
      },
    ],
    usage: { prompt_tokens: 100, completion_tokens: 20 },
  });

describe("explicit hosted micro recovery", () => {
  it("completes a full documentary from the same settled partial job without renewing its budget", async () => {
    const f = await fixture();
    let plan = 0;
    let scene = 0;
    let outlines = 0;
    let requests = 0;
    f.fetcher.mockImplementation(async (_url, init) => {
      requests++;
      const context = JSON.parse(
        JSON.parse(String(init?.body)).messages.at(-1).content,
      );
      if (requests === 12 || requests === 13)
        return response({ invalid: true });
      if (context.outlineLimits) {
        outlines++;
        return response({
          title: "HTTP explained",
          thesis: "A coherent introduction",
          terminology: ["HTTP"],
          sections: Array.from({ length: 8 }, (_, index) => ({
            heading: "Chapter " + (index + 1),
            objective: "Explore topic " + (index + 1),
          })),
        });
      }
      if (context.narrativeRole)
        return response({ objective: "Explain distinct concept " + ++plan });
      if (context.budget)
        return response({
          narration:
            [
              "Concept",
              String(++scene),
              ...Array.from(
                { length: context.budget.targetWords - 2 },
                () => "example",
              ),
            ].join(" ") + ".",
        });
      expect(context.type).toBe("typography");
      return response({ type: "typography", headline: "Concept " + scene });
    });
    await expect(f.run()).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(requests).toBe(13);
    expect(f.save).toHaveBeenCalledTimes(11);
    expect(f.publish).not.toHaveBeenCalled();
    const frozen = f.saved()!;
    const original = await readFile(f.path(1), "utf8");
    const reconciled = reconcileHostedMicroAttempts(
      f.binding,
      [original],
      frozen,
    );
    // The durable JSON representation drops explicit undefined optional
    // properties. Both that representation and the original parsed value
    // must reconcile, but changes to defined accepted content must fail.
    const persisted = JSON.parse(
      JSON.stringify(frozen),
    ) as MicroDocumentaryCheckpoint;
    expect(
      reconcileHostedMicroAttempts(f.binding, [original], persisted),
    ).toEqual(reconciled);
    const changed = structuredClone(persisted);
    changed.sections[0]!.scenes[0]!.narration.data.narration += " Changed.";
    expect(() =>
      reconcileHostedMicroAttempts(f.binding, [original], changed),
    ).toThrow("history is incomplete or inconsistent");
    const changedMetrics = structuredClone(persisted);
    changedMetrics.sections[0]!.scenes[0]!.narration.metrics.elapsedMs += 1;
    expect(() =>
      reconcileHostedMicroAttempts(f.binding, [original], changedMetrics),
    ).toThrow("history is incomplete or inconsistent");
    expect(reconciled.stage).toBe(11);
    expect(reconciled.requests).toBe(13);
    expect(reconciled.estimatedNanoUsd).toBe(13 * (100 * 250 + 20 * 2000));
    expect(reconciled.reservedNanoUsd).toBeGreaterThan(
      reconciled.estimatedNanoUsd,
    );
    // Altered bindings, missing seal, tampered amounts and DB disagreement
    // must all refuse to establish a continuation.
    expect(() =>
      reconcileHostedMicroAttempts(
        { ...f.binding, editVersion: 1 },
        [original],
        frozen,
      ),
    ).toThrow();
    expect(() =>
      reconcileHostedMicroAttempts(f.binding, [original], undefined),
    ).toThrow();
    expect(() =>
      reconcileHostedMicroAttempts(
        f.binding,
        [original.replace('"retryable-failure"', '"generation-ready"')],
        frozen,
      ),
    ).toThrow();
    expect(() =>
      reconcileHostedMicroAttempts(
        f.binding,
        [original.replace(/"reservedNanoUsd":\d+/, '"reservedNanoUsd":1')],
        frozen,
      ),
    ).toThrow();
    await f.run(2);
    expect(outlines).toBe(1);
    expect(plan).toBe(64);
    expect(scene).toBe(64);
    expect(requests).toBe(195);
    expect(f.save).toHaveBeenCalledTimes(193);
    expect(f.saved()?.sections[0]?.plan).toEqual(frozen.sections[0]?.plan);
    expect(f.saved()?.sections[0]?.scenes[0]).toEqual(
      frozen.sections[0]?.scenes[0],
    );
    expect(await readFile(f.path(1), "utf8")).toBe(original);
    const events = (await readFile(f.path(2), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(events[1]).toMatchObject({ event: "reserved", request: 14 });
    expect(events.at(-1)).toMatchObject({
      event: "generation-ready",
      usage: {
        requests: 195,
        budgetNanoUsd: f.binding.selection.budgetNanoUsd,
        unknownRequests: 0,
        blocked: false,
      },
    });
    expect(events.at(-1).usage.reservedNanoUsd).toBeGreaterThan(
      reconciled.reservedNanoUsd,
    );
    expect(events.at(-1).usage.reservedNanoUsd).toBeLessThanOrEqual(
      f.binding.selection.budgetNanoUsd,
    );
    expect(f.publish).toHaveBeenCalledTimes(1);
    expect(f.publish.mock.calls[0]?.[1].scenes).toHaveLength(64);
    await expect(f.run(3)).rejects.toThrow("could not reconcile");
    expect(requests).toBe(195);
  }, 30_000);

  it("reconciles two sealed attempts with global numbering and rejects a broken predecessor link", async () => {
    const f = await fixture();
    f.fetcher.mockImplementation(async () => response({ invalid: true }));
    await expect(f.run()).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    await expect(f.run(2)).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    const first = await readFile(f.path(1), "utf8");
    const second = await readFile(f.path(2), "utf8");
    const reconciled = reconcileHostedMicroAttempts(
      f.binding,
      [first, second],
      undefined,
    );
    expect(reconciled.requests).toBe(4);
    expect(reconciled.stage).toBe(0);
    expect(reconciled.reservedNanoUsd).toBe(4 * (32768 * 250 + 2048 * 2000));
    const broken = second.replace(
      /"previousSha256":"[a-f0-9]{64}"/,
      '"previousSha256":"' + "0".repeat(64) + '"',
    );
    expect(() =>
      reconcileHostedMicroAttempts(f.binding, [first, broken], undefined),
    ).toThrow();
    await expect(f.run(3)).rejects.toThrow("recovery stopped");
    expect(f.fetcher).toHaveBeenCalledTimes(6);
    expect(await readFile(f.path(3), "utf8")).not.toContain(
      '"event":"retryable-failure"',
    );
  });

  it("blocks continuation after an unknown outcome and preserves the original journal", async () => {
    const f = await fixture();
    f.fetcher.mockResolvedValueOnce(
      new Response("unavailable", { status: 503 }),
    );
    await expect(f.run()).rejects.toThrow("recovery stopped");
    const original = await readFile(f.path(1), "utf8");
    expect(original).toContain('"event":"unknown"');
    expect(original).not.toContain('"event":"retryable-failure"');
    await expect(f.run(2)).rejects.toThrow("could not reconcile");
    expect(f.fetcher).toHaveBeenCalledTimes(1);
    expect(await readdir(f.root)).toEqual([f.path(1).split("/").at(-1)]);
    expect(await readFile(f.path(1), "utf8")).toBe(original);
  });

  it("refuses an incomplete or forged history before opening a new attempt", async () => {
    const f = await fixture();
    await writeFile(f.path(1), '{"event":"attempt-opened"}\n', { mode: 0o600 });
    await expect(f.run(2)).rejects.toThrow("could not reconcile");
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(f.save).not.toHaveBeenCalled();
  });

  it("does not start without explicit recovery enablement", async () => {
    const f = await fixture();
    vi.stubEnv("FRAMEPILOT_ENABLE_HOSTED_RECOVERY", "0");
    await expect(f.run()).rejects.toThrow("disabled");
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(await readdir(f.root)).toEqual([]);
  });
});
