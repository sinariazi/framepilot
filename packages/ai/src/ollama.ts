import { z } from "zod";
import { APPROVED_LOCAL_MODEL } from "@framepilot/schemas";
import {
  ConfigError,
  validateOllamaOrigin,
  validateOllamaModel,
  type OllamaAccessPolicy,
} from "@framepilot/runtime";
import {
  AiError,
  type AiProvider,
  type GenerationRequest,
  type GenerationResult,
  type ModelInfo,
} from "./types.ts";

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const positive = z.number().finite().nonnegative();
const chatEnvelope = z.object({
  model: z.string().min(1),
  done: z.boolean(),
  done_reason: z.string().optional(),
  message: z.object({
    role: z.literal("assistant"),
    content: z.string(),
    thinking: z.string().optional(),
  }),
  total_duration: positive.optional(),
  load_duration: positive.optional(),
  prompt_eval_count: positive.int().optional(),
  eval_count: positive.int().optional(),
  eval_duration: positive.optional(),
});
const tagsEnvelope = z.object({
  models: z
    .array(
      z.object({
        name: z.string().min(1),
        size: positive.int().optional(),
        digest: z.string().optional(),
      }),
    )
    .max(1000),
});

export interface OllamaOptions {
  baseUrl: string;
  model: string;
  timeoutMs?: number;
  discoveryTimeoutMs?: number;
  fetchImpl?: typeof fetch;
  access?: OllamaAccessPolicy;
}

function integer(
  value: number,
  min: number,
  max: number,
  label: string,
): number {
  if (!Number.isInteger(value) || value < min || value > max)
    throw new AiError(
      "INVALID_REQUEST",
      label + " is outside the supported range.",
    );
  return value;
}
function modelName(value: string, policy: OllamaAccessPolicy): string {
  try {
    return validateOllamaModel(value, policy);
  } catch (error) {
    throw new AiError(
      "INVALID_REQUEST",
      error instanceof ConfigError ? error.message : "Invalid Ollama model.",
    );
  }
}

export function parseStructuredContent(content: string): {
  value: unknown;
  reasoningRemoved: boolean;
} {
  const text = content.trim();
  try {
    return { value: JSON.parse(text), reasoningRemoved: false };
  } catch {
    // Some models place legacy reasoning in the content rather than message.thinking.
  }
  let candidate = text;
  let reasoningRemoved = false;
  const closing = candidate.indexOf("</think>");
  if (
    closing !== -1 &&
    (candidate.startsWith("<think>") ||
      (!candidate.startsWith("{") && !candidate.startsWith("[")))
  ) {
    candidate = candidate.slice(closing + "</think>".length).trim();
    reasoningRemoved = true;
  }
  const fenced = /^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i.exec(
    candidate,
  );
  if (fenced) candidate = fenced[1]!;
  try {
    return { value: JSON.parse(candidate), reasoningRemoved };
  } catch {
    throw new AiError(
      "INVALID_JSON",
      "The local model did not return a complete JSON value.",
    );
  }
}

async function readJson(response: Response): Promise<unknown> {
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > MAX_RESPONSE_BYTES || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new AiError(
      "INVALID_RESPONSE",
      "Ollama returned an empty or oversized response.",
    );
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new AiError(
          "INVALID_RESPONSE",
          "Ollama response exceeded the size limit.",
        );
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new AiError(
      "INVALID_RESPONSE",
      "Ollama returned an invalid HTTP JSON response.",
    );
  }
}

// Report only fixed schema field names, bounded array indices and issue codes.
// Never echo received values, arbitrary keys or Zod messages into a repair.
const diagnosticFields = new Set([
  "captions",
  "captionId",
  "choices",
  "progression",
  "verdict",
  "reason",
  "scenes",
  "segments",
  "schemaVersion",
  "id",
  "type",
  "props",
  "title",
  "thesis",
  "terminology",
  "sections",
  "objective",
  "heading",
  "narration",
  "language",
  "objectVersion",
  "layout",
  "nodes",
  "groups",
  "edges",
  "kind",
  "label",
  "groupId",
  "parentId",
  "from",
  "to",
  "animation",
  "headline",
  "subheadline",
  "character",
  "pose",
  "emotion",
  "action",
  "presentation",
  "points",
  "xLabel",
  "yLabel",
  "values",
  "labels",
  "provenance",
  "left",
  "right",
  "steps",
  "detail",
  "symbol",
  "mode",
  "text",
  "attribution",
  "source",
  "cacheExample",
  "sceneId",
  "recordLabel",
  "serviceRole",
  "position",
  "request",
  "lookupMiss",
  "databaseResult",
  "fill",
  "response",
  "repeatRequest",
  "hitResponse",
]);

export function schemaIssueSummary(error: z.ZodError): string {
  const summaries = error.issues.slice(0, 5).map((issue) => {
    const path = issue.path
      .slice(0, 8)
      .map((part) =>
        typeof part === "number" && Number.isInteger(part) && part >= 0
          ? String(Math.min(part, 999))
          : typeof part === "string" && diagnosticFields.has(part)
            ? part
            : "?",
      )
      .join(".");
    return (path || "root") + " (" + issue.code + ")";
  });
  return summaries.join("; ");
}

