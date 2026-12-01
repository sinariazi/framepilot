import { expect, test as base, type Route } from "@playwright/test";
import {
  ApiErrorSchema,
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

export class StudioFixture {
  private projects = new Map<string, FixtureProject>();
  private nextId = 1;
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
    if (method === "GET") {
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
