import { expect, test as base, type Route } from "@playwright/test";
import {
  ApiErrorSchema,
  CancelJobRequestSchema,
  EditStoryboardRequestSchema,
  RevisionStateResponseSchema,
  ProjectRevisionSchema,
  type EditStoryboardRequest,
  JobDetailResponseSchema,
  JobStageSchema,
  SceneProposalListResponseSchema,
  StoryboardSchema,
  SubmitJobRequestSchema,
  SubmitJobResponseSchema,
  CreateProjectRequestSchema,
  CreateProjectResponseSchema,
  ProjectDetailResponseSchema,
  ProjectListResponseSchema,
  ProjectSchema,
  RenderHistoryResponseSchema,
  RevisionDetailResponseSchema,
  type CreateProjectRequest,
  type Project,
  type RevisionDetailResponse,
} from "../packages/schemas/src/index";
import { E2E_ORIGIN } from "./origin";

const timestamp = "2026-01-01T12:00:00.000Z";

type FixtureProject = {
  project: Project;
  revision: RevisionDetailResponse;
};

type GenerationStage = NonNullable<RevisionDetailResponse["generation"]>;
type FixtureGeneration = {
  projectId: string;
  revisionId: string;
  stage: GenerationStage;
};

function fixtureStoryboard(state: RevisionDetailResponse) {
  const brief = state.revision.brief;
  return StoryboardSchema.parse({
    schemaVersion: 1,
    title: "Practice builds skills",
    format: brief.format,
    themeId: brief.themeId,
    scenes: [
      {
        id: "intro",
        type: "typography",
        estimatedDurationSec: brief.targetDurationSec / 2,
        narration: "Daily practice builds useful skills one step at a time.",
        props: { headline: "Practice regularly", animation: "fade-up" },
      },
      {
        id: "next",
        type: "typography",
        estimatedDurationSec: brief.targetDurationSec / 2,
        narration: "Start with a small goal and repeat it consistently.",
        props: { headline: "Start small", animation: "fade-up" },
      },
    ],
  });
}

export class StudioFixture {
  private projects = new Map<string, FixtureProject>();
  private nextId = 1;
  private generations = new Map<string, FixtureGeneration>();
  private nextJobId = 1;
  generationRequests = 0;
  cancellationRequests = 0;
  readonly storyboardSaves: EditStoryboardRequest[] = [];
  storyboardConflicts = 0;

  private async saveStoryboard(route: Route, item: FixtureProject) {
    const parsed = EditStoryboardRequestSchema.safeParse(
      route.request().postDataJSON(),
    );
    if (!parsed.success) {
      await this.fail(route, "Invalid fixture storyboard edit payload");
      return;
    }
    const input = parsed.data;
    this.storyboardSaves.push(input);
    const state = item.revision;
    if (
      state.revision.status !== "draft" ||
      state.editVersion !== input.expectedVersion ||
      (state.generation?.status !== "completed" && !state.sourceRevisionId)
    ) {
      this.storyboardConflicts++;
      await this.respond(
        route,
        ApiErrorSchema.parse({
          error: { code: "CONFLICT", message: "The saved revision changed." },
        }),
        409,
      );
      return;
    }
    const revision = ProjectRevisionSchema.safeParse({
      ...state.revision,
      storyboard: input.storyboard,
    });
    if (!revision.success) {
      await this.fail(route, "Fixture storyboard does not match the brief");
      return;
    }
    const saved = RevisionStateResponseSchema.parse({
      revision: revision.data,
      editVersion: state.editVersion + 1,
      provenance: state.provenance,
    });
    item.revision = RevisionDetailResponseSchema.parse({ ...state, ...saved });
    await this.respond(route, saved);
  }

  generationHistory() {
    return structuredClone([...this.generations.values()]);
  }

  private projectForRevision(revisionId: string) {
    return [...this.projects.values()].find(
      (value) => value.revision.revision.id === revisionId,
    );
  }

  revisionSnapshot(revisionId: string) {
    const item = this.projectForRevision(revisionId);
    if (!item) throw Error("Unknown fixture revision");
    return structuredClone(item.revision);
  }

  private writeGeneration(item: FixtureProject, stage: GenerationStage) {
    const current = JobStageSchema.parse(stage);
    const revision = item.revision;
    const completed = current.status === "completed";
    item.revision = RevisionDetailResponseSchema.parse({
      ...revision,
      generation: current,
      ...(completed
        ? {
            revision: {
              ...revision.revision,
              storyboard: fixtureStoryboard(revision),
            },
            editVersion: revision.editVersion + 1,
            provenance: {
              model: "browser-fixture",
              promptVersion: "fixture-1",
            },
          }
        : {}),
    });
    this.generations.set(current.id, {
      projectId: item.project.id,
      revisionId: revision.revision.id,
      stage: current,
    });
  }