export class OllamaProvider implements AiProvider {
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly discoveryTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly access: OllamaAccessPolicy;

  constructor(options: OllamaOptions) {
    this.access = {
      allowRemote: options.access?.allowRemote === true,
      allowHostBridge: options.access?.allowHostBridge === true,
    };
    try {
      this.baseUrl = validateOllamaOrigin(options.baseUrl, this.access).origin;
    } catch (error) {
      throw new AiError(
        "INVALID_REQUEST",
        error instanceof ConfigError ? error.message : "Invalid Ollama origin.",
      );
    }
    this.model = modelName(options.model, this.access);
    this.timeoutMs = integer(
      options.timeoutMs ?? 120000,
      1,
      900000,
      "Inference timeout",
    );
    this.discoveryTimeoutMs = integer(
      options.discoveryTimeoutMs ?? 5000,
      1,
      30000,
      "Discovery timeout",
    );
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async request(
    path: "/api/tags" | "/api/ps" | "/api/chat" | "/api/generate",
    body: object | undefined,
    timeoutMs: number,
    caller?: AbortSignal,
  ): Promise<unknown> {
    if (caller?.aborted)
      throw new AiError("ABORTED", "Ollama request cancelled.");
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;
    try {
      const response = await this.fetchImpl(this.baseUrl + path, {
        method: body ? "POST" : "GET",
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        redirect: "error",
        signal,
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        if (
          response.status === 404 &&
          (path === "/api/chat" || path === "/api/generate")
        )
          throw new AiError(
            "MODEL_NOT_FOUND",
            "Selected model not found or endpoint unsupported. Check ollama list and the installed server version.",
            404,
          );
        throw new AiError(
          "HTTP_ERROR",
          "Ollama returned HTTP " + response.status + ".",
          response.status,
        );
      }
      const result = await readJson(response);
      if (signal.aborted) throw new Error("Cancelled");
      return result;
    } catch (error) {
      if (caller?.aborted)
        throw new AiError("ABORTED", "Ollama request cancelled.");
      if (timeout.aborted)
        throw new AiError(
          "TIMEOUT",
          "Ollama request timed out. Reduce the prompt or increase the inference timeout.",
        );
      if (error instanceof AiError) throw error;
      throw new AiError(
        "UNAVAILABLE",
        "Cannot reach Ollama. Check the local service and configured URL.",
      );
    }
  }

  async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    const result = tagsEnvelope.safeParse(
      await this.request(
        "/api/tags",
        undefined,
        this.discoveryTimeoutMs,
        signal,
      ),
    );
    if (!result.success)
      throw new AiError(
        "INVALID_RESPONSE",
        "Ollama returned an invalid model list.",
      );
    return result.data.models.map((model) => ({
      name: model.name,
      sizeBytes: model.size,
      digest: model.digest,
    }));
  }

  async listRunningModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    const result = tagsEnvelope.safeParse(
      await this.request("/api/ps", undefined, this.discoveryTimeoutMs, signal),
    );
    if (!result.success)
      throw new AiError(
        "INVALID_RESPONSE",
        "Ollama returned an invalid running model list.",
      );
    return result.data.models.map((model) => ({
      name: model.name,
      sizeBytes: model.size,
      digest: model.digest,
    }));
  }

  // Never unload unrelated models. Ollama may append the default :latest tag.
  async releaseIfRunning(
    signal?: AbortSignal,
  ): Promise<"not-loaded" | "released" | "unconfirmed"> {
    const canonical = (name: string) => {
      const last = name.slice(name.lastIndexOf("/") + 1);
      return last.includes(":") ? name : name + ":latest";
    };
    const matches = (model: ModelInfo) =>
      canonical(model.name) === canonical(this.model);
    const running = (await this.listRunningModels(signal)).find(matches);
    if (!running) return "not-loaded";
    await this.unload(running.name, signal);
    return (await this.listRunningModels(signal)).some(matches)
      ? "unconfirmed"
      : "released";
  }

