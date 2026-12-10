import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  GATEWAY_MODEL,
  GPT5_MINI_DIRECTOR_MODEL,
  GPT52_DIRECTOR_MODEL,
} from "./gateway.ts";
import { AiError } from "./types.ts";
import {
  continueInterruptedModularDocumentary,
  replayCompletedModularDocumentary,
} from "./documentary-modular-continuation.ts";
import { DOCUMENTARY_PACING_PROFILE } from "./pacing.ts";
import { documentarySectionDurations } from "./documentary.ts";
import {
  validateModularDocumentaryPlan,
  MODULAR_DOCUMENTARY_POLICY,
} from "./documentary-modular.ts";
import {
  runHostedModularDocumentary,
  runFreshHostedModularDocumentary,
} from "./documentary-modular-store.ts";

vi.mock("node:timers/promises", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:timers/promises")>()),
  setTimeout: vi.fn(async () => {}),
}));

const plan = validateModularDocumentaryPlan({
  policy: MODULAR_DOCUMENTARY_POLICY,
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
  identity: {
    provider: "vercel-ai-gateway",
    model: GPT5_MINI_DIRECTOR_MODEL,
    upstream: "gateway-default",
    modelRevision: "unpinned-upstream",
  },
  runId: "hosted-modular-fixture",
  outlineSourceRunId: "previous-outline",
  pacingProfileId: DOCUMENTARY_PACING_PROFILE.id,
  outline: {
    title: "HTTP explained",
    thesis: "A coherent introduction",
    terminology: ["HTTP"],
    sections: documentarySectionDurations(900).map((_, i) => ({
      heading: "Chapter " + (i + 1),
      objective: "Explore topic " + (i + 1),
    })),
  },
  outlineGeneration: {
    model: GPT5_MINI_DIRECTOR_MODEL,
    attempts: 1,
    metrics: { elapsedMs: 1, attempts: 1, reasoningRemoved: false },
  },
});
const reply = (value: unknown) =>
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
const dir = () =>
  realpathSync(mkdtempSync(join(tmpdir(), "fp-modular-hosted-")));
const rates = () => ({
  inputNanoUsd: 250,
  outputNanoUsd: 2000,
  verifiedDate: new Date().toISOString().slice(0, 10),
});
function fixture(root: string, outlineRepair = false, initialRequests = 0) {
  let failures = 0;
  let requests = initialRequests;
  const repaired: string[] = [];
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockImplementation(async (_url, init) => {
      requests++;
      // The global reservation must already be durable before every transmission.
      const journal = readdirSync(root)
        .filter((name) => name.endsWith(".usage.jsonl"))
        .sort()
        .at(-1)!;
      const event = JSON.parse(
        readFileSync(join(root, journal), "utf8").trim().split("\n").at(-1)!,
      );
      expect(event).toMatchObject({ event: "reserved", request: requests });
      const body = JSON.parse(String(init?.body));
      const context = JSON.parse(body.messages.at(-1).content);
      if (context.outlineLimits) {
        if (outlineRepair && !context.repair)
          return reply({ title: "Incomplete outline" });
        return reply(plan.outline);
      }
      if (context.narrativeRole) {
        expect(context.example).toEqual({
          objective: "Explain a specific mechanism",
        });
        expect(context.objectiveLimits).toContain("maximum 160 characters");
        const chapter = Number(context.section.heading.split(" ").at(-1));
        if (chapter === 1 && context.position === 2 && failures < 2) {
          failures++;
          if (context.repair) repaired.push(context.repair);
          return reply({ objective: "PRIVATE_REJECTED_TEXT ".repeat(20) });
        }
        return reply({
          objective:
            "Explain distinct concept " +
            ((chapter - 1) * 8 + context.position),
        });
      }
      if (context.budget) {
        const n = Number(context.sceneObjective.split(" ").at(-1));
        return reply({
          narration:
            [
              "Concept",
              String(n),
              ...Array.from(
                { length: context.budget.targetWords - 2 },
                () => "example",
              ),
            ].join(" ") + ".",
        });
      }
      expect(context.type).toBe("typography");
      return reply({
        type: "typography",
        headline: "Concept " + context.narration.split(" ")[1],
      });
    });
  const options = {
    authorized: true as const,
    apiKey: "test-key-not-real",
    model: GPT5_MINI_DIRECTOR_MODEL,
    rates: rates(),
    budgetNanoUsd: 2_500_000_000,
    fetchImpl,
  } satisfies Parameters<typeof runHostedModularDocumentary>[2];
  return { options, fetchImpl, repaired };
}

