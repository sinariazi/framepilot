import assert from "node:assert/strict";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import timers, { setTimeout as sleep } from "node:timers/promises";
import { syncBuiltinESMExports } from "node:module";
import { reconcileHostedMicroAttempts } from "./hosted-micro-recovery.ts";
import {
  GPT5_MINI_DIRECTOR_MODEL,
  reconcileMicroUsage,
  MicroDocumentaryCheckpointSchema,
  inspectMicroDocumentaryCheckpoint,
} from "@framepilot/ai";
import {
  CreativeBriefSchema,
  MICRO_DOCUMENTARY_ENGINE,
  StoryboardSchema,
  ThemeSchema,
} from "@framepilot/schemas";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  WorkflowService,
  createPool,
  migrate,
  type QueueJob,
} from "@framepilot/storage";
import { runWorker } from "./worker.ts";
import themeInput from "../../../examples/theme.json" with { type: "json" };

const model = GPT5_MINI_DIRECTOR_MODEL;
const fakeKey = "fixture-only-not-a-real-gateway-key";
const profileId = "kokoro-af-sarah-en-us-1.0-fp059-v1";

async function main() {
  const role = process.env.FP059_TEST_ROLE ?? "";
  const url = new URL(process.env.FP059_DATABASE_URL ?? "");
  assert.match(role, /^fp059_[a-f0-9]{16}$/);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.ok(Number(url.port) > 1024 && Number(url.port) !== 5433);
  assert.equal(url.username, role);
  assert.equal(url.pathname, "/" + role);
  assert.match(url.password, /^[a-f0-9]{48}$/);
  assert.equal(url.search + url.hash, "");
  const root = findWorkspaceRoot();
  const out = await realpath(process.env.FP059_TARGET ?? "");
  assert.equal(dirname(out), await realpath(resolve(root, "tmp")));
  assert.match(
    basename(out),
    /^fp059-hosted-micro-integration-[a-zA-Z0-9_-]+$/,
  );
  const config = loadRuntimeConfig();
  assert.equal(config.databaseUrl, url.toString());
  assert.equal(config.dataDir, join(out, "data"));
  assert.equal(process.env.AI_GATEWAY_API_KEY, fakeKey);
  assert.equal(process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION, "1");
  assert.equal(process.env.FRAMEPILOT_ENABLE_HOSTED_RECOVERY, "1");
  assert.equal(process.env.FRAMEPILOT_ENABLE_CALIBRATED_PACING, "1");
  assert.equal(process.env.FRAMEPILOT_ENABLE_MICRO_DOCUMENTARY, "1");
  assert.equal(config.ollamaBaseUrl, "http://127.0.0.1:1");
  assert.equal(config.ollamaModel, "qwen3:4b");
  const save = (name: string, value: unknown) =>
    writeFile(join(out, name), JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  const pool = createPool(url.toString());
  const service = new WorkflowService(pool);
  const realSleep = timers.setTimeout;
  const realFetch = globalThis.fetch;
  let spacingCalls = 0;
  try {
    assert.deepEqual(
      (
        await pool.query(
          "SELECT current_database() AS name,current_user AS role",
        )
      ).rows,
      [{ name: role, role }],
    );
    if (process.argv[2] === "seed") {
      assert.deepEqual(
        await migrate(pool),
        Array.from({ length: 23 }, (_, i) => i + 1),
      );
      const project = await service.create(
        "FP-059 micro documentary fixture",
        CreativeBriefSchema.parse({
          schemaVersion: 1,
          topic: "How computer systems work",
          audience: "Beginner software engineers",
          tone: "educational",
          language: "en",
          targetDurationSec: 900,
          format: { width: 1920, height: 1080, fps: 30 },
          themeId: "minimal-ink",
        }),
        ThemeSchema.parse(themeInput),
      );
      await save("project.json", project);
      return;
    }
    assert.equal(process.argv[2], "verify");
    const project = JSON.parse(
      await readFile(join(out, "project.json"), "utf8"),
    );
    const before = await service.get(project.revisionId);
    assert(before.generation && before.generation.status === "queued");
    assert.equal(before.generationSelection?.provider, "vercel-ai-gateway");
    assert.equal(before.pacingProfileId, profileId);
    assert.equal(before.revision.storyboard, undefined);
    const queued = await service.getWorkflowJob(before.generation.id);
    assert(queued && queued.input.kind === "generate-storyboard");
    assert.deepEqual(
      queued.input.generationSelection,
      before.generationSelection,
    );
    const selection = queued.input.generationSelection;
    assert(selection?.provider === "vercel-ai-gateway");
    assert.equal(selection.model, model);
    assert.equal(selection.documentaryEngine, MICRO_DOCUMENTARY_ENGINE);
    assert.equal(selection.recoverSettledAttempts, true);
    assert.equal(selection.authorized, true);
    assert.equal(selection.budgetNanoUsd, 2_500_000_000);
    assert.equal(selection.rates.inputNanoUsd, 250);
    assert.equal(selection.rates.outputNanoUsd, 2000);
    assert.equal(queued.maxAttempts, 3);
    assert.equal(queued.input.pacingProfileId, profileId);
    assert.equal(
      (await pool.query("SELECT count(*)::int AS n FROM jobs")).rows[0].n,
      1,
    );
    await save("queued-state.json", before);
    const identity = {
      provider: "vercel-ai-gateway",
      model,
      upstream: "gateway-default",
      modelRevision: "unpinned-upstream",
    } as const;
    const binding = { brief: queued.input.brief, identity, runId: queued.id };
    const accepted: string[] = [];
    let rejected = 0;
    let attempted = 0;
    let plans = 0;
    let scene = 0;
    let interrupted = false;
    const stopAfter = 11; // outline, eight objectives, first narration and visual
    let frozen:
      ReturnType<typeof MicroDocumentaryCheckpointSchema.parse> | undefined;
    let firstJob: QueueJob | undefined;
    const readCheckpoint = async () => {
      const current = await service.get(project.revisionId);
      assert.equal(current.revision.storyboard, undefined);
      const record = current.generationResult as {
        kind: string;
        jobId: string;
        editVersion: number;
        data: unknown;
      } | null;
      if (!record) return undefined;
      assert.equal(record.kind, "micro-documentary-checkpoint");
      assert.equal(record.jobId, queued.id);
      assert.equal(record.editVersion, current.editVersion);
      const checkpoint = MicroDocumentaryCheckpointSchema.parse(record.data);
      assert.equal(
        inspectMicroDocumentaryCheckpoint(binding, checkpoint),
        accepted.length,
      );
      return checkpoint;
    };

    const journalPath = (attempt: number) =>
      join(
        config.dataDir,
        "hosted-generation",
        queued.id + ".attempt-" + String(attempt).padStart(3, "0") + ".jsonl",
      );
    // Intercept all inference with a fake credential. Accelerate only the
    // hosted spacing call inside this isolated fixture process; leave queue
    // retry delays, lease heartbeats and production source unchanged.
    timers.setTimeout = (delay, value, options) => {
      if (
        new Error().stack?.includes("hosted-micro-resumable.ts") &&
        typeof delay === "number" &&
        delay >= 0 &&
        delay <= 15000
      ) {
        spacingCalls++;
        return realSleep(0, value, options);
      }
      return realSleep(delay, value, options);
    };
    syncBuiltinESMExports();
    const response = (value: unknown) =>
      Response.json({
        model,
        choices: [
          {
            finish_reason: "stop",
            message: { role: "assistant", content: JSON.stringify(value) },
          },
        ],
        usage: { prompt_tokens: 100, completion_tokens: 20 },
      });
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      try {
        assert.equal(url, "https://ai-gateway.vercel.sh/v1/chat/completions");
        assert.equal(
          new Headers(init?.headers).get("authorization"),
          "Bearer " + fakeKey,
        );
        const body = JSON.parse(String(init?.body));
        assert.equal(body.model, model);
        assert.equal(body.stream, false);
        attempted++;
        const activeAttempt = attempted <= 13 ? 1 : 2;
        const events = (await readFile(journalPath(activeAttempt), "utf8"))
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        assert.equal(events.at(-1)?.event, "reserved");
        assert.equal(events.at(-1)?.request, attempted);
        const checkpoint = await readCheckpoint();
        assert.equal(checkpoint === undefined, accepted.length === 0);
        const context = JSON.parse(body.messages.at(-1).content);
        if (attempted === 12 || attempted === 13) {
          interrupted = true;
          rejected++;
          frozen = checkpoint;
          assert.equal(accepted.length, stopAfter);
          assert.equal(frozen?.sections[0]?.scenes.length, 1);
          assert(frozen?.sections[0]?.scenes[0]?.visual);
          return response({ invalid: true });
        }
        let value: unknown;
        if (context.outlineLimits) {
          assert.equal(accepted.length, 0);
          value = {
            title: "Computer systems",
            thesis: "Components cooperate through well-defined boundaries.",
            terminology: ["component", "boundary"],
            sections: Array.from({ length: 8 }, (_, index) => ({
              heading: "Chapter " + (index + 1),
              objective: "Explore topic " + (index + 1),
            })),
          };
          accepted.push("outline");
        } else if (context.narrativeRole) {
          value = { objective: "Explain distinct concept " + ++plans };
          accepted.push("plan");
        } else if (context.budget) {
          value = {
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
          accepted.push("narration");
        } else {
          assert.equal(context.type, "typography");
          value = { type: "typography", headline: "Concept " + scene };
          accepted.push("visual");
        }
        return response(value);
      } catch (error) {
        console.error(
          "Synthetic transport assertion failed at request",
          attempted,
          error instanceof Error ? error.message : "Unknown",
        );
        throw error;
      }
    };
    const { productionHandlers } = await import("./production.ts");
    const handlers = productionHandlers(service);
    const workerOptions = {
      workerId: "fp059-private-micro-worker",
      projectId: project.projectId,
      workflowOnly: true,
      once: true,
      signal: new AbortController().signal,
    };
    const run = () =>
      runWorker(
        service.queue,
        {
          "generate-storyboard": async (context) => {
            if (context.job.attempt === 1) firstJob = context.job;
            else {
              assert.equal(context.job.attempt, 2);
              assert(firstJob && frozen);
              assert.deepEqual(await readCheckpoint(), frozen);
              // Both stale lease and stale expected snapshot must fail in actual DB.
              await assert.rejects(
                service.saveDocumentaryCheckpoint(firstJob, frozen),
              );
              await assert.rejects(
                service.saveDocumentaryCheckpoint(context.job, frozen),
                /checkpoint changed before persistence/,
              );
              assert.deepEqual(await readCheckpoint(), frozen);
            }
            const completion = await handlers["generate-storyboard"]!(context);
            const final = await readCheckpoint();
            assert(final && final.sections.length === 8);
            assert.equal(accepted.length, 193);
            assert.deepEqual(
              final.sections[0]?.plan,
              frozen?.sections[0]?.plan,
            );
            assert.deepEqual(
              final.sections[0]?.scenes[0],
              frozen?.sections[0]?.scenes[0],
            );
            await save("final-checkpoint.json", final);
            return completion;
          },
        },
        workerOptions,
      );
    await run();
    const partial = await service.get(project.revisionId);
    await save("interrupted-state.json", partial);
    assert(interrupted && firstJob && frozen);
    assert.equal(partial.generation?.status, "queued");
    assert.equal(partial.generation?.attempt, 1);
    assert.equal(partial.revision.storyboard, undefined);
    assert.equal(accepted.length, stopAfter);
    assert.deepEqual(await readCheckpoint(), frozen);
    const originalJournal = await readFile(journalPath(1), "utf8");
    const prior = reconcileHostedMicroAttempts(
      {
        jobId: queued.id,
        revisionId: queued.input.revisionId,
        editVersion: partial.editVersion,
        brief: queued.input.brief,
        identity,
        selection: {
          budgetNanoUsd: selection.budgetNanoUsd,
          rates: selection.rates,
        },
      },
      [originalJournal],
      frozen,
    );
    assert.equal(prior.requests, 13);
    assert.equal(prior.stage, 11);
    assert.equal(prior.estimatedNanoUsd, 13 * (100 * 250 + 20 * 2000));
    // Respect the actual queue's retry availability rather than modifying jobs.
    await sleep(1200);
    await run();
    const after = await service.get(project.revisionId);
    await save("terminal-state.json", after);
    assert.equal(after.generation?.status, "completed");
    assert.equal(after.generation?.id, queued.id);
    assert.equal(after.generation?.attempt, 2);
    assert.equal(after.generation?.progress, 100);
    assert.equal(after.revision.status, "draft");
    assert.equal(after.pacingProfileId, profileId);
    assert.deepEqual(after.generationSelection, before.generationSelection);
    assert.equal(after.provenance.model, model);
    assert.equal(
      after.provenance.promptVersion,
      MICRO_DOCUMENTARY_ENGINE + "/fp059-pacing-v1",
    );
    const board = StoryboardSchema.parse(after.revision.storyboard);
    assert.equal(board.scenes.length, 64);
    assert.equal(board.scenes[0]?.id, "section-01-scene-01");
    assert.equal(board.scenes.at(-1)?.id, "section-08-scene-08");
    assert.equal(
      Math.round(
        board.scenes.reduce((n, item) => n + item.estimatedDurationSec, 0),
      ),
      900,
    );
    const result = after.generationResult as {
      checkpoint: unknown;
      storyboard: unknown;
      editorialApproval: boolean;
      documentary: { pacingProfile: { id: string }; identity: unknown };
      hostedUsage: {
        requests: number;
        reservedNanoUsd: number;
        estimatedReportedUsageNanoUsd: number;
        budgetNanoUsd: number;
        unknownRequests: number;
        blocked: boolean;
      };
    };
    assert.deepEqual(result.storyboard, board);
    assert.equal(result.editorialApproval, false);
    assert.equal(result.documentary.pacingProfile.id, profileId);
    assert.deepEqual(result.documentary.identity, identity);
    assert.equal(
      inspectMicroDocumentaryCheckpoint(binding, result.checkpoint),
      193,
    );
    assert.equal(plans, 64);
    assert.equal(scene, 64);
    assert.equal(attempted, 195);
    assert.equal(rejected, 2);
    assert.equal(spacingCalls, 194);
    assert.equal(await readFile(journalPath(1), "utf8"), originalJournal);
    const second = await readFile(journalPath(2), "utf8");
    const secondEvents = second
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.equal(secondEvents[1]?.event, "reserved");
    assert.equal(secondEvents[1]?.request, 14);
    assert.equal(secondEvents.at(-1)?.event, "generation-ready");
    assert.deepEqual(secondEvents.at(-1)?.usage, result.hostedUsage);
    const usage =
      [originalJournal, second]
        .flatMap((raw) =>
          raw
            .trim()
            .split("\n")
            .map((line) => JSON.parse(line)),
        )
        .filter(
          (event) => event.event === "reserved" || event.event === "settled",
        )
        .map((event) => JSON.stringify(event))
        .join("\n") + "\n";
    const totals = reconcileMicroUsage(
      usage,
      selection.rates,
      selection.budgetNanoUsd,
    );
    assert.equal(totals.requests, 195);
    assert.equal(totals.reservedNanoUsd, result.hostedUsage.reservedNanoUsd);
    assert.equal(totals.estimatedNanoUsd, 195 * (100 * 250 + 20 * 2000));
    assert.equal(
      totals.estimatedNanoUsd,
      result.hostedUsage.estimatedReportedUsageNanoUsd,
    );
    assert.equal(result.hostedUsage.budgetNanoUsd, selection.budgetNanoUsd);
    assert.equal(result.hostedUsage.unknownRequests, 0);
    assert.equal(result.hostedUsage.blocked, false);
    assert.equal(
      (await pool.query("SELECT count(*)::int AS n FROM jobs")).rows[0].n,
      1,
    );
    await save("report.json", {
      passed: true,
      simulatedChatRequests: attempted,
      acceptedStages: accepted.length,
      simulatedRejectedResponses: rejected,
      simulatedSpacingWaits: spacingCalls,
      cumulativeUsage: result.hostedUsage,
      firstAttemptJournalPreserved: true,
      interruptedAtStage: stopAfter,
      sameJobRecovery: true,
      staleLeaseRejected: true,
      staleSnapshotRejected: true,
      realHostedRequests: 0,
      realLocalModelRequests: 0,
      scenes: board.scenes.length,
      plannedDurationSeconds: 900,
      editorialApproval: false,
      job: after.generation,
    });
  } finally {
    globalThis.fetch = realFetch;
    timers.setTimeout = realSleep;
    syncBuiltinESMExports();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    "FP-059 private worker failure:",
    error instanceof Error ? error.name : "Unknown",
  );
  process.exitCode = 1;
});
