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
  SceneProposalListResponseSchema,
  SceneProposalRecordSchema,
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
    // Next.js rewrites Request.url to its internal bind address in Docker.
    const originalContainerMode = process.env.FRAMEPILOT_CONTAINER_STUDIO;
    try {
      const internalRequest = (headers: Record<string, string>) =>
        handle(
          new Request("http://0.0.0.0:3000/api/v1/projects", { headers }),
          ["projects"],
        );
      delete process.env.FRAMEPILOT_CONTAINER_STUDIO;
      assert.equal(
        (await internalRequest({ host: "127.0.0.1:3000" })).status,
        403,
      );
      process.env.FRAMEPILOT_CONTAINER_STUDIO = "1";
      assert.equal(
        (
          await internalRequest({
            host: "127.0.0.1:3000",
            origin: "http://127.0.0.1:3000",
            "sec-fetch-site": "same-origin",
          })
        ).status,
        200,
      );
      for (const headers of [
        { host: "evil.example" },
        { host: "127.0.0.1:3000", origin: "http://evil.example" },
        { host: "127.0.0.1:3000", "sec-fetch-site": "cross-site" },
        { host: "127.0.0.1:3000", "sec-fetch-site": "same-site" },
        {},
      ]) {
        assert.equal(
          (await internalRequest(headers as Record<string, string>)).status,
          403,
        );
      }
    } finally {
      if (originalContainerMode === undefined)
        delete process.env.FRAMEPILOT_CONTAINER_STUDIO;
      else process.env.FRAMEPILOT_CONTAINER_STUDIO = originalContainerMode;
    }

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
    // Dedicated proposal routes: fixture completions use the same transaction as the real worker.
    const forkPath = "revisions/" + fork.revisionId;
    const proposalPath = forkPath + "/scene-proposals";
    const request = {
      expectedVersion: changed.editVersion,
      sceneId: board.scenes[0]!.id,
      instructions: "Make the narration concise.",
    };
    const original = changed.revision.storyboard!.scenes[0]!;
    const result = {
      original,
      proposed: {
        ...original,
        narration: "Small steps create lasting habits.",
      },
      model: "fixture",
      promptVersion: "scene-smoke",
      attempts: 1,
    };
    const proposals = async () =>
      SceneProposalListResponseSchema.parse(await call(proposalPath, 200));
    assert.deepEqual(await proposals(), { jobs: [], hasMore: false });
    await call("revisions/missing-revision/scene-proposals", 404);
    await call(proposalPath, 405, { method: "DELETE" });
    await call(proposalPath + "?limit=1", 400);
    await call(
      proposalPath,
      400,
      post(JSON.stringify({ ...request, extra: true })),
    );
    await call(
      proposalPath,
      400,
      post(JSON.stringify({ ...request, instructions: " " })),
    );
    await call(
      proposalPath,
      409,
      post(JSON.stringify({ ...request, expectedVersion: 1 })),
    );
    await call(
      proposalPath,
      409,
      post(JSON.stringify({ ...request, sceneId: "missing" })),
    );
    await call(
      revisionPath + "/scene-proposals",
      409,
      post(
        JSON.stringify({ ...request, expectedVersion: approved.editVersion }),
      ),
    );
    await call(forkPath + "/jobs", 400, submit("regenerate-scene"));
    await call("jobs/" + generation.jobId + "/proposal", 404);
    const cancelledProposal = SubmitJobResponseSchema.parse(
      await call(proposalPath, 202, post(JSON.stringify(request))),
    );
    assert.equal((await proposals()).jobs[0]?.job.id, cancelledProposal.jobId);
    assert.equal((await proposals()).jobs[0]?.job.status, "queued");
    await call(
      forkPath + "/approve",
      409,
      post(JSON.stringify({ expectedVersion: changed.editVersion })),
    );
    await call(proposalPath, 409, post(JSON.stringify(request)));
    await call("jobs/" + cancelledProposal.jobId + "/proposal", 404);
    await call("jobs/" + cancelledProposal.jobId + "/cancel", 200, post("{}"));
    assert.equal((await proposals()).jobs[0]?.job.status, "cancelled");
    async function completeProposal(expectedVersion: number) {
      const submitted = SubmitJobResponseSchema.parse(
        await call(
          proposalPath,
          202,
          post(JSON.stringify({ ...request, expectedVersion })),
        ),
      );
      const job = await service.queue.claim({
        workerId: "api-proposal-smoke",
        projectId: created.projectId,
        kinds: ["regenerate-scene"],
        workflowOnly: true,
      });
      assert.equal(job?.id, submitted.jobId);
      await service.queue.complete(
        leaseFor(job!),
        service.sceneProposalCompletion(job!, result),
      );
      const list = await proposals();
      const entry = list.jobs.find((item) => item.job.id === submitted.jobId);
      assert.equal(entry?.proposal?.decision, "pending");
      assert.ok(
        entry &&
          !Object.hasOwn(entry.job, "leaseToken") &&
          !Object.hasOwn(entry.job, "input"),
      );
      const record = SceneProposalRecordSchema.parse(
        await call("jobs/" + submitted.jobId + "/proposal", 200),
      );
      assert.deepEqual(entry?.proposal, record);
      return submitted.jobId;
    }
    const rejected = await completeProposal(changed.editVersion);
    await call(
      forkPath + "/approve",
      409,
      post(JSON.stringify({ expectedVersion: changed.editVersion })),
    );
    await call(
      "jobs/" + rejected + "/proposal-decision",
      400,
      post(JSON.stringify({ decision: "accept", extra: true })),
    );
    assert.equal(
      SceneProposalRecordSchema.parse(
        await call(
          "jobs/" + rejected + "/proposal-decision",
          200,
          post(JSON.stringify({ decision: "reject" })),
        ),
      ).decision,
      "rejected",
    );
    await call(
      "jobs/" + rejected + "/proposal-decision",
      409,
      post(JSON.stringify({ decision: "accept" })),
    );
    const staleProposal = await completeProposal(changed.editVersion);
    const updated = RevisionStateResponseSchema.parse(
      await call(
        forkPath,
        200,
        patch({
          expectedVersion: changed.editVersion,
          storyboard: {
            ...changed.revision.storyboard!,
            title: "Fork reviewed",
          },
        }),
      ),
    );
    await call(
      "jobs/" + staleProposal + "/proposal-decision",
      409,
      post(JSON.stringify({ decision: "accept" })),
    );
    await call(
      "jobs/" + staleProposal + "/proposal-decision",
      200,
      post(JSON.stringify({ decision: "reject" })),
    );
    const acceptedProposal = await completeProposal(updated.editVersion);
    assert.deepEqual(
      RevisionDetailResponseSchema.parse(await call(forkPath, 200)).revision
        .storyboard,
      updated.revision.storyboard,
    );
    const acceptedRecord = SceneProposalRecordSchema.parse(
      await call(
        "jobs/" + acceptedProposal + "/proposal-decision",
        200,
        post(JSON.stringify({ decision: "accept" })),
      ),
    );
    assert.equal(acceptedRecord.acceptedVersion, updated.editVersion + 1);
    const proposalAfter = RevisionDetailResponseSchema.parse(
      await call(forkPath, 200),
    );
    assert.equal(proposalAfter.editVersion, updated.editVersion + 1);
    assert.deepEqual(proposalAfter.revision.storyboard, {
      ...updated.revision.storyboard!,
      scenes: updated.revision.storyboard!.scenes.map((s) =>
        s.id === original.id ? result.proposed : s,
      ),
    });
    await call(
      "jobs/" + acceptedProposal + "/proposal-decision",
      409,
      post(JSON.stringify({ decision: "reject" })),
    );
    const finalProposals = await proposals();
    assert.equal(finalProposals.jobs.length, 4);
    assert.equal(
      finalProposals.jobs.find((item) => item.job.id === acceptedProposal)
        ?.proposal?.decision,
      "accepted",
    );
    assert.deepEqual(
      RevisionDetailResponseSchema.parse(await call(revisionPath, 200))
        .revision,
      approved.revision,
    );
    // Approval rejects blank narration even if the draft can be saved.
    const acceptedBoard = proposalAfter.revision.storyboard!;
    const blank = RevisionStateResponseSchema.parse(
      await call(
        forkPath,
        200,
        patch({
          expectedVersion: proposalAfter.editVersion,
          storyboard: {
            ...acceptedBoard,
            scenes: acceptedBoard.scenes.map((scene, i) =>
              i === 0 ? { ...scene, narration: "   " } : scene,
            ),
          },
        }),
      ),
    );
    await call(
      forkPath + "/approve",
      409,
      post(JSON.stringify({ expectedVersion: blank.editVersion })),
    );
    const restored = RevisionStateResponseSchema.parse(
      await call(
        forkPath,
        200,
        patch({
          expectedVersion: blank.editVersion,
          storyboard: acceptedBoard,
        }),
      ),
    );
    // Pending proposals from earlier versions remain visible but do not block approval.
    const oldJob = SubmitJobResponseSchema.parse(
      await call(
        proposalPath,
        202,
        post(
          JSON.stringify({ ...request, expectedVersion: restored.editVersion }),
        ),
      ),
    );
    const oldClaim = await service.queue.claim({
      workerId: "api-proposal-smoke",
      projectId: created.projectId,
      kinds: ["regenerate-scene"],
      workflowOnly: true,
    });
    assert.equal(oldClaim?.id, oldJob.jobId);
    const currentOriginal = acceptedBoard.scenes[0]!;
    await service.queue.complete(
      leaseFor(oldClaim!),
      service.sceneProposalCompletion(oldClaim!, {
        ...result,
        original: currentOriginal,
        proposed: {
          ...currentOriginal,
          narration: "Another concise sentence.",
        },
      }),
    );
    const reviewed = RevisionStateResponseSchema.parse(
      await call(
        forkPath,
        200,
        patch({
          expectedVersion: restored.editVersion,
          storyboard: { ...acceptedBoard, title: "Final reviewed storyboard" },
        }),
      ),
    );
    const finalApproval = RevisionStateResponseSchema.parse(
      await call(
        forkPath + "/approve",
        200,
        post(JSON.stringify({ expectedVersion: reviewed.editVersion })),
      ),
    );
    assert.equal(finalApproval.revision.status, "approved");
    assert.deepEqual(
      finalApproval.revision.storyboard,
      reviewed.revision.storyboard,
    );
    await call(
      "jobs/" + oldJob.jobId + "/proposal-decision",
      409,
      post(JSON.stringify({ decision: "accept" })),
    );
    await call(
      forkPath,
      409,
      patch({ expectedVersion: finalApproval.editVersion, storyboard: board }),
    );
    const nextFork = ForkRevisionResponseSchema.parse(
      await call(forkPath + "/fork", 201, post("{}")),
    );
    const nextDraft = RevisionDetailResponseSchema.parse(
      await call("revisions/" + nextFork.revisionId, 200),
    );
    assert.deepEqual(
      nextDraft.revision.storyboard,
      finalApproval.revision.storyboard,
    );
    assert.equal(nextDraft.sourceRevisionId, fork.revisionId);
    await call(forkPath + "/fork", 409, post("{}"));
    await call(
      "revisions/" + nextFork.revisionId,
      200,
      patch({
        expectedVersion: nextDraft.editVersion,
        storyboard: { ...acceptedBoard, title: "Next draft only" },
      }),
    );
    assert.deepEqual(
      RevisionDetailResponseSchema.parse(await call(forkPath, 200)).revision,
      finalApproval.revision,
    );
    // Approved media can be queued, but render is forbidden until preparation completes.
    await call(submitPath, 409, submit("render"));
    const settings = { voiceId: "af_heart", speed: 1.15 };
    const mediaRequest = (narrationSettings: unknown) =>
      post(JSON.stringify({ kind: "prepare-media", narrationSettings }));
    await call(submitPath, 400, mediaRequest({ voiceId: "unknown", speed: 1 }));
    await call(
      submitPath,
      400,
      mediaRequest({ voiceId: "af_sarah", speed: 1.5 }),
    );
    await call(
      submitPath,
      400,
      mediaRequest({ voiceId: "af_sarah", speed: 1, extra: true }),
    );
    await call(
      submitPath,
      400,
      post(JSON.stringify({ kind: "render", narrationSettings: settings })),
    );
    const media = SubmitJobResponseSchema.parse(
      await call(submitPath, 202, mediaRequest(settings)),
    );
    assert.deepEqual(
      RevisionDetailResponseSchema.parse(await call(revisionPath, 200))
        .narrationSettings,
      settings,
    );
    const persisted = await service.queue.get(media.jobId);
    assert.ok(persisted?.input.kind === "prepare-media");
    assert.deepEqual(persisted.input.narrationSettings, settings);
    await call(submitPath, 409, submit("prepare-media"));
    await call("jobs/" + media.jobId + "/cancel", 200, post("{}"));
    const retryMedia = SubmitJobResponseSchema.parse(
      await call(submitPath, 202, submit("prepare-media")),
    );
    const retryInput = (await service.queue.get(retryMedia.jobId))?.input;
    assert.ok(retryInput?.kind === "prepare-media");
    assert.deepEqual(retryInput.narrationSettings, settings);
    await call("jobs/" + retryMedia.jobId + "/cancel", 200, post("{}"));
    const explicitDefault = SubmitJobResponseSchema.parse(
      await call(
        submitPath,
        202,
        mediaRequest({ voiceId: "af_sarah", speed: 1 }),
      ),
    );
    assert.deepEqual(
      RevisionDetailResponseSchema.parse(await call(revisionPath, 200))
        .narrationSettings,
      { voiceId: "af_sarah", speed: 1 },
    );
    await call("jobs/" + explicitDefault.jobId + "/cancel", 200, post("{}"));
    const previewRoute = "revisions/" + created.revisionId + "/voice-preview";
    const previewSettings = { voiceId: "af_heart", speed: 1.15 };
    await call(
      previewRoute,
      400,
      post(JSON.stringify({ ...previewSettings, speed: 2 })),
    );
    const previewBefore = await call("revisions/" + created.revisionId, 200);
    assert.equal(await call(previewRoute, 200), null);
    const preview = SubmitJobResponseSchema.parse(
      await call(previewRoute, 202, post(JSON.stringify(previewSettings))),
    );
    const same = SubmitJobResponseSchema.parse(
      await call(previewRoute, 202, post(JSON.stringify(previewSettings))),
    );
    assert.equal(same.jobId, preview.jobId);
    await call(
      previewRoute,
      409,
      post(JSON.stringify({ ...previewSettings, speed: 1 })),
    );
    const previewState = await call(
      "jobs/" + preview.jobId + "/voice-preview",
      200,
    );
    assert.deepEqual(previewState.narrationSettings, previewSettings);
    assert.equal(previewState.assetId, null);
    assert.deepEqual(await call(previewRoute, 200), previewState);
    await call("jobs/" + preview.jobId + "/cancel", 200, post("{}"));
    assert.equal((await call(previewRoute, 200)).job.status, "cancelled");
    assert.deepEqual(
      await call("revisions/" + created.revisionId, 200),
      previewBefore,
    );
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
          containerLocalGuard: true,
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
          proposalRoutes: true,
          proposalListRecovery: true,
          proposalCancellation: true,
          proposalRejection: true,
          proposalStaleConflict: true,
          proposalAcceptance: true,
          proposalIsolation: true,
          approvalBlocksActiveProposal: true,
          approvalBlocksPendingProposal: true,
          approvalRequiresNarration: true,
          approvalAllowsStaleProposal: true,
          approvedProposalRejected: true,
          approvedForkIsolation: true,
          narrationSettingsValidation: true,
          narrationSettingsPersistence: true,
          narrationSettingsRetry: true,
          voicePreviewSubmission: true,
          voicePreviewDeduplication: true,
          voicePreviewIsolation: true,
          voicePreviewRecovery: true,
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
main().catch((error: unknown) => {
  console.error("Local API smoke failed.");
  // Assertions operate on test fixtures. Other errors may contain connection
  // strings or local configuration, so emit only stack locations and a safe code.
  if (error instanceof assert.AssertionError) {
    console.error(error.stack ?? error.message);
  } else if (error instanceof Error) {
    const code =
      "code" in error &&
      typeof error.code === "string" &&
      /^[A-Z0-9_]{1,40}$/.test(error.code)
        ? error.code
        : "UNKNOWN";
    console.error("Error code:", code);
    console.error(
      error.stack
        ?.split("\n")
        .filter((line) => /^\s+at /.test(line))
        .join("\n") ?? "No stack locations.",
    );
  }
  process.exitCode = 1;
});
