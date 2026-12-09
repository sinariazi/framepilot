import { z } from "zod";
import { schemaIssueSummary } from "./ollama.ts";
import {
  reconcileMicroUsage,
  reconcileTimeoutUsage,
} from "./documentary-micro-usage.ts";
import {
  AiError,
  type AiProvider,
  type GenerationRequest,
  type GenerationResult,
  type ModelInfo,
} from "./types.ts";

export const GATEWAY_MODEL = "alibaba/qwen4-35b-a3b";
export const PREMIUM_GATEWAY_MODEL = "openai/gpt-6.2-sol";
export const DEEPSEEK_DIRECTOR_MODEL = "deepseek/deepseek-v3.2-thinking";
export const GPT52_DIRECTOR_MODEL = "openai/gpt-5.2";
export const GPT5_MINI_DIRECTOR_MODEL = "openai/gpt-5-mini";
export const GPT_OSS_DIRECTOR_MODEL = "openai/gpt-oss-120b";

// Rates are conservative local reservation floors, not provider invoices.
// Default routing is explicit for the three models whose direct API access
// was demonstrated without forcing an upstream. No model substitution.
export const advancedDirectorModels = {
  [PREMIUM_GATEWAY_MODEL]: {
    upstream: "openai",
    inputNanoUsd: 2000,
    outputNanoUsd: 10000,
    maxOutputTokens: 16384,
    directorOutputTokens: 8192,
    timeoutMs: 120000,
    jsonMode: false,
    sendReasoning: true,
  },
  [DEEPSEEK_DIRECTOR_MODEL]: {
    upstream: "deepinfra",
    inputNanoUsd: 260,
    outputNanoUsd: 380,
    maxOutputTokens: 8000,
    directorOutputTokens: 8000,
    timeoutMs: 420000,
    jsonMode: true,
    sendReasoning: false,
  },
  [GPT52_DIRECTOR_MODEL]: {
    upstream: "gateway-default",
    inputNanoUsd: 1750,
    outputNanoUsd: 14000,
    maxOutputTokens: 16384,
    directorOutputTokens: 8192,
    timeoutMs: 420000,
    jsonMode: false,
    sendReasoning: true,
  },
  [GPT5_MINI_DIRECTOR_MODEL]: {
    upstream: "gateway-default",
    inputNanoUsd: 250,
    outputNanoUsd: 2000,
    maxOutputTokens: 16384,
    directorOutputTokens: 8192,
    timeoutMs: 420000,
    jsonMode: false,
    sendReasoning: true,
  },
  // Reserve at the higher published provider rates rather than the cheapest
  // advertised OSS route. The lowest output limit of listed routes is 8000.
  [GPT_OSS_DIRECTOR_MODEL]: {
    upstream: "gateway-default",
    inputNanoUsd: 350,
    outputNanoUsd: 750,
    maxOutputTokens: 8000,
    directorOutputTokens: 8000,
    timeoutMs: 420000,
    jsonMode: true,
    sendReasoning: true,
  },
} as const;

export type AdvancedGatewayModel = keyof typeof advancedDirectorModels;
export function isAdvancedGatewayModel(
  model: string,
): model is AdvancedGatewayModel {
  return Object.hasOwn(advancedDirectorModels, model);
}