  // Explicit worker checkpoints, independent of GET count, polling or timing.
  // The test controls when work advances; reads never change the fixture.
  advanceGeneration(
    revisionId: string,
    next: "running" | "failed" | "completed" | "cancelled",
  ) {
    const item = this.projectForRevision(revisionId);
    const stage = item?.revision.generation;
    if (!item || !stage) throw Error("No generation to advance");
    if (next === "running" && stage.status === "queued") {
      this.writeGeneration(item, {
        ...stage,
        status: "running",
        attempt: 1,
        progress: 40,
      });
    } else if (
      next === "cancelled" &&
      stage.status === "running" &&
      stage.cancelRequestedAt
    ) {
      this.writeGeneration(item, {
        ...stage,
        status: "cancelled",
        finishedAt: timestamp,
      });
    } else if (
      stage.status === "running" &&
      !stage.cancelRequestedAt &&
      next === "failed"
    ) {
      this.writeGeneration(item, {
        ...stage,
        status: "failed",
        errorCode: "PERMANENT_FAILURE",
        finishedAt: timestamp,
      });
    } else if (
      stage.status === "running" &&
      !stage.cancelRequestedAt &&
      next === "completed"
    ) {
      this.writeGeneration(item, {
        ...stage,
        status: "completed",
        progress: 100,
        finishedAt: timestamp,
      });
    } else {
      throw Error("Invalid fixture generation transition");
    }
  }

  private async submitGeneration(route: Route, item: FixtureProject) {
    this.generationRequests++;
    const input = SubmitJobRequestSchema.safeParse(
      route.request().postDataJSON(),
    );
    const { revision, generation } = item.revision;
    if (
      !input.success ||
      input.data.kind !== "generate-storyboard" ||
      revision.status !== "draft" ||
      revision.storyboard ||
      (generation && !["failed", "cancelled"].includes(generation.status))
    ) {
      await this.fail(
        route,
        "Invalid or duplicate fixture generation submission",
      );
      return;
    }
    const id = "e2e-generation-" + this.nextJobId++;
    this.writeGeneration(item, {
      id,
      status: "queued",
      attempt: 0,
      maxAttempts: 3,
      progress: 0,
    });
    await this.respond(
      route,
      SubmitJobResponseSchema.parse({
        jobId: id,
        revisionId: revision.id,
        kind: "generate-storyboard",
      }),
      202,
    );
  }

  private async cancelGeneration(route: Route, jobId: string) {
    this.cancellationRequests++;
    const input = CancelJobRequestSchema.safeParse(
      route.request().postDataJSON(),
    );
    const job = this.generations.get(jobId);
    const item = job && this.projectForRevision(job.revisionId);
    const stage = item?.revision.generation;
    if (
      !input.success ||
      !job ||
      !item ||
      !stage ||
      stage.id !== jobId ||
      !["queued", "running"].includes(stage.status) ||
      stage.cancelRequestedAt
    ) {
      await this.fail(route, "Invalid fixture generation cancellation");
      return;
    }
    const next: GenerationStage =
      stage.status === "queued"
        ? { ...stage, status: "cancelled", finishedAt: timestamp }
        : { ...stage, cancelRequestedAt: timestamp };
    this.writeGeneration(item, next);
    await this.respond(
      route,
      JobDetailResponseSchema.parse({
        ...next,
        projectId: job.projectId,
        revisionId: job.revisionId,
        kind: "generate-storyboard",
        createdAt: timestamp,
        updatedAt: timestamp,
        availableAt: timestamp,
      }),
      next.status === "running" ? 202 : 200,
    );
  }
  private projectListUnavailable = false;
  readonly unexpected: string[] = [];
  readonly created: CreateProjectRequest[] = [];

  // Keep the outage active until the test explicitly restores service.
  // React dev-mode effect replay may abort and repeat an initial GET.
  setProjectListUnavailable(unavailable: boolean) {
    this.projectListUnavailable = unavailable;
  }

  private create(input: unknown) {
    const request = CreateProjectRequestSchema.parse(input);
    const suffix = this.nextId++;
    const projectId = "e2e-project-" + suffix;
    const revisionId = "e2e-revision-" + suffix;
    const project = ProjectSchema.parse({
      schemaVersion: 1,
      id: projectId,
      title: request.title,
      createdAt: timestamp,
      updatedAt: timestamp,
      currentDraftRevisionId: revisionId,
    });
    const revision = RevisionDetailResponseSchema.parse({
      revision: {
        schemaVersion: 1,
        id: revisionId,
        projectId,
        revisionNumber: 1,
        status: "draft",
        brief: request.brief,
        createdAt: timestamp,
      },
      editVersion: 1,
      provenance: {},
      theme: request.theme,
      sourceRevisionId: null,
      generation: null,
      media: null,
      render: null,
      manifestId: null,
      exportId: null,
      preparedScenes: 0,
    });
    this.projects.set(projectId, { project, revision });
    this.created.push(request);
    return CreateProjectResponseSchema.parse({ projectId, revisionId });
  }

