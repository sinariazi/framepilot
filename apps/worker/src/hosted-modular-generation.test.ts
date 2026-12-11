import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AiError,
  GPT5_MINI_DIRECTOR_MODEL,
  documentarySectionDurations,
} from "@framepilot/ai";
import { parseRuntimeConfig } from "@framepilot/runtime";
import {
  APPROVED_LOCAL_MODEL,
  CreativeBriefSchema,
  DOCUMENTARY_PACING_PROFILE_ID,
  MODULAR_DOCUMENTARY_ENGINE,
  GenerationSelectionSchema,
  JobInputSchema,
  ThemeSchema,
  SubmitJobResponseSchema,
  RevisionDetailResponseSchema,
} from "@framepilot/schemas";
import {
  createPool,
  testDatabaseUrl,
  migrate,
  leaseFor,
  WorkflowService,
  type QueueJob,
} from "@framepilot/storage";
import { hostedModularGeneration } from "./hosted-modular-generation.ts";
import { productionHandlers } from "./production.ts";
import { createLocalApi } from "../../studio/lib/local-api.ts";
import { preflightGenerationPacing } from "./documentary-pacing.ts";

vi.mock("node:timers/promises", async (original) => ({
  ...(await original<typeof import("node:timers/promises")>()),
  setTimeout: vi.fn(async () => {}),
}));
vi.mock("./documentary-pacing.ts", async (original) => ({
  ...(await original<typeof import("./documentary-pacing.ts")>()),
  preflightGenerationPacing: vi.fn(async () => {}),
}));

