import assert from "node:assert/strict";
import {
  AiError,
  assembleModularDocumentary,
  documentarySectionDurations,
  generateModularEpisode,
  planModularDocumentary,
  type AiProvider,
  type GenerationRequest,
} from "@framepilot/ai";
import {
  CreativeBriefSchema,
  DOCUMENTARY_PACING_PROFILE_ID,
  JobInputSchema,
  MODULAR_DOCUMENTARY_ENGINE,
  ThemeSchema,
} from "@framepilot/schemas";
import {
  createPool,
  leaseFor,
  migrate,
  testDatabaseUrl,
  transaction,
  WorkflowService,
} from "@framepilot/storage";
import { modularGenerationPersistence } from "./modular-generation-persistence.ts";
import { modularGenerationCompletion } from "./modular-generation-completion.ts";
import { requiresCalibratedSpeech } from "./documentary-pacing.ts";

type MicroSectionCheckpoint = Awaited<
  ReturnType<typeof generateModularEpisode>
>["checkpoint"];

// No external provider, no real model calls and no production connection.
// Run only against a fresh disposable loopback PostgreSQL database.
async function main() {
  const raw = process.env.FRAMEPILOT_MODULAR_TEST_DATABASE_URL;
  if (!raw) throw Error("Explicit disposable test database URL required.");
  const pool = createPool(testDatabaseUrl(raw));
  try {
    const db = await pool.query<{ name: string; existing: string | null }>(
      "SELECT current_database() AS name,to_regclass('public.framepilot_migrations')::text AS existing",
    );
    assert.equal(db.rows[0]?.name, "framepilot_test");
    assert.equal(db.rows[0]?.existing, null);
    const applied = await migrate(pool);
    assert.deepEqual(
      applied,
      Array.from({ length: 18 }, (_, i) => i + 1),
    );
    assert.deepEqual(await migrate(pool), []);
    const service = new WorkflowService(pool);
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
    const { projectId, revisionId } = await service.create(
      "Modular persistence smoke",
      brief,
      theme,
    );
    const input = JobInputSchema.parse({
      schemaVersion: 1,
      projectId,
      revisionId,
      kind: "generate-storyboard",
      brief,
      generationSelection: {
        provider: "ollama",
        documentaryEngine: MODULAR_DOCUMENTARY_ENGINE,
      },
      pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
    });
    // Test-only link bypasses the deliberately disabled production submission.
    async function claimFixture() {
      const queued = await service.queue.enqueue(input, 1);
      await transaction(pool, async (client) => {
        await client.query(
          "INSERT INTO workflow_jobs(job_id,revision_id) VALUES ($1,$2)",
          [queued.id, revisionId],
        );
        await client.query(
          "UPDATE workflow_runs SET generation_job_id=$2,generation_version=(SELECT edit_version FROM revisions WHERE id=$1) WHERE revision_id=$1",
          [revisionId, queued.id],
        );
      });
      const job = await service.queue.claim({
        workerId: "modular-persistence-smoke",
        projectId,
        kinds: ["generate-storyboard"],
        workflowOnly: true,
        leaseMs: 120000,
      });
      assert(job);
      assert.equal(job.id, queued.id);
      return job;
    }
    const job = await claimFixture();
    const persistence = modularGenerationPersistence(service, job);
    await persistence.verifyPlan(undefined);
    const identity = {
      provider: "ollama",
      model: "fixture",
      digest: "a".repeat(64),
    } as const;
    const outline = {
      title: "HTTP explained",
      thesis: "A coherent introduction",
      terminology: ["HTTP"],
      sections: documentarySectionDurations(900).map((_, i) => ({
        heading: "Chapter " + (i + 1),
        objective: "Explore topic " + (i + 1),
      })),
    };
    let calls = 0;
    const provider: AiProvider = {
      async listModels() {
        return [{ name: identity.model, digest: identity.digest }];
      },
      async unload() {},
      async generate<T>(request: GenerationRequest<T>) {
        calls++;
        const context = JSON.parse(request.messages[1]!.content);
        let value: unknown;
        if (context.outlineLimits) value = outline;
        else if (context.narrativeRole) {
          const chapter = Number(context.section.heading.split(" ").at(-1));
          value = {
            objective:
              "Explain distinct concept " +
              ((chapter - 1) * 8 + context.position),
          };
        } else if (context.budget) {
          const number = context.sceneObjective.split(" ").at(-1);
          value = {
            narration:
              [
                "Concept",
                number,
                ...Array.from(
                  { length: context.budget.targetWords - 2 },
                  () => "example",
                ),
              ].join(" ") + ".",
          };
        } else if (context.type === "typography") {
          value = {
            type: "typography",
            headline: "Concept " + context.narration.split(" ")[1],
          };
        } else throw new AiError("INVALID_REQUEST", "Unexpected fixture stage");
        return {
          model: identity.model,
          data: request.validator.parse(value),
          metrics: { elapsedMs: 1, attempts: 1, reasoningRemoved: false },
        };
      },
    };
    const plan = await planModularDocumentary(provider, brief, {
      identity,
      runId: job.id,
    });
    await persistence.plan(plan, false);
    await persistence.plan(plan, false);
    await persistence.verifyPlan(plan);
    await assert.rejects(persistence.verifyPlan(undefined));
    await assert.rejects(
      persistence.plan(
        { ...plan, outline: { ...plan.outline, title: "Different" } },
        false,
      ),
    );
    let previous: MicroSectionCheckpoint | undefined;
    const accepted: MicroSectionCheckpoint[] = [];
    const result = await generateModularEpisode(provider, plan, 0, {
      onCheckpoint: async (next) => {
        await persistence.checkpoint(plan, 0, previous, next);
        previous = structuredClone(next);
        accepted.push(previous);
      },
    });
    await persistence.verifyEpisode(plan, 0, result.checkpoint);
    await persistence.verifyEpisode(plan, 1, undefined);
    await assert.rejects(persistence.verifyEpisode(plan, 0, undefined));
    assert.equal(calls, 25);
    const progress = await service.readModularProgress(job);
    assert.equal(progress.checkpoints.length, 1);
    assert.equal(progress.checkpoints[0]?.stage, 24);
    const records = async () =>
      (
        await pool.query<{ count: string }>(
          "SELECT count(*)::text AS count FROM modular_generation_records WHERE job_id=$1",
          [job.id],
        )
      ).rows[0]?.count;
    assert.equal(await records(), "25");
    await assert.rejects(
      service.saveModularEpisodeCheckpoint(
        job,
        plan,
        0,
        accepted[0],
        accepted[1],
      ),
    );
    await assert.rejects(
      pool.query(
        "INSERT INTO modular_generation_records(job_id,project_id,revision_id,edit_version,episode_index,stage,payload,sha256) VALUES ($1,$2,$3,1,1,2,$4,$5)",
        [
          job.id,
          projectId,
          revisionId,
          JSON.stringify({ input: { sectionIndex: 1 } }),
          "a".repeat(64),
        ],
      ),
    );
    assert.equal(await records(), "25");
    // All historical stages remain present, and neither direct modification nor
    // deletion can change accepted records.
    await assert.rejects(
      pool.query(
        "UPDATE modular_generation_records SET payload=payload WHERE job_id=$1",
        [job.id],
      ),
    );
    await assert.rejects(
      pool.query("DELETE FROM modular_generation_records WHERE job_id=$1", [
        job.id,
      ]),
    );
    await assert.rejects(pool.query("TRUNCATE modular_generation_records"));
    await assert.rejects(
      service.readModularProgress({ ...job, leaseToken: "wrong-lease" }),
    );
    assert.equal(await records(), "25");
    const incomplete = service.modularGenerationCompletion(job, () => {
      throw Error("Incomplete documentary must not reach compilation.");
    });
    await assert.rejects(
      service.queue.complete(leaseFor(job), incomplete),
      /all complete episodes/,
    );
    assert.equal((await service.queue.get(job.id))?.status, "running");
    assert.equal(
      (await service.get(revisionId)).revision.storyboard,
      undefined,
    );
    // A changed draft version fences even an otherwise valid lease.
    await pool.query("UPDATE revisions SET brief=brief WHERE id=$1", [
      revisionId,
    ]);
    await assert.rejects(service.readModularProgress(job));
    await assert.rejects(service.saveModularPlan(job, plan));
    await service.queue.fail(leaseFor(job), "PERMANENT_FAILURE", false);
    const next = await claimFixture();
    await modularGenerationPersistence(service, next).verifyPlan(undefined);
    await assert.rejects(service.saveModularPlan(next, plan));
    assert.equal(await records(), "25");
    assert.equal(
      (await service.get(revisionId)).revision.storyboard,
      undefined,
    );
    const nextPersistence = modularGenerationPersistence(service, next);
    const nextPlan = await planModularDocumentary(provider, brief, {
      identity,
      runId: next.id,
    });
    await nextPersistence.plan(nextPlan, false);
    const episodes: MicroSectionCheckpoint[] = [];
    for (let index = 0; index < nextPlan.outline.sections.length; index++) {
      let prior: MicroSectionCheckpoint | undefined;
      const episode = await generateModularEpisode(provider, nextPlan, index, {
        onCheckpoint: async (value) => {
          await nextPersistence.checkpoint(nextPlan, index, prior, value);
          prior = structuredClone(value);
        },
      });
      episodes.push(episode.checkpoint);
    }
    const assembly = assembleModularDocumentary(nextPlan, episodes);
    const wrong = { ...assembly, planDigest: "0".repeat(64) };
    await assert.rejects(
      service.queue.complete(
        leaseFor(next),
        modularGenerationCompletion(service, next, wrong),
      ),
      /differs from scheduler assembly/,
    );
    assert.equal((await service.queue.get(next.id))?.status, "running");
    assert.equal(
      (await service.get(revisionId)).revision.storyboard,
      undefined,
    );
    const completion = modularGenerationCompletion(service, next, assembly);
    await assert.rejects(
      service.queue.complete(leaseFor(next), async (client, completed) => {
        await completion(client, completed);
        throw Error("Deliberate atomic publication rollback");
      }),
      /Deliberate atomic publication rollback/,
    );
    assert.equal((await service.queue.get(next.id))?.status, "running");
    assert.equal(
      (await service.get(revisionId)).revision.storyboard,
      undefined,
    );
    const completed = await service.queue.complete(leaseFor(next), completion);
    assert.equal(completed.status, "completed");
    const published = await service.get(revisionId);
    assert.equal(published.revision.status, "draft");
    assert.deepEqual(published.revision.storyboard, assembly.storyboard);
    assert.equal(published.revision.storyboard?.scenes.length, 64);
    assert.equal(
      Math.round(
        published.revision.storyboard!.scenes.reduce(
          (sum, scene) => sum + scene.estimatedDurationSec,
          0,
        ) * 10,
      ),
      9000,
    );
    const saved = await pool.query<{
      prompt_version: string;
      generation_result: unknown;
    }>(
      "SELECT r.prompt_version,w.generation_result FROM revisions r JOIN workflow_runs w ON w.revision_id=r.id WHERE r.id=$1",
      [revisionId],
    );
    assert(
      requiresCalibratedSpeech({
        promptVersion: saved.rows[0]!.prompt_version,
        generationResult: saved.rows[0]!.generation_result,
      }),
    );
    assert.equal(
      (saved.rows[0]!.generation_result as { editorialApproval: boolean })
        .editorialApproval,
      false,
    );
    assert.equal(
      (saved.rows[0]!.generation_result as { measuredAudioCertified: boolean })
        .measuredAudioCertified,
      false,
    );
    assert.equal(await records(), "25");
    const total = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM modular_generation_records WHERE job_id=$1",
      [next.id],
    );
    assert.equal(total.rows[0]?.count, "193");
    assert.equal(calls, 218);
    await assert.rejects(service.queue.complete(leaseFor(next), completion));
    console.log(
      JSON.stringify(
        {
          status: "verified",
          migrations: applied.length,
          repeatMigration: [],
          acceptedRecords: 25,
          episodeStages: 24,
          fixtureRequests: calls,
          externalRequests: 0,
          staleLease: true,
          changedRevision: true,
          immutableRecords: true,
          replacementJobIsolation: true,
          incompletePublicationRejected: true,
          divergentAssemblyRejected: true,
          atomicPublicationRollback: true,
          storyboardPublished: true,
          publishedScenes: 64,
          plannedDurationSec: 900,
          publishedJobRecords: 193,
          calibratedPacing: true,
          editorialApproval: false,
          measuredAudioCertified: false,
        },
        null,
        2,
      ),
    );
  } finally {
    await pool.end();
  }
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : "Modular persistence verification failed.",
  );
  process.exitCode = 1;
});
