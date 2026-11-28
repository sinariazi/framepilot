import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  CreativeBriefSchema,
  ThemeSchema,
  StoryboardSchema,
  type SceneProposalResult,
} from "@framepilot/schemas";
import {
  createPool,
  testDatabaseUrl,
  migrate,
  WorkflowService,
  leaseFor,
} from "@framepilot/storage";
import { productionHandlers } from "./production.ts";
import { runWorker } from "./worker.ts";

async function main() {
  const config = loadRuntimeConfig();
  if (!config.databaseUrl) throw new Error("Missing database URL.");
  const pool = createPool(testDatabaseUrl(config.databaseUrl));
  const shutdown = new AbortController(),
    cancel = () => shutdown.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  let stage = "database";
  try {
    assert.equal(
      (await pool.query("SELECT current_database() AS name")).rows[0]?.name,
      "framepilot_test",
    );
    const applied = await migrate(pool);
    assert.deepEqual(await migrate(pool), []);
    const root = findWorkspaceRoot();
    const json = async (name: string) =>
      JSON.parse(await readFile(resolve(root, "examples", name), "utf8"));
    const brief = CreativeBriefSchema.parse(await json("creative-brief.json"));
    const theme = ThemeSchema.parse(await json("theme.json"));
    const board = StoryboardSchema.parse(await json("storyboard.json"));
    const svc = new WorkflowService(pool);
    const { projectId, revisionId } = await svc.create(
      "Scene proposal verification",
      brief,
      theme,
    );
    console.log(
      JSON.stringify({ event: "scene.verify.project", projectId, revisionId }),
    );
    const claim = async (kind: "generate-storyboard" | "regenerate-scene") => {
      const job = await svc.queue.claim({
        workerId: "scene-proposal-smoke",
        projectId,
        kinds: [kind],
        workflowOnly: true,
      });
      assert.ok(job, "No available job (stop other workers and check leases)");
      return job;
    };
    stage = "fixture";
    await assert.rejects(
      svc.submitSceneProposal(revisionId, {
        expectedVersion: 1,
        sceneId: "character",
        instructions: "Change visual.",
      }),
    );
    await svc.submit(revisionId, "generate-storyboard", 1);
    const initial = await claim("generate-storyboard");
    await svc.queue.complete(
      leaseFor(initial),
      svc.generationCompletion(
        initial,
        board,
        { model: "fixture", promptVersion: "fixture" },
        { fixture: true },
      ),
    );
    const base = await svc.get(revisionId);
    assert.equal(base.editVersion, 2);
    const request = {
      expectedVersion: 2,
      sceneId: "character",
      instructions:
        "Use typography and the headline Small steps, lasting habits. Rewrite as one concise spoken sentence.",
    };
    const original = board.scenes.find((s) => s.id === "character")!;
    const result: SceneProposalResult = {
      original,
      proposed: {
        id: original.id,
        estimatedDurationSec: original.estimatedDurationSec,
        type: "typography",
        narration: "Small steps create lasting habits.",
        props: {
          headline: "Small steps, lasting habits",
          animation: "fade-up",
        },
      },
      model: "fixture",
      promptVersion: "scene-fixture",
      attempts: 1,
    };
    stage = "validation and cancellation";
    await assert.rejects(
      svc.submitSceneProposal(revisionId, { ...request, expectedVersion: 1 }),
    );
    await assert.rejects(
      svc.submitSceneProposal(revisionId, { ...request, sceneId: "missing" }),
    );
    const queued = await svc.submitSceneProposal(revisionId, request, 1);
    await assert.rejects(svc.submitSceneProposal(revisionId, request, 1));
    assert.equal(
      (await svc.queue.requestCancel(queued.jobId)).status,
      "cancelled",
    );
    assert.equal(await svc.getSceneProposal(queued.jobId), undefined);
    const running = await svc.submitSceneProposal(revisionId, request, 1);
    const active = await claim("regenerate-scene");
    assert.equal(active.id, running.jobId);
    await svc.queue.requestCancel(active.id);
    await assert.rejects(
      svc.queue.complete(
        leaseFor(active),
        svc.sceneProposalCompletion(active, result),
      ),
    );
    assert.equal(
      (await svc.queue.acknowledgeCancellation(leaseFor(active)))?.status,
      "cancelled",
    );
    assert.equal(await svc.getSceneProposal(active.id), undefined);
    stage = "rejection and stale acceptance";
    async function synthetic(expectedVersion: number) {
      const submitted = await svc.submitSceneProposal(
        revisionId,
        { ...request, expectedVersion },
        1,
      );
      const job = await claim("regenerate-scene");
      assert.equal(job.id, submitted.jobId);
      await svc.queue.complete(
        leaseFor(job),
        svc.sceneProposalCompletion(job, result),
      );
      return job.id;
    }
    const rejected = await synthetic(2);
    assert.equal((await svc.getSceneProposal(rejected))?.decision, "pending");
    assert.deepEqual((await svc.get(revisionId)).revision.storyboard, board);
    assert.equal(
      (await svc.decideSceneProposal(rejected, "reject")).decision,
      "rejected",
    );
    await assert.rejects(svc.decideSceneProposal(rejected, "accept"));
    const stale = await synthetic(2);
    const edited = { ...board, title: board.title + " — reviewed" };
    const editedState = await svc.lifecycle.editDraft(
      projectId,
      revisionId,
      2,
      brief,
      edited,
    );
    assert.equal(editedState.editVersion, 3);
    await assert.rejects(svc.decideSceneProposal(stale, "accept"));
    assert.equal(
      (await svc.decideSceneProposal(stale, "reject")).decision,
      "rejected",
    );
    assert.deepEqual((await svc.get(revisionId)).revision.storyboard, edited);
    stage = "stale publication";
    const obsolete = await svc.submitSceneProposal(
      revisionId,
      { ...request, expectedVersion: 3 },
      1,
    );
    const obsoleteJob = await claim("regenerate-scene");
    assert.equal(obsoleteJob.id, obsolete.jobId);
    const next = { ...edited, title: board.title + " — updated" };
    await svc.lifecycle.editDraft(projectId, revisionId, 3, brief, next);
    await assert.rejects(
      svc.queue.complete(
        leaseFor(obsoleteJob),
        svc.sceneProposalCompletion(obsoleteJob, result),
      ),
    );
    assert.equal(await svc.getSceneProposal(obsolete.jobId), undefined);
    await svc.queue.fail(leaseFor(obsoleteJob), "PERMANENT_FAILURE", false);
    stage = "real model and worker";
    const real = await svc.submitSceneProposal(
      revisionId,
      { ...request, expectedVersion: 4 },
      1,
    );
    console.log(
      JSON.stringify({ event: "scene.verify.inference", jobId: real.jobId }),
    );
    await runWorker(
      svc.queue,
      { "regenerate-scene": productionHandlers(svc)["regenerate-scene"] },
      {
        workerId: randomUUID(),
        projectId,
        workflowOnly: true,
        once: true,
        signal: shutdown.signal,
      },
    );
    assert.equal((await svc.queue.get(real.jobId))?.status, "completed");
    const proposed = await svc.getSceneProposal(real.jobId);
    assert.ok(proposed);
    assert.equal(proposed.decision, "pending");
    assert.equal(proposed.original.id, proposed.proposed.id);
    assert.equal(
      proposed.original.estimatedDurationSec,
      proposed.proposed.estimatedDurationSec,
    );
    assert.notDeepEqual(proposed.original, proposed.proposed);
    const before = await svc.get(revisionId);
    assert.equal(before.editVersion, 4);
    assert.deepEqual(before.revision.storyboard, next);
    stage = "atomic acceptance";
    const accepted = await svc.decideSceneProposal(real.jobId, "accept");
    const after = await svc.get(revisionId);
    assert.equal(accepted.decision, "accepted");
    assert.equal(accepted.acceptedVersion, 5);
    assert.equal(after.editVersion, 5);
    assert.deepEqual(after.revision.storyboard, {
      ...next,
      scenes: next.scenes.map((s) =>
        s.id === "character" ? proposed.proposed : s,
      ),
    });
    assert.deepEqual(after.provenance, before.provenance);
    await assert.rejects(svc.decideSceneProposal(real.jobId, "accept"));
    assert.equal(
      (await svc.getSceneProposal(real.jobId))?.decision,
      "accepted",
    );
    const events = await svc.queue.events(real.jobId);
    assert.equal(events[0]?.event, "queued");
    assert.equal(events.at(-1)?.event, "completed");
    stage = "approved immutability";
    await svc.approve(revisionId, 5);
    await assert.rejects(
      svc.submitSceneProposal(
        revisionId,
        { ...request, expectedVersion: 6 },
        1,
      ),
    );
    console.log(
      JSON.stringify(
        {
          status: "verified",
          database: "framepilot_test",
          applied,
          projectId,
          revisionId,
          jobId: real.jobId,
          model: proposed.model,
          promptVersion: proposed.promptVersion,
          original: proposed.original,
          proposed: proposed.proposed,
          acceptedVersion: accepted.acceptedVersion,
          queuedCancellation: true,
          runningCancellation: true,
          cancellationFencing: true,
          duplicateBlocked: true,
          rejection: true,
          staleAcceptance: true,
          stalePublication: true,
          unchangedBeforeAcceptance: true,
          selectedSceneOnly: true,
          provenanceRetained: true,
          terminalDecisionImmutable: true,
          approvedImmutable: true,
          durableEvents: true,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    console.error(
      JSON.stringify({
        status: "failed",
        stage,
        reason:
          error instanceof assert.AssertionError
            ? "Assertion failed"
            : error instanceof Error
              ? error.name
              : "Unknown error",
      }),
    );
    throw error;
  } finally {
    process.removeListener("SIGINT", cancel);
    process.removeListener("SIGTERM", cancel);
    await pool.end();
  }
}
main().catch(() => {
  process.exitCode = 1;
});
