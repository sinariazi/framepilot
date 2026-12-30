import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiErrorSchema,
  APPROVED_HOSTED_MODELS,
  HOSTED_MODEL_CATALOG,
  ProjectRevisionSchema,
  ThemeSchema,
  type ApiErrorCode,
} from "@framepilot/schemas";
import { createLocalApi } from "./local-api.ts";
import {
  WorkflowService,
  AssetRepository,
  RevisionRepository,
  WorkflowError,
  manifestHash,
} from "@framepilot/storage";
import { illustrationEditFixture } from "../../../packages/schemas/src/illustration-edit-fixture.ts";
import { replaceSceneIllustration } from "@framepilot/schemas";
import briefFixture from "../../../examples/creative-brief.json";
import themeFixture from "../../../examples/theme.json";

const origin = "http://127.0.0.1:3000";
const prefix = "/api/v1/";
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function streamed(body: ReadableStream<Uint8Array>, signal?: AbortSignal) {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    signal,
    duplex: "half",
  } satisfies RequestInit & { duplex: "half" };
}

function isolatedApi() {
  const database = vi.fn((): never => {
    throw new Error("Unexpected database access");
  });
  const storage = vi.fn((): never => {
    throw new Error("Unexpected storage access");
  });
  const handler = createLocalApi(database, storage);
  return {
    async reject(
      path: string,
      status: number,
      code: ApiErrorCode,
      init?: RequestInit,
      base = origin,
      segments = path.split("?")[0]!.split("/"),
    ) {
      const response = await handler(
        new Request(base + prefix + path, init),
        segments,
      );
      expect(response.status).toBe(status);
      expect(ApiErrorSchema.parse(await response.json()).error.code).toBe(code);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(database).not.toHaveBeenCalled();
      expect(storage).not.toHaveBeenCalled();
    },
  };
}

