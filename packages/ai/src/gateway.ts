import { z } from "zod";
import {
  GPT5_DIRECTOR_MODEL,
  GPT52_DIRECTOR_MODEL,
  GPT5_MINI_DIRECTOR_MODEL,
  GPT_OSS_DIRECTOR_MODEL,
  HOSTED_MODEL_CATALOG,
  isApprovedHostedModel,
  LEGACY_HOSTED_GENERATION_IDENTITY,
  LEGACY_HOSTED_RUN_BUDGET_NANO_USD,
  MAX_HOSTED_RUN_BUDGET_NANO_USD,
  type ApprovedHostedModel,
} from "@framepilot/schemas";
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

export {
  GPT5_DIRECTOR_MODEL,
  GPT52_DIRECTOR_MODEL,
  GPT5_MINI_DIRECTOR_MODEL,
  GPT_OSS_DIRECTOR_MODEL,
};
export const GATEWAY_MODEL = LEGACY_HOSTED_GENERATION_IDENTITY.model;
export const PREMIUM_GATEWAY_MODEL = "openai/gpt-6.2-sol";
export const DEEPSEEK_DIRECTOR_MODEL = "deepseek/deepseek-v3.2-thinking";

// Historical director decisions and receipts were scoped to these original
// model configurations. Only the active catalog may create a transport.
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
  ...HOSTED_MODEL_CATALOG,
} as const;

export type AdvancedGatewayModel = keyof typeof advancedDirectorModels;
export function isAdvancedGatewayModel(
  model: string,
): model is AdvancedGatewayModel {
  return Object.hasOwn(advancedDirectorModels, model);
}