  private async respond(route: Route, json: unknown, status = 200) {
    await route.fulfill({
      status,
      json,
      headers: { "Cache-Control": "no-store" },
    });
  }

  private async fail(route: Route, label: string) {
    this.unexpected.push(label);
    await this.respond(
      route,
      ApiErrorSchema.parse({
        error: {
          code: "INTERNAL_ERROR",
          message: "Unexpected browser fixture request.",
        },
      }),
      500,
    );
  }

  async handle(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const path = url.pathname;
    if (url.origin !== E2E_ORIGIN) {
      this.unexpected.push(method + " outside test origin: " + url.origin);
      await route.abort("blockedbyclient");
      return;
    }
    if (!path.startsWith("/api/")) {
      if (method === "GET" || method === "HEAD") await route.continue();
      else await this.fail(route, method + " " + path);
      return;
    }
    // Every API call is handled here, including unexpected methods and routes.
    // There is intentionally no fallback to the real Next API or live database.
    if (path === "/api/v1/projects") {
      if (method === "GET") {
        if (this.projectListUnavailable) {
          await this.respond(
            route,
            ApiErrorSchema.parse({
              error: {
                code: "INTERNAL_ERROR",
                message: "Fixture project list unavailable.",
              },
            }),
            503,
          );
          return;
        }
        await this.respond(
          route,
          ProjectListResponseSchema.parse({
            projects: [...this.projects.values()].map((item) => item.project),
            nextCursor: null,
          }),
        );
        return;
      }
      if (method === "POST") {
        let result;
        try {
          result = this.create(request.postDataJSON());
        } catch {
          await this.fail(route, "Invalid fixture project creation payload");
          return;
        }
        await this.respond(route, result, 201);
        return;
      }
    }
    if (method === "PATCH") {
      const revisionPath = /^\/api\/v1\/revisions\/([^/]+)$/.exec(path);
      const item = revisionPath && this.projectForRevision(revisionPath[1]!);
      if (item) {
        await this.saveStoryboard(route, item);
        return;
      }
    }
    if (method === "POST") {
      const submission = /^\/api\/v1\/revisions\/([^/]+)\/jobs$/.exec(path);
      if (submission) {
        const item = this.projectForRevision(submission[1]!);
        if (item) {
          await this.submitGeneration(route, item);
          return;
        }
      }
      const cancellation = /^\/api\/v1\/jobs\/([^/]+)\/cancel$/.exec(path);
      if (cancellation) {
        await this.cancelGeneration(route, cancellation[1]!);
        return;
      }
    }
    if (method === "GET") {
      const proposals = /^\/api\/v1\/revisions\/([^/]+)\/scene-proposals$/.exec(
        path,
      );
      if (proposals && this.projectForRevision(proposals[1]!)) {
        await this.respond(
          route,
          SceneProposalListResponseSchema.parse({ jobs: [], hasMore: false }),
        );
        return;
      }
      const projectPath =
        /^\/api\/v1\/projects\/([^/]+)(\/render-history)?$/.exec(path);
      if (projectPath) {
        const item = this.projects.get(projectPath[1]!);
        if (item) {
          if (projectPath[2]) {
            await this.respond(
              route,
              RenderHistoryResponseSchema.parse({
                entries: [],
                nextCursor: null,
              }),
            );
          } else {
            await this.respond(
              route,
              ProjectDetailResponseSchema.parse({
                project: item.project,
                revisions: [
                  {
                    id: item.revision.revision.id,
                    revisionNumber: item.revision.revision.revisionNumber,
                    status: item.revision.revision.status,
                  },
                ],
                nextCursor: null,
              }),
            );
          }
          return;
        }
      }
      const revisionPath = /^\/api\/v1\/revisions\/([^/]+)$/.exec(path);
      if (revisionPath) {
        const item = [...this.projects.values()].find(
          (value) => value.revision.revision.id === revisionPath[1],
        );
        if (item) {
          await this.respond(route, item.revision);
          return;
        }
      }
    }
    await this.fail(route, method + " " + path);
  }
}

export const test = base.extend<{ api: StudioFixture }>({
  api: [
    async ({ context, baseURL }, use) => {
      expect(baseURL).toBe(E2E_ORIGIN);
      const api = new StudioFixture();
      await context.route("**/*", (route) => api.handle(route));
      await use(api);
      // Unknown API requests fail the test even if a UI assertion happened to pass.
      expect(api.unexpected, "Unexpected network requests").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