describe("permanent video deletion HTTP boundary", () => {
  it("rejects malformed, unconfirmed and cross-origin purge requests before accessing storage", async () => {
    const api = isolatedApi();
    const post = (body: unknown) => ({
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    for (const route of [
      "project-trash/test/purge",
      "project-trash/actions/purge-all",
    ]) {
      await api.reject(
        route,
        400,
        "INVALID_REQUEST",
        post({ digest: "a".repeat(64) }),
      );
      await api.reject(
        route,
        400,
        "INVALID_REQUEST",
        post({ digest: "invalid", confirmation: "DELETE PERMANENTLY" }),
      );
      await api.reject(
        route,
        400,
        "INVALID_REQUEST",
        post({
          digest: "a".repeat(64),
          confirmation: "DELETE PERMANENTLY",
          path: "/tmp",
        }),
      );
      await api.reject(route, 405, "METHOD_NOT_ALLOWED", { method: "DELETE" });
      await api.reject(route, 403, "FORBIDDEN", {
        ...post({ digest: "a".repeat(64), confirmation: "DELETE PERMANENTLY" }),
        headers: {
          "content-type": "application/json",
          origin: "http://remote.example",
        },
      });
      await api.reject(route + "?force=true", 400, "INVALID_REQUEST");
    }
    await api.reject("project-purge-receipts/test", 405, "METHOD_NOT_ALLOWED", {
      method: "DELETE",
    });
  });
});

describe("Trash visibility HTTP boundary", () => {
  it("blocks recognized revision and job reads and mutations belonging to trashed projects", async () => {
    vi.stubEnv("FRAMEPILOT_ENABLE_CHANNEL_AUTHORING", "1");
    vi.stubEnv("FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT", "1");
    const query = vi.fn().mockResolvedValue({ rowCount: 1 });
    const db = { query } as unknown as ConstructorParameters<
      typeof WorkflowService
    >[0];
    const handler = createLocalApi(() => db);
    const post = (body: unknown) => ({
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const routes: [string, RequestInit?][] = [
      ["revisions/r1"],
      ["revisions/r1/approve", post({ expectedVersion: 1 })],
      ["revisions/r1/channel-profile"],
      ["revisions/r1/brand-preset"],
      [
        "revisions/r1/brand-preset",
        post({ expectedVersion: 1, presetId: "p1", presetVersion: 1 }),
      ],
      ["revisions/r1/brand-production"],
      ["revisions/r1/illustration", post(illustrationEditFixture().request)],
      ["jobs/j1"],
      ["jobs/j1/cancel", post({})],
    ];
    for (const [path, init] of routes) {
      query.mockClear();
      const segments = path.split("/");
      const response = await handler(
        new Request(origin + prefix + path, init),
        segments,
      );
      expect(response.status, path).toBe(404);
      expect(ApiErrorSchema.parse(await response.json()).error.code).toBe(
        "NOT_FOUND",
      );
      expect(query).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining(
          "FROM " + segments[0] + " r JOIN project_trash",
        ),
        [segments[1]],
      );
    }
  });
});

describe("native creator HTTP boundary", () => {
  it("keeps all native routes disabled without the creator flag", async () => {
    const api = isolatedApi();
    vi.stubEnv("FRAMEPILOT_ENABLE_CREATOR_WORKFLOW", "0");
    for (const route of [
      "creator-native-themes",
      "creator-native-videos",
      "projects/test/native-theme",
    ])
      await api.reject(route, 404, "NOT_FOUND");
  });
  it("rejects malformed or paid native submissions before database access", async () => {
    const api = isolatedApi();
    vi.stubEnv("FRAMEPILOT_ENABLE_CREATOR_WORKFLOW", "1");
    const post = (body: unknown) => ({
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    await api.reject("creator-native-videos", 400, "INVALID_REQUEST", post({}));
    await api.reject(
      "creator-native-themes",
      400,
      "INVALID_REQUEST",
      post({ preset: { ...themeFixture, nativeWorkflow: 2 } }),
    );
    await api.reject(
      "creator-native-themes/test/versions/0",
      400,
      "INVALID_REQUEST",
    );
    await api.reject("creator-native-themes?limit=101", 400, "INVALID_REQUEST");
    await api.reject(
      "projects/test/native-theme",
      405,
      "METHOD_NOT_ALLOWED",
      post({}),
    );
  });
});

describe("creator channel HTTP boundary", () => {
  it("keeps the new routes disabled without the explicit feature flag", async () => {
    const api = isolatedApi();
    vi.stubEnv("FRAMEPILOT_ENABLE_CREATOR_WORKFLOW", "0");
    for (const route of [
      "creator-channels",
      "creator-channels/test",
      "creator-channels/test/projects",
      "creator-channels/test/drafts",
      "creator-standalone-projects",
    ])
      await api.reject(route, 404, "NOT_FOUND");
  });
  it("rejects malformed or cross-origin operations before database access", async () => {
    const api = isolatedApi();
    vi.stubEnv("FRAMEPILOT_ENABLE_CREATOR_WORKFLOW", "1");
    vi.stubEnv("FRAMEPILOT_ENABLE_CHANNEL_AUTHORING", "1");
    const post = (body: unknown, method = "POST") => ({
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const theme = {
      presetId: "test",
      presetVersion: 1,
      sha256: "a".repeat(64),
    };
    const channel = {
      schemaVersion: 1,
      id: "test",
      name: "Test",
      themes: [theme],
      defaultPresetId: "test",
    };
    await api.reject("creator-channels", 403, "FORBIDDEN", {
      ...post({ channel }),
      headers: {
        "content-type": "application/json",
        origin: "http://remote.example",
      },
    });
    await api.reject(
      "creator-channels",
      400,
      "INVALID_REQUEST",
      post({ channel: { ...channel, themes: [] } }),
    );
    await api.reject(
      "creator-channels/test",
      400,
      "INVALID_REQUEST",
      post(
        { channel: { ...channel, id: "other" }, expectedEditVersion: 1 },
        "PATCH",
      ),
    );
    await api.reject(
      "creator-channels/test",
      400,
      "INVALID_REQUEST",
      post({ channel, expectedEditVersion: 0 }, "PATCH"),
    );
    await api.reject("creator-channels?after=", 400, "INVALID_REQUEST");
    await api.reject(
      "creator-channels/test/projects?limit=101",
      400,
      "INVALID_REQUEST",
    );
    await api.reject(
      "creator-standalone-projects",
      405,
      "METHOD_NOT_ALLOWED",
      post({}),
    );
    await api.reject(
      "creator-channels/test/drafts",
      400,
      "INVALID_REQUEST",
      post({}),
    );
    vi.stubEnv("FRAMEPILOT_ENABLE_CHANNEL_AUTHORING", "0");
    await api.reject(
      "creator-channels/test/drafts",
      404,
      "NOT_FOUND",
      post({}),
    );
  });
});

describe("local HTTP boundary without live database", () => {
  it("rejects nonloopback authorities, HTTPS and cross-origin requests", async () => {
    const api = isolatedApi();
    vi.stubEnv("FRAMEPILOT_CONTAINER_STUDIO", "0");
    await api.reject("projects", 403, "FORBIDDEN", {}, "http://remote.example");
    await api.reject("projects", 403, "FORBIDDEN", {
      headers: { host: "remote.example" },
    });
    await api.reject(
      "projects",
      403,
      "FORBIDDEN",
      {},
      "https://127.0.0.1:3000",
    );
    const rejectedHeaders: HeadersInit[] = [
      { origin: "http://evil.example" },
      { origin: "null" },
      { origin: "http://127.0.0.1:3001" },
      { "sec-fetch-site": "cross-site" },
      { "sec-fetch-site": "same-site" },
    ];
    for (const headers of rejectedHeaders)
      await api.reject("projects", 403, "FORBIDDEN", { headers });
  });

  it("allows the explicit container internal authority only with a loopback Host", async () => {
    const api = isolatedApi();
    const headers = {
      host: "127.0.0.1:3000",
      origin,
      "sec-fetch-site": "same-origin",
    };
    vi.stubEnv("FRAMEPILOT_CONTAINER_STUDIO", "0");
    await api.reject(
      "unknown",
      403,
      "FORBIDDEN",
      { headers },
      "http://0.0.0.0:3000",
    );
    vi.stubEnv("FRAMEPILOT_CONTAINER_STUDIO", "1");
    // An unknown route returning 404 proves the origin guard allowed the request,
    // without constructing a database service.
    await api.reject(
      "unknown",
      404,
      "NOT_FOUND",
      { headers },
      "http://0.0.0.0:3000",
    );
    await api.reject("unknown", 403, "FORBIDDEN", {}, "http://0.0.0.0:3000");
    await api.reject(
      "unknown",
      403,
      "FORBIDDEN",
      { headers },
      "http://0.0.0.0:3001",
    );
    await api.reject(
      "unknown",
      403,
      "FORBIDDEN",
      { headers: { ...headers, origin: "http://evil.example" } },
      "http://0.0.0.0:3000",
    );
  });

  it("rejects unknown routes and disallowed methods before service access", async () => {
    const api = isolatedApi();
    await api.reject("unknown", 404, "NOT_FOUND");
    await api.reject("revisions/r1/unknown", 404, "NOT_FOUND");
    await api.reject("projects/p1", 405, "METHOD_NOT_ALLOWED", {
      method: "DELETE",
    });
    await api.reject("revisions/r1/approve", 405, "METHOD_NOT_ALLOWED");
    await api.reject("exports/e1/files/video.mp4", 405, "METHOD_NOT_ALLOWED", {
      method: "POST",
    });
  });

  it("rejects invalid IDs, duplicate or unknown query fields and invalid pagination", async () => {
    const api = isolatedApi();
    for (const query of [
      "limit=0",
      "limit=101",
      "limit=01",
      "limit=1.5",
      "limit=1&limit=2",
      "after=a&after=b",
      "after=",
      "unknown=x",
    ]) {
      await api.reject("projects?" + query, 400, "INVALID_REQUEST");
    }
    await api.reject("revisions/r1?extra=1", 400, "INVALID_REQUEST");
    await api.reject("revisions/invalid", 400, "INVALID_REQUEST", {}, origin, [
      "revisions",
      "../private",
    ]);
  });

  it("reads a retired hosted job and accepts only active identities for new grants", async () => {
    const revision = ProjectRevisionSchema.parse({
      schemaVersion: 1,
      id: "revision",
      projectId: "project",
      revisionNumber: 1,
      status: "draft",
      brief: briefFixture,
      createdAt: "2026-12-03T00:00:00Z",
    });
    const historical = {
      provider: "vercel-ai-gateway",
      model: "alibaba/qwen4-35b-a3b",
      upstream: "alibaba",
      authorized: true,
      budgetNanoUsd: 90_000_000,
      rates: {
        inputNanoUsd: 100,
        outputNanoUsd: 480,
        verifiedDate: "2026-12-03",
      },
    } as const;
    vi.spyOn(RevisionRepository.prototype, "get").mockResolvedValue(revision);
    vi.spyOn(WorkflowService.prototype, "get").mockResolvedValue({
      revision,
      revisionId: revision.id,
      projectId: revision.projectId,
      editVersion: 1,
      provenance: {},
      theme: ThemeSchema.parse(themeFixture),
      sourceRevisionId: null,
      generation: {
        id: "previous-job",
        status: "failed",
        attempt: 1,
        maxAttempts: 1,
        progress: 10,
        errorCode: "PERMANENT_FAILURE",
        cancelRequestedAt: undefined,
        finishedAt: undefined,
      },
      generationSelection: historical,
      pacingProfileId: undefined,
      media: null,
      narrationSettings: undefined,
      render: null,
      generationResult: undefined,
      manifestId: null,
      exportId: null,
      preparedScenes: 0,
      preparedSpeechScenes: 0,
    });
    const response = {
      jobId: "b81ead2a-0f38-47f0-b900-45170a980eed",
      revisionId: revision.id,
      kind: "generate-storyboard",
    } as const;
    const submit = vi
      .spyOn(WorkflowService.prototype, "submit")
      .mockResolvedValue(response);
    const db = {
      query: vi.fn().mockResolvedValue({ rowCount: 0 }),
    } as unknown as ConstructorParameters<typeof WorkflowService>[0];
    const handler = createLocalApi(() => db);
    const path = ["revisions", revision.id];
    const url = origin + prefix + path.join("/");
    const saved = await handler(new Request(url), path);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({
      generationSelection: historical,
      generation: { id: "previous-job" },
    });
    const post = (generationSelection: unknown) =>
      handler(
        new Request(url + "/jobs", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ kind: response.kind, generationSelection }),
        }),
        [...path, "jobs"],
      );
    const rejected = await post(historical);
    expect(rejected.status).toBe(400);
    expect(ApiErrorSchema.parse(await rejected.json()).error.code).toBe(
      "INVALID_REQUEST",
    );
    expect(submit).not.toHaveBeenCalled();

    for (const model of APPROVED_HOSTED_MODELS) {
      const { upstream, inputNanoUsd, outputNanoUsd } =
        HOSTED_MODEL_CATALOG[model];
      const selection = {
        ...historical,
        model,
        upstream,
        rates: {
          inputNanoUsd,
          outputNanoUsd,
          verifiedDate: new Date().toISOString().slice(0, 10),
        },
      };
      const accepted = await post(selection);
      expect(accepted.status).toBe(202);
      expect(await accepted.json()).toEqual(response);
      expect(submit).toHaveBeenLastCalledWith(
        revision.id,
        response.kind,
        3,
        undefined,
        undefined,
        selection,
        undefined,
      );
    }
    expect(submit).toHaveBeenCalledTimes(APPROVED_HOSTED_MODELS.length);
  });

  it("rejects invalid illustration requests before database access", async () => {
    const api = isolatedApi();
    const hash = "a".repeat(64);
    await api.reject("assets/a/illustration/wrong", 400, "INVALID_REQUEST");
    await api.reject(
      "assets/a/illustration/" + hash + "?x=1",
      400,
      "INVALID_REQUEST",
    );
    await api.reject(
      "assets/a/illustration/" + hash,
      405,
      "METHOD_NOT_ALLOWED",
      {
        method: "POST",
      },
    );
    await api.reject("assets/a/illustration/" + hash, 403, "FORBIDDEN", {
      headers: { origin: "http://evil.example" },
    });
  });

  it("reports illustration availability without accessing database or storage", async () => {
    const database = vi.fn((): never => {
      throw new Error("Unexpected database access");
    });
    const handler = createLocalApi(database, database);
    const path = ["capabilities", "illustration-edit"];
    for (const [value, enabled] of [
      ["0", false],
      ["1", true],
    ] as const) {
      vi.stubEnv("FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT", value);
      const response = await handler(
        new Request(origin + prefix + path.join("/")),
        path,
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ enabled });
    }
    expect(database).not.toHaveBeenCalled();
    await isolatedApi().reject(
      "capabilities/illustration-edit?enable=1",
      400,
      "INVALID_REQUEST",
    );
  });

  it("gates illustration discovery and validates the bounded page before database access", async () => {
    const api = isolatedApi();
    vi.stubEnv("FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT", "0");
    await api.reject("illustrations", 404, "NOT_FOUND");
    vi.stubEnv("FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT", "1");
    await api.reject("illustrations", 405, "METHOD_NOT_ALLOWED", {
      method: "POST",
    });
    await api.reject("illustrations?limit=101", 400, "INVALID_REQUEST");
    await api.reject("illustrations?limit=1&limit=2", 400, "INVALID_REQUEST");
    const { image } = illustrationEditFixture();
    const list = vi
      .spyOn(AssetRepository.prototype, "listIllustrations")
      .mockResolvedValue({ assets: [image], nextCursor: null });
    const db = {} as ConstructorParameters<typeof WorkflowService>[0];
    const handler = createLocalApi(() => db);
    const response = await handler(
      new Request(origin + prefix + "illustrations?limit=1&after=image-0"),
      ["illustrations"],
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      assets: [image],
      nextCursor: null,
    });
    expect(list).toHaveBeenCalledExactlyOnceWith(1, "image-0");
  });

  it("disables illustration mutation unless explicitly enabled on the server", async () => {
    const api = isolatedApi();
    for (const value of ["", "0", "true"]) {
      vi.stubEnv("FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT", value);
      await api.reject("revisions/r1/illustration", 404, "NOT_FOUND", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
    }
  });

  it("rejects malformed illustration edits and foreign origins before database access", async () => {
    vi.stubEnv("FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT", "1");
    const api = isolatedApi();
    const path = "revisions/r1/illustration";
    const { request } = illustrationEditFixture();
    const post = (body: unknown) => ({
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    await api.reject(path, 405, "METHOD_NOT_ALLOWED");
    await api.reject(path + "?extra=1", 400, "INVALID_REQUEST", post(request));
    await api.reject(
      path,
      400,
      "INVALID_REQUEST",
      post({ ...request, url: "http://example.com/image.png" }),
    );
    await api.reject(
      path,
      400,
      "INVALID_REQUEST",
      post({ ...request, sha256: "wrong" }),
    );
    await api.reject(path, 415, "UNSUPPORTED_MEDIA_TYPE", {
      method: "POST",
      body: "{}",
    });
    await api.reject(path, 403, "FORBIDDEN", {
      ...post(request),
      headers: {
        origin: "http://evil.example",
        "content-type": "application/json",
      },
    });
  });

  it("routes an explicit edit to the locked service and returns only a validated successor", async () => {
    vi.stubEnv("FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT", "1");
    const { manifest, request, image } = illustrationEditFixture();
    const next = replaceSceneIllustration(manifest, request, "next", image);
    const result = {
      manifest: next,
      sha256: manifestHash(next),
      createdAt: "2026-12-03T00:00:00Z",
    };
    const edit = vi
      .spyOn(WorkflowService.prototype, "editIllustration")
      .mockResolvedValue(result);
    const db = {
      query: vi.fn().mockResolvedValue({ rowCount: 0 }),
    } as unknown as ConstructorParameters<typeof WorkflowService>[0];
    const handler = createLocalApi(() => db);
    const path = ["revisions", manifest.revisionId, "illustration"];
    const post = () =>
      new Request(origin + prefix + path.join("/"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(request),
      });
    const response = await handler(post(), path);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(result);
    expect(edit).toHaveBeenCalledExactlyOnceWith(
      manifest.revisionId,
      request,
      expect.any(Function),
    );
    edit.mockRejectedValueOnce(new WorkflowError("Invalid illustration edit."));
    const conflict = await handler(post(), path);
    expect(conflict.status).toBe(409);
    expect(ApiErrorSchema.parse(await conflict.json()).error.code).toBe(
      "CONFLICT",
    );
  });

  it("rejects unsupported content types, malformed UTF-8 and invalid JSON", async () => {
    const api = isolatedApi();
    await api.reject("projects", 415, "UNSUPPORTED_MEDIA_TYPE", {
      method: "POST",
      body: "{}",
    });
    for (const body of ["{", "", "null", "{}", new Uint8Array([0xc3, 0x28])]) {
      await api.reject("projects", 400, "INVALID_REQUEST", {
        method: "POST",
        headers: { "content-type": "application/json; charset=utf-8" },
        body,
      });
    }
  });

  it("times out a stalled JSON stream even if cancellation never settles", async () => {
    vi.useFakeTimers();
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    const body = new ReadableStream<Uint8Array>({ cancel });
    const result = isolatedApi().reject(
      "projects",
      408,
      "REQUEST_TIMEOUT",
      streamed(body),
    );
    await vi.advanceTimersByTimeAsync(10000);
    await result;
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(body.locked).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not extend the total deadline as JSON chunks arrive", async () => {
    vi.useFakeTimers();
    let source!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        source = controller;
      },
    });
    const result = isolatedApi().reject(
      "projects",
      408,
      "REQUEST_TIMEOUT",
      streamed(body),
    );
    await vi.advanceTimersByTimeAsync(9000);
    source.enqueue(new TextEncoder().encode("{"));
    await vi.advanceTimersByTimeAsync(1000);
    await result;
    expect(body.locked).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels a pending read when the caller aborts", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    const result = isolatedApi().reject(
      "projects",
      400,
      "INVALID_REQUEST",
      streamed(body, controller.signal),
    );
    controller.abort();
    await result;
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(body.locked).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects an oversized chunk without waiting for source cancellation", async () => {
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(65537));
      },
      cancel,
    });
    await isolatedApi().reject(
      "projects",
      413,
      "PAYLOAD_TOO_LARGE",
      streamed(body),
    );
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(body.locked).toBe(false);
  });

  it("bounds excessive tiny and empty chunks independently of total bytes", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(0));
      },
      cancel,
    });
    await isolatedApi().reject(
      "projects",
      413,
      "PAYLOAD_TOO_LARGE",
      streamed(body),
    );
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(body.locked).toBe(false);
  });

  it("rejects oversized declared lengths and actual bodies independently", async () => {
    const api = isolatedApi();
    await api.reject("projects", 413, "PAYLOAD_TOO_LARGE", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": "65537",
      },
      body: "{}",
    });
    await api.reject("projects", 413, "PAYLOAD_TOO_LARGE", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "x".repeat(65536) }),
    });
  });
});