export function hostedOutputLimit(
  model: string | undefined,
  requested: number,
) {
  return model !== undefined && isApprovedHostedModel(model)
    ? Math.min(requested, HOSTED_MODEL_CATALOG[model].maxOutputTokens)
    : requested;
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
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_REQUEST_BYTES = 128 * 1024;
export const GATEWAY_MIN_INPUT_TOKEN_ALLOWANCE = 32768;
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

// A proven local refusal before reservation, usage recording or transport.
// Keep the existing public AiError code for other callers.
export class GatewayReservationError extends AiError {
  constructor(
    readonly requiredNanoUsd: number,
    readonly remainingNanoUsd: number,
  ) {
    super(
      "INVALID_REQUEST",
      "Hosted spending reservation would exceed the authorized run budget.",
    );
  }
}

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

export interface GatewayOptions<M extends GatewayModel = ApprovedHostedModel> {
  authorized: true;
  apiKey: string;
  model: M;
  purpose?: "director";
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

export function validateGatewayRates(rates: GatewayRates) {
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

// OpenAI's strict format requires closed objects with every field listed as
// required. For application schemas outside that subset, send the complete
// schema with JSON mode and apply the same local validator to the response.
function supportsStrictOutput(schema: Record<string, unknown>) {
  function supported(node: unknown): boolean {
    if (!node || typeof node !== "object" || Array.isArray(node)) return false;
    const shape = node as Record<string, unknown>;
    if (
      [
        "oneOf",
        "allOf",
        "not",
        "if",
        "then",
        "else",
        "prefixItems",
        "patternProperties",
        "unevaluatedProperties",
      ].some((key) => Object.hasOwn(shape, key))
    )
      return false;
    const properties = Object.entries(shape.properties ?? {});
    if (
      (shape.type === "object" || shape.properties !== undefined) &&
      (shape.additionalProperties !== false ||
        !properties.every(
          ([key]) =>
            Array.isArray(shape.required) && shape.required.includes(key),
        ))
    )
      return false;
    return (
      properties.every(([, value]) => supported(value)) &&
      Object.values(shape.$defs ?? {}).every(supported) &&
      (shape.items === undefined || supported(shape.items)) &&
      (shape.anyOf === undefined ||
        (Array.isArray(shape.anyOf) && shape.anyOf.every(supported)))
    );
  }
  return schema.type === "object" && !schema.anyOf && supported(schema);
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
  M extends GatewayModel = ApprovedHostedModel,
> implements AiProvider {
  #model: M;
  #config: (typeof HOSTED_MODEL_CATALOG)[ApprovedHostedModel];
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
    if (!isApprovedHostedModel(options.model))
      throw new AiError("INVALID_REQUEST", "Select an approved hosted model.");
    if (
      options.authorized !== true ||
      !options.apiKey ||
      options.apiKey.length > 4096 ||
      /\s/.test(options.apiKey) ||
      typeof options.recordUsage !== "function"
    )
      throw new AiError(
        "INVALID_REQUEST",
        "Hosted inference requires explicit authorization, configured credentials and usage recording.",
      );
    validateGatewayRates(options.rates);
    const config = HOSTED_MODEL_CATALOG[options.model];
    if (
      options.rates.inputNanoUsd < config.inputNanoUsd ||
      options.rates.outputNanoUsd < config.outputNanoUsd
    )
      throw new AiError(
        "INVALID_REQUEST",
        "Hosted rates must cover the selected model's reservation floors.",
      );
    if (
      options.purpose === "director"
        ? options.premiumAuthorized !== true ||
          options.retainedUsageJournal !== undefined ||
          options.retainedTimeoutUsageJournal !== undefined
        : options.purpose !== undefined ||
          options.premiumAuthorized !== undefined
    )
      throw new AiError(
        "INVALID_REQUEST",
        "Premium inference requires a separate authorized rate and budget.",
      );
    this.#model = options.model;
    this.#config = config;
    this.#apiKey = options.apiKey;
    this.#rates = { ...options.rates };
    this.#budget = integer(
      options.budgetNanoUsd,
      1,
      options.purpose === "director"
        ? LEGACY_HOSTED_RUN_BUDGET_NANO_USD
        : MAX_HOSTED_RUN_BUDGET_NANO_USD,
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
    this.#timeout = integer(
      options.timeoutMs ?? config.timeoutMs,
      1,
      900000,
      "Timeout",
    );
  }

  // Lower bound only: the actual serialized body may reserve more input.
  // This inspection never reserves, refunds or authorizes a request.
  canFundMinimumRequests(maxTokens: number, count: number) {
    integer(maxTokens, 1, this.#config.maxOutputTokens, "Output tokens");
    integer(count, 1, 8, "Director request count");
    const minimum =
      GATEWAY_MIN_INPUT_TOKEN_ALLOWANCE * this.#rates.inputNanoUsd +
      maxTokens * this.#rates.outputNanoUsd;
    return this.#reserved + minimum * count <= this.#budget;
  }

  summary() {
    return {
      provider: "vercel-ai-gateway",
      upstream: this.#config.upstream,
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
    validateGatewayRates(this.#rates);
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
    const maxTokens = integer(
      request.maxTokens ?? 2048,
      1,
      this.#config.maxOutputTokens,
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
    const jsonMode =
      this.#config.jsonMode || !supportsStrictOutput(request.jsonSchema);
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
      ...(!this.#config.sendReasoning
        ? {}
        : {
            reasoning: {
              effort:
                this.#model === GPT5_DIRECTOR_MODEL
                  ? (request.gatewayReasoningEffort ??
                    (request.think === true ? "medium" : "minimal"))
                  : request.think === true
                    ? "medium"
                    : "none",
            },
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
    });
    const bytes = Buffer.byteLength(body, "utf8");
    if (bytes > MAX_REQUEST_BYTES)
      throw new AiError(
        "INVALID_REQUEST",
        "Hosted request exceeds size limit.",
      );
    // Conservative local estimate, not a tokenizer or provider hard cap.
    const inputTokenAllowance = Math.max(
      GATEWAY_MIN_INPUT_TOKEN_ALLOWANCE,
      bytes + 4096,
    );
    const reservedNanoUsd =
      inputTokenAllowance * this.#rates.inputNanoUsd +
      maxTokens * this.#rates.outputNanoUsd;
    if (this.#reserved + reservedNanoUsd > this.#budget)
      throw new GatewayReservationError(
        reservedNanoUsd,
        this.#budget - this.#reserved,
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
          choice.finish_reason === "length" && !choice.message.refusal
            ? "length"
            : undefined,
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