const brief = CreativeBriefSchema.parse({
  schemaVersion: 1,
  topic: "HTTP",
  audience: "Beginners",
  tone: "educational",
  language: "en",
  targetDurationSec: 900,
  format: { width: 1920, height: 1080, fps: 30 },
  themeId: "minimal-ink",
});
const theme = ThemeSchema.parse({
  schemaVersion: 1,
  id: "minimal-ink",
  name: "Minimal Ink",
  background: "#F5F2EA",
  foreground: "#202020",
  accent: "#285C75",
  font: "sans",
});
function selection() {
  return GenerationSelectionSchema.parse({
    provider: "vercel-ai-gateway",
    model: GPT5_MINI_DIRECTOR_MODEL,
    upstream: "gateway-default",
    authorized: true,
    documentaryEngine: MODULAR_DOCUMENTARY_ENGINE,
    budgetNanoUsd: 2_500_000_000,
    rates: {
      inputNanoUsd: 250,
      outputNanoUsd: 2000,
      verifiedDate: new Date().toISOString().slice(0, 10),
    },
  });
}
function enable() {
  vi.stubEnv("FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY", "1");
  vi.stubEnv("FRAMEPILOT_ENABLE_HOSTED_GENERATION", "1");
  vi.stubEnv("FRAMEPILOT_ENABLE_CALIBRATED_PACING", "1");
  vi.stubEnv("AI_GATEWAY_API_KEY", "test-key-not-real");
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("hosted modular dispatch", () => {
  it.each([
    "disabled",
    "hosted-disabled",
    "pacing-disabled",
    "local",
    "retry",
    "missing-pacing",
  ])(
    "fails closed before credentials, filesystem and inference (%s)",
    async (mode) => {
      enable();
      if (mode === "disabled")
        vi.stubEnv("FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY", "0");
      if (mode === "hosted-disabled")
        vi.stubEnv("FRAMEPILOT_ENABLE_HOSTED_GENERATION", "0");
      if (mode === "pacing-disabled")
        vi.stubEnv("FRAMEPILOT_ENABLE_CALIBRATED_PACING", "0");
      const root = await mkdtemp(join(tmpdir(), "fp-modular-route-"));
      try {
        const now = new Date().toISOString();
        const input = JobInputSchema.parse({
          schemaVersion: 1,
          kind: "generate-storyboard",
          projectId: "project",
          revisionId: "revision",
          brief,
          pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
          generationSelection:
            mode === "local"
              ? {
                  provider: "ollama",
                  documentaryEngine: MODULAR_DOCUMENTARY_ENGINE,
                }
              : selection(),
        });
        if (input.kind !== "generate-storyboard")
          throw Error("Unexpected input");
        const job: QueueJob = {
          id: "job",
          input:
            mode === "missing-pacing"
              ? { ...input, pacingProfileId: undefined }
              : input,
          status: "running",
          attempt: 1,
          maxAttempts: mode === "retry" ? 3 : 1,
          progress: 5,
          leaseToken: "lease",
          availableAt: now,
          createdAt: now,
          updatedAt: now,
        };
        const fetcher = vi.fn<typeof fetch>();
        vi.stubGlobal("fetch", fetcher);
        const fence = vi.fn();
        const service = {
          assertModularGenerationFence: fence,
        } as unknown as WorkflowService;
        await expect(
          hostedModularGeneration(
            service,
            job,
            new AbortController().signal,
            async () => {},
            parseRuntimeConfig({ FRAMEPILOT_DATA_DIR: root }, root),
          ),
        ).rejects.toThrow("not enabled or authorized");
        expect(preflightGenerationPacing).not.toHaveBeenCalled();
        expect(fence).not.toHaveBeenCalled();
        expect(fetcher).not.toHaveBeenCalled();
        expect(await readdir(root)).toEqual([]);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
  );
});

const databaseUrl = process.env.FRAMEPILOT_MODULAR_ROUTE_TEST_DATABASE_URL;
it.skipIf(!databaseUrl).each([false, true])(
  "publishes through Studio HTTP and real PostgreSQL (active timeout recovery %s)",
  async (recover) => {
    enable();
    vi.stubEnv(
      "FRAMEPILOT_ENABLE_ACTIVE_MODULAR_TIMEOUT_RECOVERY",
      recover ? "1" : "0",
    );
    const pool = createPool(testDatabaseUrl(databaseUrl!));
    const root = await mkdtemp(join(tmpdir(), "fp-modular-route-db-"));
    vi.stubEnv("FRAMEPILOT_DATA_DIR", root);
    vi.stubEnv("DATABASE_URL", testDatabaseUrl(databaseUrl!));
    vi.stubEnv("OLLAMA_BASE_URL", "http://127.0.0.1:1");
    vi.stubEnv("OLLAMA_MODEL", APPROVED_LOCAL_MODEL);
    try {
      const db = await pool.query<{ name: string }>(
        "SELECT current_database() AS name",
      );
      expect(db.rows[0]?.name).toBe("framepilot_test");
      await migrate(pool);
      const service = new WorkflowService(pool);
      const { projectId, revisionId } = await service.create(
        "Hosted modular route qualification",
        brief,
        theme,
      );
      const api = createLocalApi(
        () => pool,
        () => root,
      );
      const segments = ["revisions", revisionId, "jobs"];
      const submit = () =>
        api(
          new Request("http://127.0.0.1:3000/api/v1/" + segments.join("/"), {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              kind: "generate-storyboard",
              generationSelection: selection(),
              pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
            }),
          }),
          segments,
        );
      vi.stubEnv("FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY", "0");
      expect((await submit()).status).toBe(409);
      expect((await service.get(revisionId)).generation).toBeNull();
      enable();
      const response = await submit();
      expect(response.status).toBe(202);
      const submitted = SubmitJobResponseSchema.parse(await response.json());
      const job = await service.queue.claim({
        workerId: "modular-route-smoke",
        projectId,
        kinds: ["generate-storyboard"],
        workflowOnly: true,
        leaseMs: 120000,
      });
      expect(job?.id).toBe(submitted.jobId);
      expect(job?.maxAttempts).toBe(1);
      const directory = join(root, "hosted-modular-generation", job!.id);
      let requests = 0;
      let failures = 0;
      let timedOut = false;
      let laterChapterVisited = false;
      const fetcher = vi
        .fn<typeof fetch>()
        .mockImplementation(async (_url, init) => {
          requests++;
          const journal = (
            await readFile(join(directory, "session-001.usage.jsonl"), "utf8")
          )
            .trim()
            .split("\n");
          expect(JSON.parse(journal.at(-1)!)).toMatchObject({
            event: "reserved",
            request: requests,
          });
          const context = JSON.parse(
            JSON.parse(String(init?.body)).messages.at(-1).content,
          );
          let value: unknown;
          if (context.outlineLimits)
            value = {
              title: "HTTP explained",
              thesis: "A coherent introduction",
              terminology: ["HTTP"],
              sections: documentarySectionDurations(900).map((_, i) => ({
                heading: "Chapter " + (i + 1),
                objective: "Explore topic " + (i + 1),
              })),
            };
          else if (context.narrativeRole) {
            const chapter = Number(context.section.heading.split(" ").at(-1));
            if (
              recover &&
              chapter === 2 &&
              context.position === 3 &&
              !timedOut
            ) {
              timedOut = true;
              throw new AiError("TIMEOUT", "Fixture lost response.");
            }
            if (recover && timedOut && chapter > 2) laterChapterVisited = true;
            if (recover && timedOut && chapter === 2)
              expect(laterChapterVisited).toBe(true);
            if (chapter === 1 && context.position === 2 && failures < 2) {
              failures++;
              value = { objective: "Rejected ".repeat(100) };
            } else
              value = {
                objective:
                  "Explain distinct concept " +
                  ((chapter - 1) * 8 + context.position),
              };
          } else if (context.budget) {
            value = {
              narration:
                [
                  "Concept",
                  context.sceneObjective.split(" ").at(-1),
                  ...Array.from(
                    { length: context.budget.targetWords - 2 },
                    () => "example",
                  ),
                ].join(" ") + ".",
            };
          } else {
            expect(context.type).toBe("typography");
            value = {
              type: "typography",
              headline: "Concept " + context.narration.split(" ")[1],
            };
          }
          return Response.json({
            model: GPT5_MINI_DIRECTOR_MODEL,
            choices: [
              {
                finish_reason: "stop",
                message: { role: "assistant", content: JSON.stringify(value) },
              },
            ],
            usage: { prompt_tokens: 100, completion_tokens: 20 },
          });
        });
      vi.stubGlobal("fetch", fetcher);
      const handler = productionHandlers(service)["generate-storyboard"]!;
      const publish = await handler({
        job: job!,
        signal: new AbortController().signal,
        progress: async (value) => {
          await service.queue.progress(leaseFor(job!), value);
        },
      });
      expect(typeof publish).toBe("function");
      expect(requests).toBe(recover ? 196 : 195);
      expect(timedOut).toBe(recover);
      expect(laterChapterVisited).toBe(recover);
      expect(failures).toBe(2);
      expect(await readdir(directory)).toContain("session-001.outcome.json");
      expect(
        (await service.get(revisionId)).revision.storyboard,
      ).toBeUndefined();
      await service.queue.complete(leaseFor(job!), publish || undefined);
      const result = await api(
        new Request("http://127.0.0.1:3000/api/v1/revisions/" + revisionId),
        ["revisions", revisionId],
      );
      expect(result.status).toBe(200);
      const detail = RevisionDetailResponseSchema.parse(await result.json());
      expect(detail.generation?.status).toBe("completed");
      expect(detail.generationSelection?.documentaryEngine).toBe(
        MODULAR_DOCUMENTARY_ENGINE,
      );
      expect(detail.revision.status).toBe("draft");
      expect(detail.revision.storyboard?.scenes.length).toBe(64);
      expect(
        Math.round(
          detail.revision.storyboard!.scenes.reduce(
            (n, scene) => n + scene.estimatedDurationSec,
            0,
          ) * 10,
        ),
      ).toBe(9000);
      const rows = await pool.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM modular_generation_records WHERE job_id=$1",
        [job!.id],
      );
      expect(rows.rows[0]?.count).toBe("193");
      const saved = await service.get(revisionId);
      expect(saved.generationResult).toMatchObject({
        hostedUsage: {
          requests: recover ? 196 : 195,
          unknownRequests: recover ? 1 : 0,
          budgetNanoUsd: 2_500_000_000,
        },
        editorialApproval: false,
        measuredAudioCertified: false,
      });
      if (recover) {
        const journal = (
          await readFile(join(directory, "session-001.usage.jsonl"), "utf8")
        )
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        const unknown = journal.find((event) => event.event === "unknown");
        expect(unknown).toMatchObject({ code: "TIMEOUT" });
        const reservation = journal.find(
          (event) =>
            event.event === "reserved" && event.request === unknown.request,
        );
        expect(saved.generationResult).toMatchObject({
          activeTimeoutRecovery: {
            policy: "active-job-recorded-timeouts-v1",
            unknownReservedNanoUsd: reservation.reservedNanoUsd,
            billingReconciled: false,
          },
        });
        expect(
          JSON.parse(
            await readFile(
              join(directory, "episode-02", "attempt-001.outcome.json"),
              "utf8",
            ),
          ),
        ).toMatchObject({ status: "retryable", code: "TIMEOUT", stages: 2 });
        expect(
          JSON.parse(
            await readFile(
              join(directory, "episode-02", "attempt-002.start.json"),
              "utf8",
            ),
          ),
        ).toMatchObject({ stages: 2 });
        expect(
          JSON.parse(
            await readFile(
              join(directory, "episode-02", "attempt-002.outcome.json"),
              "utf8",
            ),
          ),
        ).toMatchObject({ status: "complete", stages: 24 });
      }
      const attempt = JSON.parse(
        await readFile(
          join(directory, "episode-01", "attempt-002.outcome.json"),
          "utf8",
        ),
      );
      expect(attempt.status).toBe("complete");
      await expect(
        handler({
          job: job!,
          signal: new AbortController().signal,
          progress: async () => {},
        }),
      ).rejects.toThrow();
      expect(fetcher).toHaveBeenCalledTimes(recover ? 196 : 195);
      console.log(
        JSON.stringify({
          status: "verified",
          hostedFixtureRequests: requests,
          externalRequests: 0,
          storyboardScenes: 64,
          plannedDurationSec: 900,
          acceptedRecords: 193,
          independentEpisodeRetry: true,
          studioSubmissionAndReadback: true,
          productionDispatch: true,
          originalCapPreserved: true,
          activeTimeoutRecovery: recover,
        }),
      );
    } finally {
      await pool.end();
      await rm(root, { recursive: true, force: true });
    }
  },
  120000,
);