export function directorGenerationLimits(model: string) {
  const config = isAdvancedGatewayModel(model)
    ? advancedDirectorModels[model]
    : undefined;
  return {
    timeoutMs: config?.timeoutMs ?? 120000,
    maxTokens: config?.directorOutputTokens ?? 4096,
    contextTokens: config ? 16384 : 8192,
    think: config !== undefined,
  };
}
export type GatewayModel = typeof GATEWAY_MODEL | AdvancedGatewayModel;
const ENDPOINT = "https://ai-gateway.vercel.sh/v1/chat/completions";
const UPSTREAM = "alibaba";
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_REQUEST_BYTES = 128 * 1024;
const tokenCount = z.number().int().min(0).max(10_000_000);
const EnvelopeSchema = z.object({
  model: z.string().min(1),
  choices: z
    .array(
      z.object({
        finish_reason: z.string(),
        message: z.object({
          role: z.literal("assistant"),
          content: z.string().nullable(),
          refusal: z.string().nullish(),
          reasoning: z.string().nullish(),
          reasoning_content: z.string().nullish(),
        }),
      }),
    )
    .length(1),
  usage: z
    .object({
      prompt_tokens: tokenCount,
      completion_tokens: tokenCount,
      completion_tokens_details: z
        .object({ reasoning_tokens: tokenCount.optional() })
        .nullish(),
    })
    .nullish(),
});

export interface GatewayRates {
  // Nano-US dollars per token; e.g. $0.48 / million tokens = 480.
  inputNanoUsd: number;
  outputNanoUsd: number;
  verifiedDate: string;
}

export type GatewayUsageEvent =
  | {
      event: "reserved";
      request: number;
      inputTokenAllowance: number;
      outputTokenAllowance: number;
      reservedNanoUsd: number;
    }
  | {
      event: "settled";
      request: number;
      promptTokens: number;
      outputTokens: number;
      reasoningTokens?: number;
      estimatedNanoUsd: number;
    }
  | {
      event: "unknown";
      request: number;
      code: string;
    };

export interface GatewayOptions<M extends GatewayModel = typeof GATEWAY_MODEL> {
  authorized: true;
  apiKey: string;
  model: M;
  premiumAuthorized?: true;
  rates: GatewayRates;
  budgetNanoUsd: number;
  // Only for a caller that has verified the original job and settled history.
  // The original budget is never replaced with an additional allowance.
  retainedUsageJournal?: string;
  // Active modular scheduler only, after validating a fully recorded timeout.
  // The original reservation remains charged; no non-TIMEOUT unknowns are accepted.
  retainedTimeoutUsageJournal?: string;
  // Must synchronously persist reservations before any network call.
  recordUsage: (event: GatewayUsageEvent) => void;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

function integer(value: number, min: number, max: number, label: string) {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    throw new AiError("INVALID_REQUEST", label + " is outside its limit.");
  return value;
}

function validateRates(rates: GatewayRates) {
  integer(rates.inputNanoUsd, 1, 1_000_000, "Input rate");
  integer(rates.outputNanoUsd, 1, 1_000_000, "Output rate");
  const parsed = Date.parse(rates.verifiedDate + "T00:00:00Z");
  const age = Date.now() - parsed;
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(rates.verifiedDate) ||
    !Number.isFinite(age) ||
    new Date(parsed).toISOString().slice(0, 10) !== rates.verifiedDate ||
    age < 0 ||
    age >= 7 * 86400000
  )
    throw new AiError(
      "INVALID_REQUEST",
      "Hosted prices must be explicitly verified within the last seven days.",
    );
}

async function readEnvelope(response: Response): Promise<unknown> {
  if (
    !response.body ||
    Number(response.headers.get("content-length") ?? 0) > MAX_RESPONSE_BYTES
  ) {
    await response.body?.cancel().catch(() => undefined);
    throw new AiError(
      "INVALID_RESPONSE",
      "Empty or oversized gateway response.",
    );
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let body = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      total += chunk.value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new AiError("INVALID_RESPONSE", "Gateway response too large.");
      }
      body += decoder.decode(chunk.value, { stream: true });
    }
    body += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new AiError("INVALID_RESPONSE", "Invalid gateway HTTP JSON.");
  }
}

// Qualification-only adapter. No application retries or model fallback.
// Explicit gateway-default routing permits gateway-side same-model failover.
// Reservations are retained even after successful responses; they are not bills.
export class GatewayProvider<
  M extends GatewayModel = typeof GATEWAY_MODEL,
