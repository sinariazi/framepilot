import { describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";
import {
  DOCUMENTARY_PACING_PROFILE_ID,
  MODULAR_DOCUMENTARY_ENGINE,
  JobInputSchema,
  type Storyboard,
} from "@framepilot/schemas";
import { canRetry, WorkflowService } from "./workflow.ts";
import type { QueueJob } from "./queue.ts";
describe("workflow stage policy", () => {
  it("allows new or terminal unsuccessful stages", () => {
    for (const value of [null, "failed", "cancelled"])
      expect(canRetry(value)).toBe(true);
  });
  it("rejects active or completed stage submissions", () => {
    for (const value of ["queued", "running", "completed"])
      expect(canRetry(value)).toBe(false);
  });
});

describe("modular generation application fence", () => {
  function fixture() {
    const input = JobInputSchema.parse({
      schemaVersion: 1,
      kind: "generate-storyboard",
      projectId: "p1",
      revisionId: "r1",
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
      generationSelection: {
        provider: "ollama",
        documentaryEngine: MODULAR_DOCUMENTARY_ENGINE,
      },
      pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
    });
    if (input.kind !== "generate-storyboard") throw Error("Invalid fixture");
    const now = new Date();
    const job: QueueJob = {
      id: "job1",
      input,
      status: "running",
      attempt: 1,
      maxAttempts: 1,
      progress: 5,
      leaseToken: "lease1",
      availableAt: now.toISOString(),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    const state = {
      leaseValid: true,
      persistedInput: JSON.parse(JSON.stringify(input)) as unknown,
      attempt: 1,
      maxAttempts: 1,
      generationJobId: job.id,
      generationVersion: 1,
      editVersion: 1,
      revisionBrief: input.brief,
    };
    const query = vi.fn(async (sql: string, values?: unknown[]) => {
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return { rows: [] };
      if (sql.startsWith("SELECT id FROM jobs WHERE ")) {
        expect(values).toEqual([job.id, job.leaseToken]);
        expect(sql).toContain("cancel_requested_at IS NULL");
        expect(sql).toContain("lease_expires_at>clock_timestamp()");
        expect(sql).toContain("FOR UPDATE");
        return { rowCount: state.leaseValid ? 1 : 0 };
      }
      if (sql.startsWith("SELECT input,attempt,max_attempts FROM jobs"))
        return {
          rows: [
            {
              input: state.persistedInput,
              attempt: state.attempt,
              max_attempts: state.maxAttempts,
            },
          ],
        };
      if (sql.startsWith("SELECT * FROM workflow_runs"))
        return {
          rows: [
            {
              revision_id: input.revisionId,
              project_id: input.projectId,
              generation_job_id: state.generationJobId,
              generation_version: state.generationVersion,
            },
          ],
        };
      if (sql.startsWith("SELECT edit_version FROM revisions"))
        return { rows: [{ edit_version: state.editVersion }] };
      if (sql.startsWith("SELECT * FROM revisions"))
        return {
          rows: [
            {
              id: input.revisionId,
              project_id: input.projectId,
              revision_number: 1,
              status: "draft",
              brief: state.revisionBrief,
              storyboard: null,
              created_at: now,
              approved_at: null,
            },
          ],
        };
      throw Error("Unexpected SQL: " + sql);
    });
    const release = vi.fn();
    const connect = vi.fn(async () => ({ query, release }));
    const service = new WorkflowService({ connect } as unknown as Pool);
    return { job, input, service, state, query, connect, release };
  }

  it("checks the real queue lease and exact immutable job and draft in a transaction", async () => {
    const f = fixture();
    await expect(
      f.service.assertModularGenerationFence(f.job),
    ).resolves.toEqual({
      editVersion: 1,
    });
    expect(f.query.mock.calls.at(-1)).toEqual(["COMMIT"]);
    expect(f.release).toHaveBeenCalledWith(false);
  });

  it.each([
    "lease",
    "job-input",
    "job-attempt",
    "queue-budget",
    "job-replaced",
    "edit-version",
    "brief",
  ])("rejects a stale modular binding (%s)", async (change) => {
    const f = fixture();
    switch (change) {
      case "lease":
        f.state.leaseValid = false;
        break;
      case "job-input":
        f.state.persistedInput = { ...f.input, projectId: "other" };
        break;
      case "job-attempt":
        f.state.attempt = 2;
        break;
      case "queue-budget":
        f.state.maxAttempts = 3;
        break;
      case "job-replaced":
        f.state.generationJobId = "other";
        break;
      case "edit-version":
        f.state.editVersion = 2;
        break;
      case "brief":
        f.state.revisionBrief = { ...f.input.brief, topic: "Other" };
        break;
    }
    await expect(
      f.service.assertModularGenerationFence(f.job),
    ).rejects.toThrow();
    expect(f.query.mock.calls.at(-1)).toEqual(["ROLLBACK"]);
  });

  it("rejects whole-job retry and premature workflow submission without SQL", async () => {
    const f = fixture();
    await expect(
      f.service.assertModularGenerationFence({ ...f.job, maxAttempts: 3 }),
    ).rejects.toThrow("Invalid modular generation job");
    await expect(
      f.service.submit(
        f.input.revisionId,
        "generate-storyboard",
        1,
        undefined,
        undefined,
        f.input.generationSelection,
        f.input.pacingProfileId,
      ),
    ).rejects.toThrow("not enabled");
    expect(f.connect).not.toHaveBeenCalled();
  });

  it("keeps the existing micro checkpoint and publication paths unavailable for modular jobs", async () => {
    const f = fixture();
    await expect(
      f.service.saveDocumentaryCheckpoint(f.job, {}),
    ).rejects.toThrow("own checkpoint contract");
    expect(() =>
      f.service.generationCompletion(f.job, {} as Storyboard, {}, {}),
    ).toThrow("own completion contract");
    expect(f.connect).not.toHaveBeenCalled();
  });
});
