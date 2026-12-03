import { setTimeout as sleep } from "node:timers/promises";
import {
  buildComfyWorkflow,
  COMFY_OUTPUT_NODE,
  validateComfyOptions,
  type ComfyWorkflowOptions,
} from "./comfy-workflow.ts";
import type { ImageRequest } from "./types.ts";

const JSON_LIMIT = 1024 * 1024;
const IMAGE_LIMIT = 8 * 1024 * 1024;
const POLL_MS = 250;

type FailureCode =
  | "UNAVAILABLE"
  | "REJECTED"
  | "TIMEOUT"
  | "ABORTED"
  | "INVALID_RESPONSE";

export class ComfyTransportError extends Error {
  constructor(
    readonly code: FailureCode,
    message: string,
  ) {
    super(message);
    this.name = "ComfyTransportError";
  }
}

function invalid(): never {
  throw new ComfyTransportError(
    "INVALID_RESPONSE",
    "ComfyUI returned unexpected or oversized data.",
  );
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return invalid();
  return value as Record<string, unknown>;
}

function promptId(value: unknown): string {
  const id = object(value).prompt_id;
  if (
    typeof id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      id,
    )
  )
    return invalid();
  return id;
}

function outputQuery(value: unknown, id: string): URLSearchParams | undefined {
  const history = object(value);
  if (Object.keys(history).length === 0) return undefined;
  if (Object.keys(history).length !== 1 || !Object.hasOwn(history, id))
    return invalid();
  const entry = object(history[id]);
  const status = object(entry.status);
  if (status.status_str === "error")
    throw new ComfyTransportError("REJECTED", "ComfyUI execution failed.");
  if (status.status_str !== "success" || status.completed !== true)
    return invalid();
  const outputs = object(entry.outputs);
  if (
    Object.keys(outputs).length !== 1 ||
    !Object.hasOwn(outputs, COMFY_OUTPUT_NODE)
  )
    return invalid();
  const images = object(outputs[COMFY_OUTPUT_NODE]).images;
  if (!Array.isArray(images) || images.length !== 1) return invalid();
  const image = object(images[0]);
  const filename = image.filename;
  if (
    typeof filename !== "string" ||
    filename.length > 128 ||
    !/^framepilot_[0-9]+_\.png$/.test(filename) ||
    image.subfolder !== "" ||
    image.type !== "output"
  )
    return invalid();
  return new URLSearchParams({
    filename,
    subfolder: "",
    type: "output",
  });
}

async function boundedBody(
  response: Response,
  mime: string,
  limit: number,
): Promise<Buffer> {
  const contentType = response.headers.get("content-type") ?? "";
  const length = response.headers.get("content-length");
  if (
    contentType.split(";")[0]?.trim().toLowerCase() !== mime ||
    (length !== null &&
      (!/^\d+$/.test(length) || Number(length) > limit)) ||
    !response.body
  ) {
    await response.body?.cancel();
    return invalid();
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) return invalid();
      chunks.push(value);
    }
    if (total === 0) return invalid();
    return Buffer.concat(chunks, total);
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

async function jsonBody(response: Response): Promise<unknown> {
  const bytes = await boundedBody(response, "application/json", JSON_LIMIT);
  try {
    return JSON.parse(bytes.toString("utf8")) as unknown;
  } catch {
    return invalid();
  }
}

// This is a transport only. The returned bytes must pass trusted PNG
// decoding and dimension validation before any ImageProvider or asset use.
export class ComfyTransport {
  private readonly options: ReturnType<typeof validateComfyOptions>;

  constructor(
    options: ComfyWorkflowOptions,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    this.options = validateComfyOptions(options);
  }

  private async send(
    path: string,
    signal: AbortSignal,
    body?: string,
  ): Promise<Response> {
    signal.throwIfAborted();
    const response = await this.fetcher(this.options.origin + path, {
      method: body === undefined ? "GET" : "POST",
      ...(body === undefined
        ? {}
        : { body, headers: { "content-type": "application/json" } }),
      signal,
      redirect: "error",
      cache: "no-store",
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new ComfyTransportError(
        response.status >= 400 && response.status < 500
          ? "REJECTED"
          : "UNAVAILABLE",
        "ComfyUI request failed. Check the local service and workflow.",
      );
    }
    return response;
  }

  async retrieve(request: ImageRequest): Promise<Buffer> {
    const graph = buildComfyWorkflow(this.options, request);
    const deadline = AbortSignal.timeout(this.options.timeoutMs);
    const signal = request.signal
      ? AbortSignal.any([request.signal, deadline])
      : deadline;

    try {
      const id = promptId(
        await jsonBody(
          await this.send(
            "/prompt",
            signal,
            JSON.stringify({ prompt: graph }),
          ),
        ),
      );
      for (;;) {
        const query = outputQuery(
          await jsonBody(await this.send("/history/" + id, signal)),
          id,
        );
        if (query) {
          const bytes = await boundedBody(
            await this.send("/view?" + query.toString(), signal),
            "image/png",
            IMAGE_LIMIT,
          );
          signal.throwIfAborted();
          return bytes;
        }
        await sleep(POLL_MS, undefined, { signal });
      }
    } catch (error) {
      if (request.signal?.aborted)
        throw new ComfyTransportError("ABORTED", "Image retrieval cancelled.");
      if (deadline.aborted)
        throw new ComfyTransportError("TIMEOUT", "ComfyUI deadline exceeded.");
      if (error instanceof ComfyTransportError) throw error;
      throw new ComfyTransportError(
        "UNAVAILABLE",
        "ComfyUI communication failed. A submitted job may still be running.",
      );
    }
  }
}