> implements AiProvider {
  #model: M;
  #upstream: string;
  #apiKey: string;
  #rates: GatewayRates;
  #budget: number;
  #recordUsage: GatewayOptions["recordUsage"];
  #fetch: typeof fetch;
  #timeout: number;
  #reserved = 0;
  #estimated = 0;
  #requests = 0;
  #unknownRequests = 0;
  #blocked = false;
  #active = false;

  constructor(options: GatewayOptions<M>) {
    if (
      options.authorized !== true ||
      (options.model !== GATEWAY_MODEL &&
        !isAdvancedGatewayModel(options.model)) ||
      !options.apiKey ||
      options.apiKey.length > 4096 ||
      /\s/.test(options.apiKey) ||
      typeof options.recordUsage !== "function"
    )
      throw new AiError(
        "INVALID_REQUEST",
        "Hosted inference requires explicit authorization, configured credentials and usage recording.",
      );
    validateRates(options.rates);
    const advanced = isAdvancedGatewayModel(options.model)
      ? advancedDirectorModels[options.model]
      : undefined;
    if (
      (advanced &&
        (options.premiumAuthorized !== true ||
          options.rates.inputNanoUsd < advanced.inputNanoUsd ||
          options.rates.outputNanoUsd < advanced.outputNanoUsd ||
          options.retainedUsageJournal !== undefined ||
          options.retainedTimeoutUsageJournal !== undefined)) ||
      (!advanced && options.premiumAuthorized !== undefined)
    )
      throw new AiError(
        "INVALID_REQUEST",
        "Premium inference requires a separate authorized rate and budget.",
      );
    this.#model = options.model;
    this.#upstream = advanced?.upstream ?? UPSTREAM;
    this.#apiKey = options.apiKey;
    this.#rates = { ...options.rates };
    this.#budget = integer(
      options.budgetNanoUsd,
      1,
      1_000_000_000,
      "Run budget",
    );
    if (options.retainedTimeoutUsageJournal !== undefined) {
      if (options.retainedUsageJournal !== undefined)
        throw new AiError(
          "INVALID_REQUEST",
          "Conflicting retained hosted journals.",
        );
      const prior = reconcileTimeoutUsage(
        options.retainedTimeoutUsageJournal,
        this.#rates,
        this.#budget,
      );
      if (!prior.unknownRequests)
        throw new AiError(
          "INVALID_REQUEST",
          "Recorded timeout evidence required.",
        );
      this.#reserved = prior.reservedNanoUsd;
      this.#estimated = prior.estimatedNanoUsd;
      this.#requests = prior.requests;
      this.#unknownRequests = prior.unknownRequests;
    }
    if (options.retainedUsageJournal !== undefined) {
      const prior = reconcileMicroUsage(
        options.retainedUsageJournal,
        this.#rates,
        this.#budget,
      );
      this.#reserved = prior.reservedNanoUsd;
      this.#estimated = prior.estimatedNanoUsd;
      this.#requests = prior.requests;
    }
    this.#recordUsage = options.recordUsage;
    this.#fetch = options.fetchImpl ?? fetch;
    this.#timeout = integer(options.timeoutMs ?? 120000, 1, 900000, "Timeout");
  }

  summary() {
    return {
      provider: "vercel-ai-gateway",
      upstream: this.#upstream,
      model: this.#model,
      modelRevision: "unpinned-upstream",
      rates: { ...this.#rates },
      budgetNanoUsd: this.#budget,
      reservedNanoUsd: this.#reserved,
      estimatedReportedUsageNanoUsd: this.#estimated,
      requests: this.#requests,
      unknownRequests: this.#unknownRequests,
      blocked: this.#blocked,
    };
  }

  async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    signal?.throwIfAborted();
    // Configured candidate only, not a discovery/entitlement assertion.
    return [{ name: this.#model }];
  }

  async unload(): Promise<void> {
    // No local weights are loaded by this adapter.
  }

  async generate<T>(
    request: GenerationRequest<T>,
  ): Promise<GenerationResult<T>> {
    if (request.signal?.aborted)
      throw new AiError("ABORTED", "Hosted request cancelled.");
    if (this.#blocked || this.#active)
      throw new AiError(
        "INVALID_REQUEST",
        "Hosted run is blocked or another request is active.",
      );
    validateRates(this.#rates);
    if (
      (request.model !== undefined && request.model !== this.#model) ||
      !request.messages.length ||
      request.messages.length > 32 ||
      request.messages.some(
        (message) =>
          !["system", "user", "assistant"].includes(message.role) ||
          typeof message.content !== "string",
      )
    )
      throw new AiError("INVALID_REQUEST", "Invalid hosted model or messages.");
    const advanced = isAdvancedGatewayModel(this.#model)
      ? advancedDirectorModels[this.#model]
      : undefined;
    const maxTokens = integer(
      request.maxTokens ?? 2048,
      1,
      advanced?.maxOutputTokens ?? 16384,
      "Output tokens",
    );
    const timeoutMs = integer(
      request.timeoutMs ?? this.#timeout,
      1,
      900000,
      "Timeout",
    );
    const temperature = request.temperature ?? 0;
    if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2)
      throw new AiError("INVALID_REQUEST", "Invalid hosted temperature.");
    if (request.contextTokens !== undefined)
      integer(request.contextTokens, 2048, 32768, "Context allowance");
    if (
      request.contextTokens !== undefined &&
      request.contextTokens <= maxTokens
    )
      throw new AiError("INVALID_REQUEST", "Context must exceed output limit.");

    // Chat Completions extensions documented by Vercel. Actual model support
    // for the structured schema and reasoning controls requires live evidence.
    const jsonMode = advanced?.jsonMode === true;
    const body = JSON.stringify({
      model: this.#model,
      messages: jsonMode
        ? [
            {
              role: "system",
              content:
                "Return only a JSON object matching this schema: " +
                JSON.stringify(request.jsonSchema),
            },
            ...request.messages,
          ]
        : request.messages,
      stream: false,
      n: 1,
      max_tokens: maxTokens,
      ...(advanced ? {} : { temperature }),
      ...(advanced?.sendReasoning === false
        ? {}
        : {
            reasoning: { effort: request.think === true ? "medium" : "none" },
          }),
      response_format: jsonMode
        ? { type: "json_object" }
        : {
            type: "json_schema",
            json_schema: {
              name: "framepilot_output",
              strict: true,
              schema: request.jsonSchema,
            },
          },
      ...(this.#upstream === "gateway-default"
        ? {}
        : { providerOptions: { gateway: { only: [this.#upstream] } } }),
    });
    const bytes = Buffer.byteLength(body, "utf8");
    if (bytes > MAX_REQUEST_BYTES)
      throw new AiError(
        "INVALID_REQUEST",
        "Hosted request exceeds size limit.",
      );
    // Conservative local estimate, not a tokenizer or provider hard cap.
    const inputTokenAllowance = Math.max(32768, bytes + 4096);
    const reservedNanoUsd =
      inputTokenAllowance * this.#rates.inputNanoUsd +
      maxTokens * this.#rates.outputNanoUsd;
    if (this.#reserved + reservedNanoUsd > this.#budget)
      throw new AiError(
        "INVALID_REQUEST",
        "Hosted spending reservation would exceed the authorized run budget.",
      );
    this.#active = true;
    const id = this.#requests + 1;
    let reserved = false;
    let settled = false;
    const start = performance.now();
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = request.signal
      ? AbortSignal.any([request.signal, timeout])
      : timeout;
    try {
      this.#recordUsage({
        event: "reserved",
        request: id,
        inputTokenAllowance,
        outputTokenAllowance: maxTokens,
        reservedNanoUsd,
      });
      this.#reserved += reservedNanoUsd;
      this.#requests = id;
      reserved = true;
      if (signal.aborted)
        throw new AiError("ABORTED", "Hosted request cancelled.");
      const response = await this.#fetch(ENDPOINT, {
        method: "POST",
        headers: {
          authorization: "Bearer " + this.#apiKey,
          "content-type": "application/json",
        },
        redirect: "error",
        signal,
        body,
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw new AiError(
          response.status === 404 ? "MODEL_NOT_FOUND" : "HTTP_ERROR",
          "Gateway returned HTTP " + response.status + ".",
          response.status,
        );
      }
      const parsed = EnvelopeSchema.safeParse(await readEnvelope(response));
      if (signal.aborted)
        throw new AiError("ABORTED", "Hosted request cancelled.");
      if (!parsed.success)
        throw new AiError(
          "INVALID_RESPONSE",
          "Invalid gateway response shape.",
        );
      const output = parsed.data;
      if (output.model !== this.#model)
        throw new AiError(
          "INVALID_RESPONSE",
          "Gateway model identity changed.",
        );
      const usage = output.usage;
      if (!usage)
        throw new AiError(
          "INVALID_RESPONSE",
          "Gateway usage was not reported.",
        );
      const reasoning = usage.completion_tokens_details?.reasoning_tokens;
      const estimatedNanoUsd =
        usage.prompt_tokens * this.#rates.inputNanoUsd +
        usage.completion_tokens * this.#rates.outputNanoUsd;
      this.#recordUsage({
        event: "settled",
        request: id,
        promptTokens: usage.prompt_tokens,
        outputTokens: usage.completion_tokens,
        reasoningTokens: reasoning,
        estimatedNanoUsd,
      });
      this.#estimated += estimatedNanoUsd;
      settled = true;
      if (
        usage.prompt_tokens > inputTokenAllowance ||
        usage.completion_tokens > maxTokens ||
        (reasoning !== undefined && reasoning > usage.completion_tokens)
      ) {
        this.#blocked = true;
        throw new AiError(
          "INVALID_RESPONSE",
          "Reported usage exceeded the reserved allowance.",
        );
      }
      const choice = output.choices[0]!;
      if (choice.finish_reason !== "stop" || choice.message.refusal)
        throw new AiError(
          "GENERATION_FAILED",
          "Gateway generation did not finish normally.",
          undefined,
          choice.finish_reason === "length" ? "length" : undefined,
        );
      let value: unknown;
      try {
        value = JSON.parse(choice.message.content ?? "");
      } catch {
        throw new AiError("INVALID_JSON", "Gateway did not return valid JSON.");
      }
      const validated = request.validator.safeParse(value);
      if (!validated.success)
        throw new AiError(
          "SCHEMA_INVALID",
          "Gateway JSON failed domain validation: " +
            schemaIssueSummary(validated.error),
          undefined,
          undefined,
          schemaIssueSummary(validated.error).split("; "),
        );
      return {
        data: validated.data,
        model: output.model,
        metrics: {
          elapsedMs: Math.round(performance.now() - start),
          promptTokens: usage.prompt_tokens,
          outputTokens: usage.completion_tokens,
          attempts: 1,
          reasoningRemoved: Boolean(
            choice.message.reasoning || choice.message.reasoning_content,
          ),
        },
      };
    } catch (error) {
      const failure = request.signal?.aborted
        ? new AiError("ABORTED", "Hosted request cancelled.")
        : timeout.aborted
          ? new AiError("TIMEOUT", "Hosted request timed out; billing unknown.")
          : error instanceof AiError
            ? error
            : new AiError(
                "UNAVAILABLE",
                "Hosted request or usage recording failed.",
              );
      // An unknown outcome is not free and is never automatically retried.
      if (!settled) {
        this.#blocked = true;
        if (reserved) {
          this.#unknownRequests++;
          this.#recordUsage({
            event: "unknown",
            request: id,
            code: failure.code,
          });
        }
      }
      throw failure;
    } finally {
      this.#active = false;
    }
  }
}