describe("detached hosted modular shared budget", () => {
  it("keeps historical plans readable and rejects a different approved model before writing a ledger", async () => {
    const root = dir();
    try {
      const historical = validateModularDocumentaryPlan({
        ...plan,
        identity: {
          ...plan.identity,
          model: GATEWAY_MODEL,
          upstream: "alibaba",
        },
        outlineGeneration: { ...plan.outlineGeneration, model: GATEWAY_MODEL },
      });
      expect(historical.identity.model).toBe(GATEWAY_MODEL);
      const f = fixture(root);
      await expect(
        runHostedModularDocumentary(root, historical, f.options),
      ).rejects.toThrow("exact plan identity");
      await expect(
        runHostedModularDocumentary(root, plan, {
          ...f.options,
          model: GPT52_DIRECTOR_MODEL,
        }),
      ).rejects.toThrow("exact plan identity");
      expect(readdirSync(root)).toEqual([]);
      expect(f.fetchImpl).not.toHaveBeenCalled();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("isolates a failed episode, resumes across sealed sessions and never renews its budget", async () => {
    const root = dir();
    try {
      const f = fixture(root);
      const first = await runHostedModularDocumentary(root, plan, {
        ...f.options,
        episodeIndices: [0, 1],
      });
      expect(first.status).toBe("incomplete");
      expect(first.completed).toEqual([1]);
      expect(first.usage.requests).toBe(27);
      expect(f.repaired).toHaveLength(1);
      expect(f.repaired[0]).toContain("objective (too_big)");
      expect(f.repaired[0]).not.toContain("PRIVATE_REJECTED_TEXT");
      const journal = join(root, "session-001.usage.jsonl");
      const original = readFileSync(journal, "utf8");
      const previousStage = join(root, "episode-01", "checkpoint-001.json");
      const saved = readFileSync(previousStage, "utf8");
      await expect(
        runHostedModularDocumentary(root, plan, {
          ...f.options,
          budgetNanoUsd: 2_600_000_000,
        }),
      ).rejects.toThrow("authorization changed");
      expect(f.fetchImpl).toHaveBeenCalledTimes(27);
      const result = await runHostedModularDocumentary(root, plan, f.options);
      expect(result.status).toBe("complete");
      expect(result.result?.storyboard.scenes).toHaveLength(64);
      expect(result.usage.requests).toBe(194);
      expect(result.usage.budgetNanoUsd).toBe(first.usage.budgetNanoUsd);
      expect(result.usage.reservedNanoUsd).toBeGreaterThan(
        first.usage.reservedNanoUsd,
      );
      expect(result.usage.estimatedReportedUsageNanoUsd).toBe(
        194 * (100 * 250 + 20 * 2000),
      );
      expect(result.usage.unknownRequests).toBe(0);
      expect(readFileSync(journal, "utf8")).toBe(original);
      expect(readFileSync(previousStage, "utf8")).toBe(saved);
      expect(
        JSON.parse(
          readFileSync(join(root, "session-002.usage.jsonl"), "utf8").split(
            "\n",
          )[0]!,
        ),
      ).toMatchObject({ event: "reserved", request: 28 });
      const replay = await runHostedModularDocumentary(root, plan, f.options);
      expect(replay).toEqual(result);
      expect(f.fetchImpl).toHaveBeenCalledTimes(194);
      writeFileSync(
        journal,
        original.replace(/"reservedNanoUsd":\d+/, '"reservedNanoUsd":1'),
      );
      await expect(
        runHostedModularDocumentary(root, plan, f.options),
      ).rejects.toThrow();
      expect(f.fetchImpl).toHaveBeenCalledTimes(194);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it("charges outline repair and independent episodes to the same original cap across sessions", async () => {
    const root = dir();
    try {
      const f = fixture(root, true);
      const request = { brief: plan.brief, runId: "fresh-modular-fixture" };
      const mutableOptions = {
        ...f.options,
        episodeIndices: [0, 1],
        async executionFence(phase: string) {
          if (phase === "authorization")
            Object.assign(mutableOptions, {
              model: GPT52_DIRECTOR_MODEL,
              budgetNanoUsd: 1,
            });
        },
      };
      const first = await runFreshHostedModularDocumentary(
        root,
        request,
        mutableOptions,
      );
      expect(first.status).toBe("incomplete");
      expect(first.completed).toEqual([1]);
      expect(first.usage.requests).toBe(29);
      expect(first.plan.outlineGeneration.attempts).toBe(2);
      expect(first.plan.outlineSourceRunId).toBe(request.runId);
      expect(first.usage.model).toBe(f.options.model);
      expect(first.usage.budgetNanoUsd).toBe(f.options.budgetNanoUsd);
      const masterPath = join(root, "plan.json");
      const originalPlan = readFileSync(masterPath, "utf8");
      const journal = join(root, "session-001.usage.jsonl");
      const originalJournal = readFileSync(journal, "utf8");
      await expect(
        runFreshHostedModularDocumentary(root, request, {
          ...f.options,
          budgetNanoUsd: 2_600_000_000,
        }),
      ).rejects.toThrow("authorization changed");
      expect(f.fetchImpl).toHaveBeenCalledTimes(29);
      const result = await runFreshHostedModularDocumentary(
        root,
        request,
        f.options,
      );
      expect(result.status).toBe("complete");
      expect(result.result?.storyboard.scenes).toHaveLength(64);
      expect(result.usage.requests).toBe(196);
      expect(result.usage.estimatedReportedUsageNanoUsd).toBe(
        196 * (100 * 250 + 20 * 2000),
      );
      expect(result.usage.budgetNanoUsd).toBe(first.usage.budgetNanoUsd);
      expect(result.usage.unknownRequests).toBe(0);
      expect(readFileSync(masterPath, "utf8")).toBe(originalPlan);
      expect(readFileSync(journal, "utf8")).toBe(originalJournal);
      expect(
        JSON.parse(
          readFileSync(join(root, "session-002.usage.jsonl"), "utf8").split(
            "\n",
          )[0]!,
        ),
      ).toMatchObject({
        event: "reserved",
        request: 30,
      });
      writeFileSync(
        masterPath,
        originalPlan.replace("HTTP explained", "Changed title"),
      );
      await expect(
        runFreshHostedModularDocumentary(root, request, f.options),
      ).rejects.toThrow();
      expect(f.fetchImpl).toHaveBeenCalledTimes(196);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it("does not start an outline if the application has conflicting evidence", async () => {
    const root = dir();
    try {
      const f = fixture(root);
      const persistence = {
        verifyPlan: vi.fn(async () => {
          throw Error("Conflicting database plan");
        }),
        plan: vi.fn(async () => {}),
        verifyEpisode: vi.fn(async () => {}),
        checkpoint: vi.fn(async () => {}),
      };
      await expect(
        runFreshHostedModularDocumentary(
          root,
          { brief: plan.brief, runId: "application-fixture" },
          {
            ...f.options,
            persistence,
          },
        ),
      ).rejects.toThrow("Conflicting database plan");
      expect(persistence.verifyPlan).toHaveBeenCalledWith(undefined);
      expect(f.fetchImpl).not.toHaveBeenCalled();
      expect(readdirSync(root)).not.toContain("session-001.usage.jsonl");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("awaits accepted database content and stops later requests if checkpoint persistence fails", async () => {
    const root = dir();
    try {
      const f = fixture(root);
      const persistence = {
        verifyPlan: vi.fn(async () => {}),
        plan: vi.fn(async () => {
          expect(readdirSync(root)).toContain("plan.json");
          expect(f.fetchImpl).toHaveBeenCalledTimes(1);
        }),
        verifyEpisode: vi.fn(async () => {}),
        checkpoint: vi.fn(async () => {
          expect(readdirSync(join(root, "episode-01"))).toContain(
            "checkpoint-001.json",
          );
          expect(f.fetchImpl).toHaveBeenCalledTimes(2);
          throw Error("Database write rejected");
        }),
      };
      await expect(
        runFreshHostedModularDocumentary(
          root,
          { brief: plan.brief, runId: "application-fixture" },
          {
            ...f.options,
            persistence,
          },
        ),
      ).rejects.toThrow("Database write rejected");
      expect(persistence.verifyPlan).toHaveBeenCalledWith(undefined);
      expect(persistence.plan).toHaveBeenCalledTimes(1);
      expect(persistence.verifyEpisode).toHaveBeenCalledTimes(1);
      expect(persistence.checkpoint).toHaveBeenCalledTimes(1);
      expect(f.fetchImpl).toHaveBeenCalledTimes(2);
      expect(readdirSync(root)).not.toContain("episode-02");
      expect(readdirSync(root)).not.toContain("session-001.outcome.json");
      await expect(
        runFreshHostedModularDocumentary(
          root,
          { brief: plan.brief, runId: "application-fixture" },
          {
            ...f.options,
            persistence,
          },
        ),
      ).rejects.toThrow("Unsealed");
      expect(f.fetchImpl).toHaveBeenCalledTimes(2);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("reconciles an unselected retained episode before any resumed spending", async () => {
    const root = dir();
    try {
      const f = fixture(root);
      const request = { brief: plan.brief, runId: "application-fixture" };
      const first = await runFreshHostedModularDocumentary(root, request, {
        ...f.options,
        episodeIndices: [1],
      });
      expect(first.completed).toEqual([1]);
      expect(f.fetchImpl).toHaveBeenCalledTimes(25);
      const persistence = {
        verifyPlan: vi.fn(async () => {}),
        plan: vi.fn(async () => {}),
        verifyEpisode: vi.fn(
          async (_plan: unknown, index: number, checkpoint: unknown) => {
            if (index === 1) {
              expect(checkpoint).toBeDefined();
              throw Error("Retained database checkpoint differs");
            }
          },
        ),
        checkpoint: vi.fn(async () => {}),
      };
      await expect(
        runFreshHostedModularDocumentary(root, request, {
          ...f.options,
          episodeIndices: [0],
          persistence,
        }),
      ).rejects.toThrow("Retained database checkpoint differs");
      expect(persistence.verifyEpisode).toHaveBeenCalledTimes(2);
      expect(f.fetchImpl).toHaveBeenCalledTimes(25);
      expect(readdirSync(root)).not.toContain("session-002.usage.jsonl");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("fails closed when the outline reservation cannot fit the original budget", async () => {
    const root = dir();
    try {
      const f = fixture(root);
      const request = { brief: plan.brief, runId: "fresh-modular-fixture" };
      const options = { ...f.options, budgetNanoUsd: 1 };
      await expect(
        runFreshHostedModularDocumentary(root, request, options),
      ).rejects.toThrow();
      expect(f.fetchImpl).not.toHaveBeenCalled();
      expect(readdirSync(root)).not.toContain("plan.json");
      expect(readdirSync(root)).not.toContain("episode-01");
      await expect(
        runFreshHostedModularDocumentary(root, request, options),
      ).rejects.toThrow("Unsealed");
      expect(f.fetchImpl).not.toHaveBeenCalled();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("retains outline usage and blocks all episodes if the plan persistence fence is lost", async () => {
    const root = dir();
    try {
      const f = fixture(root);
      const request = { brief: plan.brief, runId: "fresh-modular-fixture" };
      await expect(
        runFreshHostedModularDocumentary(root, request, {
          ...f.options,
          executionFence: async (phase) => {
            if (phase === "plan-persist") throw Error("stale edit version");
          },
        }),
      ).rejects.toThrow("execution fence rejected");
      expect(f.fetchImpl).toHaveBeenCalledTimes(1);
      expect(
        readFileSync(join(root, "session-001.usage.jsonl"), "utf8"),
      ).toContain('"event":"settled"');
      expect(readdirSync(root)).not.toContain("plan.json");
      expect(readdirSync(root)).not.toContain("episode-01");
      await expect(
        runFreshHostedModularDocumentary(root, request, f.options),
      ).rejects.toThrow("Unsealed");
      expect(f.fetchImpl).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("blocks all later episodes and any further session after uncertain usage", async () => {
    const root = dir();
    try {
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response("Unavailable", { status: 503 }));
      const options = {
        authorized: true as const,
        apiKey: "test-key-not-real",
        model: GPT5_MINI_DIRECTOR_MODEL,
        rates: rates(),
        budgetNanoUsd: 2_500_000_000,
        fetchImpl,
      } satisfies Parameters<typeof runHostedModularDocumentary>[2];
      await expect(
        runHostedModularDocumentary(root, plan, options),
      ).rejects.toThrow();
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(
        readFileSync(join(root, "session-001.usage.jsonl"), "utf8"),
      ).toContain('"event":"unknown"');
      expect(readdirSync(root)).not.toContain("session-001.outcome.json");
      expect(readdirSync(root)).not.toContain("episode-02");
      await expect(
        runHostedModularDocumentary(root, plan, options),
      ).rejects.toThrow("Unsealed");
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects a stale execution fence before creating production evidence", async () => {
    const root = dir();
    try {
      const f = fixture(root);
      await expect(
        runHostedModularDocumentary(root, plan, {
          ...f.options,
          executionFence: async () => {
            throw Error("stale lease");
          },
        }),
      ).rejects.toThrow("execution fence rejected");
      expect(readdirSync(root)).toEqual([]);
      expect(f.fetchImpl).not.toHaveBeenCalled();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("checks the fence after durable reservation but before transmission", async () => {
    const root = dir();
    try {
      const f = fixture(root);
      await expect(
        runHostedModularDocumentary(root, plan, {
          ...f.options,
          executionFence: async (phase) => {
            if (phase !== "transmit") return;
            expect(
              readFileSync(join(root, "session-001.usage.jsonl"), "utf8"),
            ).toContain('"event":"reserved"');
            throw Error("stale lease");
          },
        }),
      ).rejects.toThrow();
      expect(f.fetchImpl).not.toHaveBeenCalled();
      expect(
        readFileSync(join(root, "session-001.usage.jsonl"), "utf8"),
      ).toContain('"event":"unknown"');
      expect(readdirSync(root)).not.toContain("session-001.outcome.json");
      expect(readdirSync(root)).not.toContain("episode-02");
      await expect(
        runHostedModularDocumentary(root, plan, f.options),
      ).rejects.toThrow("Unsealed");
      expect(f.fetchImpl).not.toHaveBeenCalled();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("preserves settled usage and refuses checkpoint publication after losing the fence", async () => {
    const root = dir();
    try {
      const f = fixture(root);
      await expect(
        runHostedModularDocumentary(root, plan, {
          ...f.options,
          executionFence: async (phase) => {
            if (phase === "checkpoint") throw Error("stale revision");
          },
        }),
      ).rejects.toThrow();
      expect(f.fetchImpl).toHaveBeenCalledTimes(1);
      const journal = readFileSync(
        join(root, "session-001.usage.jsonl"),
        "utf8",
      );
      expect(journal).toContain('"event":"settled"');
      expect(journal).not.toContain('"event":"unknown"');
      expect(readdirSync(join(root, "episode-01"))).not.toContain(
        "checkpoint-001.json",
      );
      expect(readdirSync(root)).not.toContain("session-001.outcome.json");
      await expect(
        runHostedModularDocumentary(root, plan, f.options),
      ).rejects.toThrow("Unsealed");
      expect(f.fetchImpl).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses to seal a settled session after losing the execution fence", async () => {
    const root = dir();
    try {
      const f = fixture(root);
      await expect(
        runHostedModularDocumentary(root, plan, {
          ...f.options,
          episodeIndices: [0],
          executionFence: async (phase) => {
            if (phase === "session-seal") throw Error("stale lease");
          },
        }),
      ).rejects.toThrow("execution fence rejected");
      expect(f.fetchImpl).toHaveBeenCalledTimes(3);
      expect(readdirSync(join(root, "episode-01"))).toContain(
        "attempt-001.outcome.json",
      );
      expect(readdirSync(root)).not.toContain("session-001.outcome.json");
      await expect(
        runHostedModularDocumentary(root, plan, f.options),
      ).rejects.toThrow("Unsealed");
      expect(f.fetchImpl).toHaveBeenCalledTimes(3);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("does not transmit when the original reservation cap is too small", async () => {
    const root = dir();
    try {
      const f = fixture(root);
      await expect(
        runHostedModularDocumentary(root, plan, {
          ...f.options,
          budgetNanoUsd: 1,
        }),
      ).rejects.toThrow();
      expect(f.fetchImpl).not.toHaveBeenCalled();
      expect(readFileSync(join(root, "session-001.usage.jsonl"), "utf8")).toBe(
        "",
      );
      await expect(
        runHostedModularDocumentary(root, plan, {
          ...f.options,
          budgetNanoUsd: 1,
        }),
      ).rejects.toThrow("Unsealed");
      expect(f.fetchImpl).not.toHaveBeenCalled();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("detached original-cap continuation after a recorded timeout", () => {
  it("reuses complete and partial chapters, isolates a second timeout, and verifies all retained attempts before resuming", async () => {
    const root = dir();
    const recovery = dir();
    try {
      const first = fixture(root);
      let sent = 0;
      const request = { brief: plan.brief, runId: "timeout-recovery-fixture" };
      await expect(
        runFreshHostedModularDocumentary(root, request, {
          ...first.options,
          episodeIndices: [1, 2],
          fetchImpl: async (url, init) => {
            const response = await first.fetchImpl(url, init);
            if (++sent === 28)
              throw new AiError("TIMEOUT", "Simulated lost response.");
            return response;
          },
        }),
      ).rejects.toThrow("Simulated lost response");
      const original = readFileSync(
        join(root, "session-001.usage.jsonl"),
        "utf8",
      );
      expect(sent).toBe(28);
      const originalPlan = JSON.parse(
        readFileSync(join(root, "plan.json"), "utf8"),
      ).plan;
      const completedFile = join(root, "episode-02", "checkpoint-024.json");
      const partialFile = join(root, "episode-03", "checkpoint-002.json");
      const completedBytes = readFileSync(completedFile, "utf8");
      const partialBytes = readFileSync(partialFile, "utf8");
      const source = {
        sourceManifestSha256: "a".repeat(64),
        plan: originalPlan,
        originalJournal: original,
        originalCapNanoUsd: first.options.budgetNanoUsd,
        rates: first.options.rates,
        initial: [
          { index: 1, attempts: 1, checkpoint: JSON.parse(completedBytes) },
          { index: 2, attempts: 1, checkpoint: JSON.parse(partialBytes) },
        ],
      };
      const next = fixture(recovery, false, sent);
      let secondTimeout = false;
      const transport: typeof fetch = async (url, init) => {
        const response = await next.fetchImpl(url, init);
        const context = JSON.parse(
          JSON.parse(String(init?.body)).messages.at(-1).content,
        );
        if (!secondTimeout && context.section?.heading === "Chapter 3") {
          secondTimeout = true;
          expect(context.position).toBe(3);
          throw new AiError("TIMEOUT", "Second lost response.");
        }
        expect(context.section?.heading).not.toBe("Chapter 2");
        return response;
      };
      const options = { ...next.options, fetchImpl: transport };
      const firstRecovery = await continueInterruptedModularDocumentary(
        recovery,
        source,
        options,
      );
      expect(firstRecovery.status).toBe("incomplete");
      expect(firstRecovery.completed).toEqual([1, 3, 4, 5, 6, 7]);
      expect(firstRecovery.attempts[2]).toBe(2);
      expect(firstRecovery.totals.unknownRequests).toBe(2);
      const calls = next.fetchImpl.mock.calls.length;
      await expect(
        replayCompletedModularDocumentary(recovery, source),
      ).rejects.toThrow("Offline replay requires all episodes complete");
      expect(next.fetchImpl).toHaveBeenCalledTimes(calls);
      await expect(
        continueInterruptedModularDocumentary(
          recovery,
          { ...source, originalCapNanoUsd: 2_600_000_000 },
          options,
        ),
      ).rejects.toThrow("binding changed");
      expect(next.fetchImpl).toHaveBeenCalledTimes(calls);
      const result = await continueInterruptedModularDocumentary(
        recovery,
        source,
        options,
      );
      expect(result.status).toBe("complete");
      expect(result.result?.storyboard.scenes).toHaveLength(64);
      expect(result.attempts[1]).toBe(1);
      expect(result.attempts[2]).toBe(3);
      expect(result.totals.unknownRequests).toBe(2);
      expect(result.totals.reservedNanoUsd).toBeLessThan(
        source.originalCapNanoUsd,
      );
      expect(result.totals.requests).toBe(
        sent + next.fetchImpl.mock.calls.length,
      );
      expect(result.unreservedNanoUsd).toBe(
        source.originalCapNanoUsd - result.totals.reservedNanoUsd,
      );
      expect(readFileSync(completedFile, "utf8")).toBe(completedBytes);
      expect(readFileSync(partialFile, "utf8")).toBe(partialBytes);
      expect(readFileSync(join(root, "session-001.usage.jsonl"), "utf8")).toBe(
        original,
      );
      const finalCalls = next.fetchImpl.mock.calls.length;
      expect(await replayCompletedModularDocumentary(recovery, source)).toEqual(
        result,
      );
      expect(next.fetchImpl).toHaveBeenCalledTimes(finalCalls);
      expect(
        await continueInterruptedModularDocumentary(recovery, source, options),
      ).toEqual(result);
      expect(next.fetchImpl).toHaveBeenCalledTimes(finalCalls);
      const journal = join(recovery, "attempt-001.usage.jsonl");
      writeFileSync(
        journal,
        readFileSync(journal, "utf8").replace(
          /"reservedNanoUsd":\d+/,
          '"reservedNanoUsd":1',
        ),
      );
      await expect(
        continueInterruptedModularDocumentary(recovery, source, options),
      ).rejects.toThrow();
      expect(next.fetchImpl).toHaveBeenCalledTimes(finalCalls);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(recovery, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("active recorded timeout recovery boundaries", () => {
  it("requires a fresh application-owned fence and persistence", async () => {
    const root = dir();
    try {
      const f = fixture(root);
      await expect(
        runFreshHostedModularDocumentary(
          root,
          { brief: plan.brief, runId: "no-active-fence" },
          { ...f.options, recoverRecordedTimeouts: true },
        ),
      ).rejects.toThrow("active fresh application job");
      expect(f.fetchImpl).not.toHaveBeenCalled();
      expect(readdirSync(root)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it.each(["UNAVAILABLE", "TIMEOUT"] as const)(
    "fails closed for %s outside an eligible episode",
    async (code) => {
      const root = dir();
      try {
        const f = fixture(root);
        let sent = 0;
        const options = {
          ...f.options,
          recoverRecordedTimeouts: true,
          executionFence: async () => {},
          persistence: {
            verifyPlan: async () => {},
            plan: async () => {},
            verifyEpisode: async () => {},
            checkpoint: async () => {},
          },
          fetchImpl: async (
            url: Parameters<typeof fetch>[0],
            init?: Parameters<typeof fetch>[1],
          ) => {
            const response = await f.fetchImpl(url, init);
            if (++sent === (code === "TIMEOUT" ? 1 : 2))
              throw new AiError(code, "Fixture blocked.");
            return response;
          },
        };
        const request = { brief: plan.brief, runId: "active-blocked-" + code };
        await expect(
          runFreshHostedModularDocumentary(root, request, options),
        ).rejects.toThrow("Fixture blocked");
        expect(sent).toBe(code === "TIMEOUT" ? 1 : 2);
        expect(readdirSync(root)).not.toContain("session-001.outcome.json");
        await expect(
          runFreshHostedModularDocumentary(root, request, options),
        ).rejects.toThrow("Unsealed");
        expect(f.fetchImpl).toHaveBeenCalledTimes(sent);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
  );
});
