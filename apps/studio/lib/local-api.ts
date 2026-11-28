import {
  ApiErrorSchema,
  CreateProjectRequestSchema,
  CreateProjectResponseSchema,
  IdSchema,
  ListRequestSchema,
  ProjectDetailResponseSchema,
  ProjectListResponseSchema,
  type ApiErrorCode,
} from "@framepilot/schemas";
import {
  repositories,
  WorkflowService,
  WorkflowError,
} from "@framepilot/storage";

type Database = ConstructorParameters<typeof WorkflowService>[0];
const maxJsonBytes = 64 * 1024;
class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
  }
}
const invalid = () => new HttpError(400, "INVALID_REQUEST", "Invalid request.");
const missing = () => new HttpError(404, "NOT_FOUND", "Resource not found.");
const forbidden = () =>
  new HttpError(
    403,
    "FORBIDDEN",
    "Only same-origin local requests are allowed.",
  );
const method = () =>
  new HttpError(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function loopback(authority: string) {
  return /^(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/i.test(
    authority,
  );
}
function guard(request: Request) {
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  if (
    !loopback(host) ||
    !loopback(url.host) ||
    url.protocol !== "http:" ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    throw forbidden();
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== `http://${host}`) throw forbidden();
}
function id(value: unknown) {
  const result = IdSchema.safeParse(value);
  if (!result.success) throw invalid();
  return result.data;
}
function page(request: Request) {
  const params = new URL(request.url).searchParams;
  for (const key of params.keys()) {
    if (!["limit", "after"].includes(key) || params.getAll(key).length !== 1)
      throw invalid();
  }
  const raw = params.get("limit") ?? "50";
  if (!/^[1-9][0-9]{0,2}$/.test(raw)) throw invalid();
  const result = ListRequestSchema.safeParse({
    limit: Number(raw),
    after: params.get("after") ?? undefined,
  });
  if (!result.success) throw invalid();
  return result.data;
}
function noQuery(request: Request) {
  if (new URL(request.url).search) throw invalid();
}
async function readJson(request: Request): Promise<unknown> {
  if (
    request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
    "application/json"
  )
    throw new HttpError(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "Expected application/json.",
    );
  const tooLarge = () =>
    new HttpError(413, "PAYLOAD_TOO_LARGE", "Request body exceeds 64 KiB.");
  const length = request.headers.get("content-length");
  if (
    length !== null &&
    (!/^\d+$/.test(length) || Number(length) > maxJsonBytes)
  )
    throw tooLarge();
  if (!request.body) throw invalid();
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0,
    content = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxJsonBytes) {
        await reader.cancel().catch(() => {});
        throw tooLarge();
      }
      content += decoder.decode(value, { stream: true });
    }
    content += decoder.decode();
    return JSON.parse(content) as unknown;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw invalid();
  } finally {
    reader.releaseLock();
  }
}

export function createLocalApi(getDatabase: () => Database) {
  return async (
    request: Request,
    segments: readonly string[],
  ): Promise<Response> => {
    try {
      guard(request);
      const [resource, rawId] = segments;
      const list = resource === "projects" && segments.length === 1;
      const detail = resource === "projects" && segments.length === 2;
      const revision = resource === "revisions" && segments.length === 2;
      if (!list && !detail && !revision) throw missing();
      if (request.method !== "GET" && !(list && request.method === "POST"))
        throw method();
      if (list && request.method === "POST") {
        noQuery(request);
        const parsed = CreateProjectRequestSchema.safeParse(
          await readJson(request),
        );
        if (!parsed.success) throw invalid();
        const input = parsed.data;
        const service = new WorkflowService(getDatabase());
        return json(
          CreateProjectResponseSchema.parse(
            await service.create(input.title, input.brief, input.theme),
          ),
          201,
        );
      }
      if (list) {
        const { limit, after } = page(request);
        return json(
          ProjectListResponseSchema.parse(
            await repositories(getDatabase()).projects.list(limit, after),
          ),
        );
      }
      const resourceId = id(rawId);
      if (detail) {
        const { limit, after } = page(request);
        const repo = repositories(getDatabase());
        const project = await repo.projects.get(resourceId);
        if (!project) throw missing();
        return json(
          ProjectDetailResponseSchema.parse({
            project,
            ...(await repo.revisions.listForProject(resourceId, limit, after)),
          }),
        );
      }
      noQuery(request);
      const db = getDatabase();
      const repo = repositories(db);
      if (!(await repo.revisions.get(resourceId))) throw missing();
      // Return only lifecycle and safe workflow fields; omit raw generation results.
      const service = new WorkflowService(db);
      try {
        const state = await service.get(resourceId);
        return json({
          revision: state.revision,
          editVersion: state.editVersion,
          provenance: state.provenance,
          theme: state.theme,
          sourceRevisionId: state.sourceRevisionId,
          generation: state.generation,
          media: state.media,
          render: state.render,
          manifestId: state.manifestId,
          exportId: state.exportId,
          preparedScenes: state.preparedScenes,
        });
      } catch (error) {
        if (
          error instanceof WorkflowError &&
          error.message === "Required workflow record is missing."
        )
          throw missing();
        throw error;
      }
    } catch (error) {
      if (error instanceof HttpError)
        return json(
          ApiErrorSchema.parse({
            error: { code: error.code, message: error.message },
          }),
          error.status,
        );
      console.error("Local API operation failed.");
      return json(
        ApiErrorSchema.parse({
          error: {
            code: "INTERNAL_ERROR",
            message: "Local API operation failed.",
          },
        }),
        500,
      );
    }
  };
}