describe("local brand preset API boundaries", () => {
  it("rejects foreign origins and unsupported mutations before storage", async () => {
    const api = isolatedApi();
    await api.reject("brand-presets", 403, "FORBIDDEN", {
      headers: { origin: "http://evil.example" },
    });
    await api.reject("brand-presets/p1", 405, "METHOD_NOT_ALLOWED", {
      method: "DELETE",
    });
    await api.reject("revisions/r1/brand-preset", 405, "METHOD_NOT_ALLOWED", {
      method: "PATCH",
    });
  });

  it("rejects invalid pagination and exact version identifiers", async () => {
    const api = isolatedApi();
    for (const query of ["limit=101", "limit=1&limit=2", "unknown=1"])
      await api.reject("brand-presets?" + query, 400, "INVALID_REQUEST");
    for (const value of ["0", "01", "-1", "2147483648", "1.5"])
      await api.reject(
        "brand-presets/p1/versions/" + value,
        400,
        "INVALID_REQUEST",
      );
    await api.reject(
      "brand-presets/p1/versions?before=1&before=2",
      400,
      "INVALID_REQUEST",
    );
  });

  it("rejects incomplete or extra mutation fields before storage", async () => {
    const api = isolatedApi();
    const post = (body: unknown) => ({
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    await api.reject("brand-presets", 400, "INVALID_REQUEST", post({}));
    await api.reject(
      "brand-presets/p1/versions",
      400,
      "INVALID_REQUEST",
      post({ expectedVersion: 1 }),
    );
    await api.reject(
      "revisions/r1/brand-preset",
      400,
      "INVALID_REQUEST",
      post({ expectedVersion: 1, presetId: "p1", presetVersion: 0 }),
    );
    await api.reject(
      "revisions/r1/brand-preset",
      400,
      "INVALID_REQUEST",
      post({
        expectedVersion: 1,
        presetId: "p1",
        presetVersion: 1,
        extra: true,
      }),
    );
  });
});

describe("local branded production API boundaries", () => {
  it("rejects foreign origins, unsupported methods and queries", async () => {
    const api = isolatedApi();
    await api.reject("revisions/r1/brand-production", 403, "FORBIDDEN", {
      headers: { origin: "http://evil.example" },
    });
    await api.reject("revisions/r1/brand-media", 405, "METHOD_NOT_ALLOWED");
    await api.reject(
      "revisions/r1/brand-production?unknown=1",
      400,
      "INVALID_REQUEST",
    );
  });

  it("requires exact preset and render identity before storage", async () => {
    const api = isolatedApi();
    const post = (body: unknown) => ({
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    await api.reject(
      "revisions/r1/brand-media",
      400,
      "INVALID_REQUEST",
      post({}),
    );
    await api.reject(
      "revisions/r1/brand-media",
      400,
      "INVALID_REQUEST",
      post({
        expectedPresetSha256: "a".repeat(64),
        narrationSettings: { voiceId: "unknown", speed: 1 },
      }),
    );
    for (const body of [
      { brandPlanId: "p1", captionMode: "sidecar" },
      {
        brandPlanId: "p1",
        brandPlanSha256: "a".repeat(64),
        captionMode: "other",
      },
      {
        brandPlanId: "p1",
        brandPlanSha256: "a".repeat(64),
        captionMode: "sidecar",
        extra: true,
      },
    ])
      await api.reject(
        "revisions/r1/brand-render",
        400,
        "INVALID_REQUEST",
        post(body),
      );
  });
});

describe("local branded export API boundary", () => {
  it("rejects foreign origins, unsupported methods and unsafe file names before storage", async () => {
    const api = isolatedApi();
    const id = "12345678-1234-1234-1234-123456789abc";
    const path = "brand-exports/" + id;
    await api.reject(path, 403, "FORBIDDEN", {
      headers: { origin: "http://evil.example" },
    });
    await api.reject(path, 405, "METHOD_NOT_ALLOWED", { method: "DELETE" });
    await api.reject(path + "?unknown=1", 400, "INVALID_REQUEST");
    await api.reject("brand-exports/not-a-uuid", 404, "NOT_FOUND");
    await api.reject(path + "/files/secret.json", 404, "NOT_FOUND");
    await api.reject(path + "/files/video.mp4/extra", 404, "NOT_FOUND");
    await api.reject(
      path + "/files/video.mp4",
      404,
      "NOT_FOUND",
      undefined,
      origin,
      ["brand-exports", id, "files", "../video.mp4"],
    );
  });
});

describe("private channel authoring API boundary", () => {
  it("disables all channel endpoints by default before database access", async () => {
    vi.stubEnv("FRAMEPILOT_ENABLE_CHANNEL_AUTHORING", "0");
    const api = isolatedApi();
    for (const path of [
      "channel-profiles",
      "channel-profiles/channel/versions",
      "channel-profiles/channel/versions/1",
      "revisions/r1/channel-profile",
    ])
      await api.reject(path, 404, "NOT_FOUND");
    await api.reject("channel-drafts", 404, "NOT_FOUND", { method: "POST" });
  });

  it("checks local origin, methods and query parameters before access", async () => {
    vi.stubEnv("FRAMEPILOT_ENABLE_CHANNEL_AUTHORING", "1");
    const api = isolatedApi();
    await api.reject("channel-profiles", 403, "FORBIDDEN", {
      headers: { origin: "http://evil.example" },
    });
    await api.reject("channel-drafts", 405, "METHOD_NOT_ALLOWED");
    await api.reject("channel-profiles?limit=101", 400, "INVALID_REQUEST");
    await api.reject(
      "channel-profiles/channel/versions/0",
      400,
      "INVALID_REQUEST",
    );
    await api.reject(
      "revisions/r1/channel-profile?extra=1",
      400,
      "INVALID_REQUEST",
    );
  });

  it("rejects unreviewed drafts and profile overrides before access", async () => {
    vi.stubEnv("FRAMEPILOT_ENABLE_CHANNEL_AUTHORING", "1");
    const api = isolatedApi();
    const draft = {
      title: "Channel video",
      request: {
        profile: { presetId: "channel", presetVersion: 1 },
        topic: "Network latency",
        kind: "short",
        format: { width: 1080, height: 1920, fps: 30 },
      },
      expectedSha256: "a".repeat(64),
    };
    for (const patch of [
      { expectedSha256: "not-reviewed" },
      { request: { ...draft.request, tone: "educational" } },
      { request: { ...draft.request, targetDurationSec: 900 } },
      { request: { ...draft.request, topic: "   " } },
      { generationSelection: { provider: "ollama" } },
    ])
      await api.reject("channel-drafts", 400, "INVALID_REQUEST", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...draft, ...patch }),
      });
    await api.reject("channel-profiles", 400, "INVALID_REQUEST", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ profile: {} }),
    });
  });
});