  async generate<T>(
    request: GenerationRequest<T>,
  ): Promise<GenerationResult<T>> {
    const model = modelName(request.model ?? this.model, this.access);
    if (model !== APPROVED_LOCAL_MODEL || this.model !== APPROVED_LOCAL_MODEL)
      throw new AiError("INVALID_REQUEST", "Select the approved Ollama model.");
    const timeout = integer(
      request.timeoutMs ?? this.timeoutMs,
      1,
      900000,
      "Inference timeout",
    );
    const maxTokens = integer(
      request.maxTokens ?? 2048,
      1,
      16384,
      "Token limit",
    );
    const contextTokens =
      request.contextTokens === undefined
        ? undefined
        : integer(request.contextTokens, 2048, 32768, "Context token limit");
    if (contextTokens !== undefined && contextTokens <= maxTokens)
      throw new AiError(
        "INVALID_REQUEST",
        "Context token limit must exceed the generation token limit.",
      );
    const attempts = integer(request.maxAttempts ?? 1, 1, 2, "Attempt limit");
    const temperature = request.temperature ?? 0;
    if (
      !Number.isFinite(temperature) ||
      temperature < 0 ||
      temperature > 2 ||
      !request.messages.length ||
      request.messages.length > 32 ||
      request.messages.some(
        (message) =>
          !["system", "user", "assistant"].includes(message.role) ||
          typeof message.content !== "string",
      ) ||
      request.messages.reduce(
        (sum, message) => sum + message.content.length,
        0,
      ) > 100000
    )
      throw new AiError(
        "INVALID_REQUEST",
        "Invalid chat messages or temperature.",
      );
    const body = {
      model,
      messages: request.messages,
      format: request.jsonSchema,
      stream: false,
      think: request.think ?? false,
      keep_alive: request.keepAlive ?? 0,
      options: {
        temperature,
        num_predict: maxTokens,
        ...(contextTokens === undefined ? {} : { num_ctx: contextTokens }),
      },
    };
    const started = performance.now();
    for (let attempt = 1; attempt <= attempts; attempt++) {
      let raw: unknown;
      try {
        // Retry only explicit 429/503 responses; never retry unknown completed inference or cancellation.
        raw = await this.request("/api/chat", body, timeout, request.signal);
      } catch (error) {
        if (
          attempt < attempts &&
          error instanceof AiError &&
          (error.status === 429 || error.status === 503)
        )
          continue;
        throw error;
      }
      const envelope = chatEnvelope.safeParse(raw);
      if (!envelope.success)
        throw new AiError(
          "INVALID_RESPONSE",
          "Ollama returned an invalid chat response.",
        );
      const output = envelope.data;
      if (output.model !== model)
        throw new AiError("INVALID_RESPONSE", "Ollama model identity changed.");
      if (
        !output.done ||
        (output.done_reason !== undefined && output.done_reason !== "stop")
      )
        throw new AiError(
          "GENERATION_FAILED",
          output.done && output.done_reason === "length"
            ? "Ollama reached the generation length limit (output tokens: " +
                (output.eval_count ?? "unreported") +
                ", prompt tokens: " +
                (output.prompt_eval_count ?? "unreported") +
                ")."
            : "Ollama did not complete generation normally. Check the token budget and model.",
          undefined,
          output.done && output.done_reason === "length" ? "length" : undefined,
        );
      const { value, reasoningRemoved } = parseStructuredContent(
        output.message.content,
      );
      // Capture the raw parsed creative value only in explicit diagnostic
      // callers. Snapshot before transforms; no rejected data becomes a
      // successful generation, and ordinary calls retain no such evidence.
      const evidenceValue = request.onStructuredResponse
        ? structuredClone(value)
        : undefined;
      const validated = request.validator.safeParse(value);
      if (request.onStructuredResponse) {
        await request.onStructuredResponse({
          model: output.model,
          value: evidenceValue,
          validation: validated.success
            ? { passed: true }
            : {
                passed: false,
                issues: validated.error.issues.map((issue) => ({
                  path: issue.path.map(String),
                  code: issue.code,
                  message: issue.message,
                })),
              },
        });
        if (request.signal?.aborted)
          throw new AiError("ABORTED", "Generation cancelled.");
      }
      if (!validated.success)
        throw new AiError(
          "SCHEMA_INVALID",
          "Model JSON failed domain validation (" +
            validated.error.issues.length +
            " issue(s)). Check " +
            schemaIssueSummary(validated.error) +
            ".",
          undefined,
          undefined,
          schemaIssueSummary(validated.error).split("; "),
        );
      return {
        data: validated.data,
        model: output.model,
        metrics: {
          elapsedMs: Math.round(performance.now() - started),
          serverTotalMs:
            output.total_duration === undefined
              ? undefined
              : output.total_duration / 1e6,
          loadMs:
            output.load_duration === undefined
              ? undefined
              : output.load_duration / 1e6,
          promptTokens: output.prompt_eval_count,
          outputTokens: output.eval_count,
          tokensPerSecond:
            output.eval_duration && output.eval_count !== undefined
              ? (output.eval_count * 1e9) / output.eval_duration
              : undefined,
          attempts: attempt,
          reasoningRemoved:
            reasoningRemoved || Boolean(output.message.thinking),
        },
      };
    }
    throw new AiError("GENERATION_FAILED", "Ollama attempt limit reached.");
  }

  async unload(model = this.model, signal?: AbortSignal): Promise<void> {
    const result = await this.request(
      "/api/generate",
      {
        model: modelName(model, this.access),
        prompt: "",
        stream: false,
        keep_alive: 0,
      },
      this.timeoutMs,
      signal,
    );
    if (
      !z
        .object({ done: z.literal(true), done_reason: z.literal("unload") })
        .safeParse(result).success
    )
      throw new AiError(
        "INVALID_RESPONSE",
        "Ollama did not confirm model unloading.",
      );
  }
}
