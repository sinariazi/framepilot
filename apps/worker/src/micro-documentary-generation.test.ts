import { afterEach, describe, expect, it, vi } from "vitest";
import {
  documentarySectionDurations,
  segmentCount,
  GatewayProvider,
  GPT5_MINI_DIRECTOR_MODEL,
  type AiProvider,
  type GenerationRequest,
  type MicroDocumentaryCheckpoint,
} from "@framepilot/ai";
import {
  DOCUMENTARY_PACING_PROFILE_ID,
  MICRO_DOCUMENTARY_ENGINE,
  JobInputSchema,
} from "@framepilot/schemas";
import { type QueueJob, type WorkflowService } from "@framepilot/storage";
import { requiresCalibratedSpeech } from "./documentary-pacing.ts";
import { runMicroDocumentary } from "./micro-documentary-generation.ts";

const brief = {
  schemaVersion: 1,
  topic: "HTTP",
  audience: "Beginners",
  tone: "educational",
  language: "en",
  targetDurationSec: 900,
  format: { width: 1920, height: 1080, fps: 30 },
  themeId: "minimal-ink",
};
const durations = documentarySectionDurations(900);
const totalScenes = durations.reduce(
  (sum, duration) => sum + segmentCount(duration),
  0,
);
const identity = {
  provider: "ollama",
  model: "fixture",
  digest: "a".repeat(64),
} as const;
const hostedIdentity = {
  provider: "vercel-ai-gateway",
  model: GPT5_MINI_DIRECTOR_MODEL,
  upstream: "gateway-default",
  modelRevision: "unpinned-upstream",
} as const;
const outline = {
  title: "HTTP explained",
  thesis: "A coherent introduction",
  terminology: ["HTTP"],
  sections: durations.map((_, index) => ({
    heading: "Chapter " + (index + 1),
    objective: "Explore topic " + (index + 1),
  })),
};
function job(hosted = false): QueueJob {
  const now = new Date().toISOString();
  return {
    id: "micro-job",
    input: JobInputSchema.parse({
      schemaVersion: 1,
      projectId: "fixture-project",
      revisionId: "fixture-revision",
      kind: "generate-storyboard",
      brief,
      pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
      generationSelection: hosted
        ? {
            provider: "vercel-ai-gateway",
            model: GPT5_MINI_DIRECTOR_MODEL,
            upstream: "gateway-default",
            authorized: true,
            budgetNanoUsd: 100_000_000,
            rates: {
              inputNanoUsd: 250,
              outputNanoUsd: 2000,
              verifiedDate: now.slice(0, 10),
            },
            documentaryEngine: MICRO_DOCUMENTARY_ENGINE,
          }
        : { provider: "ollama", documentaryEngine: MICRO_DOCUMENTARY_ENGINE },
    }),
    status: "running",
    attempt: 1,
    maxAttempts: hosted ? 1 : 3,
    progress: 5,
    leaseToken: "fixture-lease",
    availableAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

function fixture(startScene = 0, startPlan = startScene) {
  let scene = startScene;
  let plan = startPlan;
  let calls = 0;
  const provider: AiProvider = {
    async listModels() {
      return [{ name: identity.model, digest: identity.digest }];
    },
    async unload() {},
    async generate<T>(request: GenerationRequest<T>) {
      calls++;
      const context = JSON.parse(request.messages.at(-1)!.content);
      let response: unknown;
      if (context.outlineLimits) response = outline;
      else if (context.narrativeRole)
        response = { objective: "Explain distinct concept " + ++plan };
      else if (context.budget)
        response = {
          narration:
            [
              "Concept",
              String(++scene),
              ...Array.from(
                { length: context.budget.targetWords - 2 },
                () => "example",
              ),
            ].join(" ") + ".",
        };
      else if (context.type === "typography")
        response = { type: "typography", headline: "Concept " + scene };
      else throw new Error("Unexpected request");
      return {
        data: request.validator.parse(response),
        model: identity.model,
        metrics: { elapsedMs: 1, attempts: 1, reasoningRemoved: false },
      };
    },
  };
  return { provider, calls: () => calls };
}

function serviceFixture() {
  let saved: MicroDocumentaryCheckpoint | undefined;
  const save = vi.fn(
    async (
      _job: QueueJob,
      checkpoint: MicroDocumentaryCheckpoint,
      previous: unknown,
    ) => {
      expect(previous).toEqual(saved);
      saved = structuredClone(checkpoint);
    },
  );
  const lease = vi.fn(async (_lease: unknown, callback: () => Promise<void>) =>
    callback(),
  );
  const service = {
    queue: { withLease: lease },
    saveDocumentaryCheckpoint: save,
  } as unknown as WorkflowService;
  return { service, save, lease, saved: () => saved };
}
const signal = () => new AbortController().signal;
afterEach(() => vi.unstubAllEnvs());

describe("micro documentary worker adapter", () => {
  it("fails closed before any inference or persistence when disabled", async () => {
    vi.stubEnv("FRAMEPILOT_ENABLE_MICRO_DOCUMENTARY", "0");
    const f = fixture();
    const db = serviceFixture();
    await expect(
      runMicroDocumentary(
        db.service,
        job(),
        f.provider,
        identity,
        signal(),
        async () => {},
      ),
    ).rejects.toThrow("disabled");
    expect(f.calls()).toBe(0);
    expect(db.save).not.toHaveBeenCalled();
    expect(db.lease).not.toHaveBeenCalled();
  });

  it("recovers a same-job partial checkpoint and publishes only a completed draft", async () => {
    vi.stubEnv("FRAMEPILOT_ENABLE_MICRO_DOCUMENTARY", "1");
    const db = serviceFixture();
    const f = fixture();
    const controller = new AbortController();
    const firstSectionScenes = segmentCount(durations[0]!);
    const stopAfter = 1 + firstSectionScenes + 2;
    await expect(
      runMicroDocumentary(
        db.service,
        job(),
        f.provider,
        identity,
        controller.signal,
        async () => {
          if (db.save.mock.calls.length === stopAfter)
            controller.abort(new Error("Fixture interruption"));
        },
      ),
    ).rejects.toThrow("Fixture interruption");
    expect(f.calls()).toBe(stopAfter);
    const frozen = db.saved()!;
    const record = {
      generationResult: {
        kind: "micro-documentary-checkpoint",
        jobId: job().id,
        editVersion: 0,
        data: JSON.parse(JSON.stringify(frozen)),
      },
      version: 0,
    };
    const next = fixture(1, firstSectionScenes);
    const progress: number[] = [];
    const result = await runMicroDocumentary(
      db.service,
      { ...job(), attempt: 2 },
      next.provider,
      identity,
      signal(),
      async (value) => {
        progress.push(value);
      },
      record,
    );
    expect(next.calls()).toBe(1 + totalScenes * 3 - stopAfter);
    expect(db.save.mock.calls).toHaveLength(1 + totalScenes * 3);
    expect(result.checkpoint.sections[0]?.plan).toEqual(
      frozen.sections[0]?.plan,
    );
    expect(result.checkpoint.sections[0]?.scenes[0]).toEqual(
      frozen.sections[0]?.scenes[0],
    );
    expect(result.storyboard.scenes).toHaveLength(totalScenes);
    expect(result.editorialApproval).toBe(false);
    expect(
      requiresCalibratedSpeech({
        promptVersion: result.promptVersion,
        generationResult: result,
      }),
    ).toBe(true);
    expect(progress.at(-1)).toBe(85);
    expect(
      progress.every(
        (value, index) => index === 0 || value >= progress[index - 1]!,
      ),
    ).toBe(true);

    const blocked = fixture();
    await expect(
      runMicroDocumentary(
        db.service,
        { ...job(), attempt: 2 },
        blocked.provider,
        identity,
        signal(),
        async () => {},
        { ...record, version: 1 },
      ),
    ).rejects.toThrow("revision changed");
    expect(blocked.calls()).toBe(0);
    await expect(
      runMicroDocumentary(
        db.service,
        { ...job(), attempt: 2 },
        blocked.provider,
        { ...identity, digest: "b".repeat(64) },
        signal(),
        async () => {},
        record,
      ),
    ).rejects.toThrow("binding changed");
    expect(blocked.calls()).toBe(0);
  });

  it("journals hosted outline acceptance and refuses any hosted retry", async () => {
    vi.stubEnv("FRAMEPILOT_ENABLE_MICRO_DOCUMENTARY", "1");
    const db = serviceFixture();
    const events: unknown[] = [];
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          model: GPT5_MINI_DIRECTOR_MODEL,
          choices: [
            {
              finish_reason: "stop",
              message: { role: "assistant", content: JSON.stringify(outline) },
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 100 },
        }),
      ),
    );
    const provider = new GatewayProvider({
      authorized: true,
      apiKey: "test-key-not-real",
      model: GPT5_MINI_DIRECTOR_MODEL,
      rates: {
        inputNanoUsd: 250,
        outputNanoUsd: 2000,
        verifiedDate: new Date().toISOString().slice(0, 10),
      },
      budgetNanoUsd: 100_000_000,
      recordUsage: (event) => events.push(event),
      fetchImpl,
    });
    const journal = (event: unknown) => {
      events.push(event);
    };
    await expect(
      runMicroDocumentary(
        db.service,
        { ...job(true), attempt: 2 },
        provider,
        hostedIdentity,
        signal(),
        async () => {},
        undefined,
        journal,
      ),
    ).rejects.toThrow("authorization changed");
    expect(fetchImpl).not.toHaveBeenCalled();
    const controller = new AbortController();
    await expect(
      runMicroDocumentary(
        db.service,
        job(true),
        provider,
        hostedIdentity,
        controller.signal,
        async () => {
          controller.abort(new Error("Stop after outline"));
        },
        undefined,
        journal,
      ),
    ).rejects.toThrow("Stop after outline");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(events.map((event) => (event as { event: string }).event)).toEqual([
      "reserved",
      "settled",
      "micro-documentary-checkpoint",
    ]);
    expect(db.saved()?.sections).toEqual([]);
  });
});
