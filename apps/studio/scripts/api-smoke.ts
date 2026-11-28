import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { verifyMediaApi } from "./media-api-smoke.ts";
import { resolve } from "node:path";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  createPool,
  migrate,
  testDatabaseUrl,
  WorkflowService,
  leaseFor,
} from "@framepilot/storage";
import {
  CreateProjectRequestSchema,
  SubmitJobResponseSchema,
  JobDetailResponseSchema,
  JobEventsResponseSchema,
  RevisionDetailResponseSchema,
  RevisionStateResponseSchema,
  ForkRevisionResponseSchema,
  StoryboardSchema,
  CreateProjectResponseSchema,
  ProjectDetailResponseSchema,
  ProjectListResponseSchema,
} from "@framepilot/schemas";
import { createLocalApi } from "../lib/local-api.ts";

async function main() {
  const url = loadRuntimeConfig().databaseUrl;
  if (!url) throw new Error("Database configuration missing.");
  const pool = createPool(testDatabaseUrl(url));
  try {
    assert.equal(
      (await pool.query("SELECT current_database() AS name")).rows[0]?.name,
      "framepilot_test",
    );
    const applied = await migrate(pool);
    assert.deepEqual(await migrate(pool), []);
    const root = findWorkspaceRoot();
    const brief = JSON.parse(
      await readFile(resolve(root, "examples/creative-brief.json"), "utf8"),
    );
    const fixture = JSON.parse(
      await readFile(
        resolve(root, "examples/video-fixture-props.json"),
        "utf8",
      ),
    );
    const input = CreateProjectRequestSchema.parse({
      title: "Local API smoke",
      brief,
      theme: { ...fixture.manifest.theme, id: brief.themeId },
    });
    const handle = createLocalApi(() => pool);
    async function call(path: string, status: number, init: RequestInit = {}) {
      const response = await handle(
        new Request("http://127.0.0.1:3000/api/v1/" + path, init),
        path.split("?")[0]!.split("/"),
      );
      assert.equal(response.status, status, `${init.method ?? "GET"} ${path}`);
      assert.equal(response.headers.get("cache-control"), "no-store");
      return await response.json();
    }
    const post = (
      body: string,
      headers: Record<string, string> = { "content-type": "application/json" },
    ) => ({ method: "POST", headers, body });
    const created = CreateProjectResponseSchema.parse(
      await call("projects", 201, post(JSON.stringify(input))),
    );
    const detail = ProjectDetailResponseSchema.parse(
      await call("projects/" + created.projectId, 200),
    );
    assert.equal(detail.project.currentDraftRevisionId, created.revisionId);
    assert.equal(detail.revisions[0]?.id, created.revisionId);
    const revision = RevisionDetailResponseSchema.parse(
      await call("revisions/" + created.revisionId, 200),
    );
    assert.equal(revision.revision.id, created.revisionId);
    assert.equal(revision.editVersion, 1);
    const list = ProjectListResponseSchema.parse(
      await call("projects?limit=1", 200),
    );
    assert.equal(list.projects.length, 1);
    if (list.nextCursor) {
      const next = ProjectListResponseSchema.parse(
        await call("projects?limit=1&after=" + list.nextCursor, 200),
      );
      assert.notEqual(next.projects[0]?.id, list.projects[0]?.id);
    }
    await call("projects?limit=101", 400);
    await call("projects?limit=1&limit=2", 400);
    await call("projects", 400, post("{"));
    await call(
      "projects",
      400,
      post(JSON.stringify({ ...input, extra: true })),
    );
    await call("projects", 413, post("x".repeat(65537)));
    await call("projects", 415, post("{}", { "content-type": "text/plain" }));
    await call(
      "projects",
      403,
      post(JSON.stringify(input), {
        "content-type": "application/json",
        origin: "http://evil.example",
      }),
    );
    await call("projects", 403, { headers: { host: "evil.example" } });
    await call("projects/missing-project", 404);
    await call("revisions/missing-revision", 404);
    await call("projects/" + created.projectId, 405, { method: "DELETE" });
    const revisionPath = "revisions/" + created.revisionId;
    const board = StoryboardSchema.parse(
      JSON.parse(
        await readFile(resolve(root, "examples/storyboard.json"), "utf8"),
      ),
    );
    const patch = (value: unknown) => ({
      ...post(JSON.stringify(value)),
      method: "PATCH",
    });
    await call(
      revisionPath,
      409,
      patch({ expectedVersion: 1, storyboard: board }),
    );
    await call(
      revisionPath + "/approve",
      409,
      post(JSON.stringify({ expectedVersion: 1 })),
    );
    await call(revisionPath + "/fork", 409, post("{}"));
    await call(revisionPath + "/manifest", 404);
    await call(
      revisionPath + "/approve",
      400,
      post(JSON.stringify({ expectedVersion: 0 })),
    );
    // Submit and exercise jobs through the API; worker claims are synthetic.
    const service = new WorkflowService(pool);
    const submitPath = revisionPath + "/jobs";
    const submit = (kind: string) => post(JSON.stringify({ kind }));
    await call(submitPath, 400, submit("unknown"));
    await call(
      submitPath,
      400,
      post(JSON.stringify({ kind: "generate-storyboard", maxAttempts: 10 })),
    );
    await call(submitPath, 409, submit("prepare-media"));
    await call(submitPath, 409, submit("render"));
    await call("jobs/missing-job", 404);
    await call("jobs/missing-job/events", 404);
    await call("jobs/missing-job/cancel", 404, post("{}"));
    const first = SubmitJobResponseSchema.parse(
      await call(submitPath, 202, submit("generate-storyboard")),
    );
    const firstPath = "jobs/" + first.jobId;
    const queued = JobDetailResponseSchema.parse(await call(firstPath, 200));
    assert.equal(queued.status, "queued");
    assert.equal(queued.attempt, 0);
    assert.equal(queued.projectId, created.projectId);
    await call(submitPath, 409, submit("generate-storyboard"));
    const queuedCancelled = JobDetailResponseSchema.parse(
      await call(firstPath + "/cancel", 200, post("{}")),
    );
    assert.equal(queuedCancelled.status, "cancelled");
    await call(firstPath + "/cancel", 409, post("{}"));
    const queuedEvents = JobEventsResponseSchema.parse(
      await call(firstPath + "/events", 200),
    );
    assert.deepEqual(
      queuedEvents.events.map((event) => event.event),
      ["queued", "cancelled"],
    );
    const second = SubmitJobResponseSchema.parse(
      await call(submitPath, 202, submit("generate-storyboard")),
    );
    assert.notEqual(second.jobId, first.jobId);
    const claim = {
      workerId: "api-smoke",
      projectId: created.projectId,
      kinds: ["generate-storyboard"] as const,
    };
    const running = await service.queue.claim(claim);
    assert.equal(running?.id, second.jobId);
    await service.queue.progress(leaseFor(running!), 25);
    const secondPath = "jobs/" + second.jobId;
    const visible = await call(secondPath, 200);
    const runningDetail = JobDetailResponseSchema.parse(visible);
    assert.equal(runningDetail.status, "running");
    assert.equal(runningDetail.progress, 25);
    for (const field of [
      "leaseToken",
      "workerId",
      "leaseExpiresAt",
      "heartbeatAt",
      "input",
    ])
      assert.ok(!(field in visible));
    await call(
      secondPath + "/cancel",
      400,
      post(JSON.stringify({ force: true })),
    );
    const requested = JobDetailResponseSchema.parse(
      await call(secondPath + "/cancel", 202, post("{}")),
    );
    assert.equal(requested.status, "running");
    assert.ok(requested.cancelRequestedAt);
    await assert.rejects(service.queue.complete(leaseFor(running!)));
    await call(submitPath, 409, submit("generate-storyboard"));
    await service.queue.acknowledgeCancellation(leaseFor(running!));
    assert.equal(
      JobDetailResponseSchema.parse(await call(secondPath, 200)).status,
      "cancelled",
    );
    const runningEvents = JobEventsResponseSchema.parse(
      await call(secondPath + "/events", 200),
    );
    assert.deepEqual(
      runningEvents.events.map((event) => event.event),
      ["queued", "claimed", "progress", "cancel-requested", "cancelled"],
    );
    const failed = SubmitJobResponseSchema.parse(
      await call(submitPath, 202, submit("generate-storyboard")),
    );
    const failedClaim = await service.queue.claim(claim);
    assert.equal(failedClaim?.id, failed.jobId);
    await service.queue.fail(
      leaseFor(failedClaim!),
      "PERMANENT_FAILURE",
      false,
    );
    const failure = JobDetailResponseSchema.parse(
      await call("jobs/" + failed.jobId, 200),
    );
    assert.equal(failure.status, "failed");
    assert.equal(failure.errorCode, "PERMANENT_FAILURE");
    const generation = SubmitJobResponseSchema.parse(
      await call(submitPath, 202, submit("generate-storyboard")),
    );
    const claimed = await service.queue.claim(claim);
    assert.equal(claimed?.id, generation.jobId);
    await service.queue.complete(
      leaseFor(claimed!),
      service.generationCompletion(
        claimed!,
        board,
        { model: "fixture", promptVersion: "smoke" },
        { fixture: true },
      ),
    );
    const completed = JobDetailResponseSchema.parse(
      await call("jobs/" + generation.jobId, 200),
    );
    assert.equal(completed.status, "completed");
    assert.equal(completed.progress, 100);
    await call("jobs/" + generation.jobId + "/cancel", 409, post("{}"));
    await call(submitPath, 409, submit("generate-storyboard"));
    const generated = RevisionDetailResponseSchema.parse(
      await call(revisionPath, 200),
    );
    assert.equal(generated.generation?.status, "completed");
    assert.deepEqual(generated.revision.storyboard, board);
    assert.equal(generated.editVersion, 2);
    await call(
      revisionPath,
      400,
      patch({ expectedVersion: 2, storyboard: { ...board, themeId: "wrong" } }),
    );
    await call(
      revisionPath,
      400,
      patch({ expectedVersion: 2, storyboard: board, extra: true }),
    );
    const editedBoard = { ...board, title: "Edited API smoke" };
    // Two writers race against one revision version. Exactly one may succeed.
    const writes = await Promise.all(
      ["Edited API smoke", "Competing edit"].map((title) =>
        handle(
          new Request(
            "http://127.0.0.1:3000/api/v1/" + revisionPath,
            patch({ expectedVersion: 2, storyboard: { ...board, title } }),
          ),
          revisionPath.split("/"),
        ),
      ),
    );
    assert.deepEqual(
      writes.map((response) => response.status).sort(),
      [200, 409],
    );
    const winner = RevisionStateResponseSchema.parse(
      await writes.find((response) => response.status === 200)!.json(),
    );
    assert.equal(winner.editVersion, 3);
    await call(
      revisionPath,
      409,
      patch({ expectedVersion: 2, storyboard: editedBoard }),
    );
    await call(
      revisionPath + "/approve",
      409,
      post(JSON.stringify({ expectedVersion: 2 })),
    );
    const approved = RevisionStateResponseSchema.parse(
      await call(
        revisionPath + "/approve",
        200,
        post(JSON.stringify({ expectedVersion: 3 })),
      ),
    );
    assert.equal(approved.revision.status, "approved");
    assert.deepEqual(approved.revision.storyboard, winner.revision.storyboard);
    await call(
      revisionPath,
      409,
      patch({ expectedVersion: approved.editVersion, storyboard: board }),
    );
    await call(
      revisionPath + "/approve",
      409,
      post(JSON.stringify({ expectedVersion: approved.editVersion })),
    );
    const fork = ForkRevisionResponseSchema.parse(
      await call(revisionPath + "/fork", 201, post("{}")),
    );
    assert.equal(fork.projectId, created.projectId);
    assert.notEqual(fork.revisionId, created.revisionId);
    const draft = RevisionDetailResponseSchema.parse(
      await call("revisions/" + fork.revisionId, 200),
    );
    assert.equal(draft.revision.status, "draft");
    assert.deepEqual(draft.revision.storyboard, approved.revision.storyboard);
    assert.equal(draft.sourceRevisionId, created.revisionId);
    await call(revisionPath + "/fork", 409, post("{}"));
    await call("revisions/" + fork.revisionId + "/manifest", 404);
    const changed = RevisionStateResponseSchema.parse(
      await call(
        "revisions/" + fork.revisionId,
        200,
        patch({
          expectedVersion: fork.editVersion,
          storyboard: { ...board, title: "Fork only" },
        }),
      ),
    );
    assert.equal(changed.revision.storyboard?.title, "Fork only");
    assert.deepEqual(
      RevisionDetailResponseSchema.parse(await call(revisionPath, 200))
        .revision,
      approved.revision,
    );
    // Approved media can be queued, but render is forbidden until preparation completes.
    await call(submitPath, 409, submit("render"));
    const media = SubmitJobResponseSchema.parse(
      await call(submitPath, 202, submit("prepare-media")),
    );
    await call(submitPath, 409, submit("prepare-media"));
    await call("jobs/" + media.jobId + "/cancel", 200, post("{}"));
    // Non-workflow queue records are not visible or mutable via the public API.
    const internal = await service.queue.enqueue({
      schemaVersion: 1,
      kind: "prepare-media",
      projectId: created.projectId,
      revisionId: created.revisionId,
    });
    try {
      await call("jobs/" + internal.id, 404);
      await call("jobs/" + internal.id + "/events", 404);
      await call("jobs/" + internal.id + "/cancel", 404, post("{}"));
    } finally {
      await service.queue.cancelQueued(internal.id);
    }
    const temporaryData = await mkdtemp(
      resolve(tmpdir(), "framepilot-api-media-"),
    );
    let mediaChecks: Awaited<ReturnType<typeof verifyMediaApi>>;
    try {
      mediaChecks = await verifyMediaApi(
        pool,
        temporaryData,
        approved,
        input.theme,
      );
    } finally {
      await rm(temporaryData, { recursive: true, force: true });
    }
    console.log(
      JSON.stringify(
        {
          status: "verified",
          database: "framepilot_test",
          applied,
          ...created,
          pagination: true,
          validation: true,
          localGuard: true,
          payloadLimit: true,
          missingResources: true,
          methodRestriction: true,
          revisionEditing: true,
          concurrentEditConflict: true,
          staleApproval: true,
          immutableApproved: true,
          forkIsolation: true,
          missingManifest: true,
          forkRevisionId: fork.revisionId,
          jobSubmission: true,
          duplicateStage: true,
          queuedCancellation: true,
          runningCancellation: true,
          cancellationFencing: true,
          stageRetry: true,
          safeJobFields: true,
          durableJobEvents: true,
          workflowJobIsolation: true,
          illegalStageTransitions: true,
          completedGenerationJobId: generation.jobId,
          ...mediaChecks,
        },
        null,
        2,
      ),
    );
  } finally {
    await pool.end();
  }
}
main().catch(() => {
  console.error("Local API smoke failed. Check configuration and assertions.");
  process.exitCode = 1;
});
