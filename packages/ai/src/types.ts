import type { z } from "zod";

export type AiErrorCode =
  | "INVALID_REQUEST"
  | "UNAVAILABLE"
  | "MODEL_NOT_FOUND"
  | "HTTP_ERROR"
  | "TIMEOUT"
  | "ABORTED"
  | "INVALID_RESPONSE"
  | "INVALID_JSON"
  | "SCHEMA_INVALID"
  | "GENERATION_FAILED";

export class AiError extends Error {
  readonly code: AiErrorCode;
  readonly status?: number;
  constructor(
    code: AiErrorCode,
    message: string,
    status?: number,
    readonly completionReason?: "length",
    readonly schemaIssues?: string[],
  ) {
    super(message);
    this.code = code;
    this.status = status;
    this.name = "AiError";
  }
}
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}
export interface ModelInfo {
  name: string;
  sizeBytes?: number;
  digest?: string;
}
// Opt-in local qualification evidence, never sent to the model or logged by
// the provider. Includes parsed creative JSON (not reasoning or HTTP data).
export interface StructuredResponseEvidence {
  model: string;
  value: unknown;
  validation:
    | { passed: true }
    | {
        passed: false;
        issues: { path: string[]; code: string; message: string }[];
      };
}
export interface GenerationRequest<T> {
  onStructuredResponse?: (
    evidence: StructuredResponseEvidence,
  ) => void | Promise<void>;
  model?: string;
  messages: readonly ChatMessage[];
  jsonSchema: Record<string, unknown>;
  validator: z.ZodType<T>;
  signal?: AbortSignal;
  timeoutMs?: number;
  maxTokens?: number;
  contextTokens?: number;
  temperature?: number;
  think?: boolean;
  // Explicit lower effort for GPT-5 Gateway authoring; not an Ollama setting.
  gatewayReasoningEffort?: "low" | "minimal";
  keepAlive?: 0 | "2m" | "5m";
  maxAttempts?: 1 | 2;
}
export interface GenerationResult<T> {
  data: T;
  model: string;
  metrics: {
    elapsedMs: number;
    serverTotalMs?: number;
    loadMs?: number;
    promptTokens?: number;
    outputTokens?: number;
    tokensPerSecond?: number;
    attempts: number;
    reasoningRemoved: boolean;
  };
}
export interface AiProvider {
  listModels(signal?: AbortSignal): Promise<ModelInfo[]>;
  generate<T>(request: GenerationRequest<T>): Promise<GenerationResult<T>>;
  unload(model?: string, signal?: AbortSignal): Promise<void>;
}
