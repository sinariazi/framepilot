import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseEnv } from "node:util";

export interface RuntimeConfig {
  databaseUrl?: string;
  ollamaBaseUrl: string;
  ollamaModel: string;
  ollamaAccess: OllamaAccessPolicy;
  ollamaScope: "loopback" | "host-bridge" | "remote";
  dataDir: string;
  ffmpegPath: string;
  ffprobePath: string;
  inferenceConcurrency: number;
  renderConcurrency: number;
  diagnosticTimeoutMs: number;
  inferenceTimeoutMs: number;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export function findWorkspaceRoot(start = process.cwd()): string {
  let current = resolve(start);
  for (;;) {
    if (existsSync(resolve(current, "pnpm-workspace.yaml"))) return current;
    const parent = dirname(current);
    if (parent === current) return resolve(start);
    current = parent;
  }
}

function integer(
  env: Record<string, string | undefined>,
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = env[key] ?? String(fallback);
  const n = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n) || n < min || n > max) {
    throw new ConfigError(
      `${key} must be an integer between ${min} and ${max}.`,
    );
  }
  return n;
}

function url(value: string, key: string, protocols: string[]): URL {
  try {
    const parsed = new URL(value);
    if (!protocols.includes(parsed.protocol) || !parsed.hostname) throw Error();
    return parsed;
  } catch {
    throw new ConfigError(
      `${key} must be a valid ${protocols.join(" or ")} URL.`,
    );
  }
}

function nonempty(value: string, key: string): string {
  if (!value.trim()) throw new ConfigError(`${key} must not be empty.`);
  return value.trim();
}

export interface OllamaAccessPolicy {
  allowRemote?: boolean;
  allowHostBridge?: boolean;
}

function flag(env: Record<string, string | undefined>, key: string): boolean {
  const value = env[key] ?? "0";
  if (value !== "0" && value !== "1")
    throw new ConfigError(key + " must be 0 or 1.");
  return value === "1";
}

// Validate the configured destination, not the behavior of its server.
export function validateOllamaOrigin(
  value: string,
  policy: OllamaAccessPolicy = {},
): {
  origin: string;
  scope: RuntimeConfig["ollamaScope"];
} {
  const endpoint = url(value, "OLLAMA_BASE_URL", ["http:", "https:"]);
  if (
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    endpoint.pathname !== "/"
  )
    throw new ConfigError(
      "OLLAMA_BASE_URL must be a server origin without credentials, path or query.",
    );
  const host = endpoint.hostname;
  if (["localhost", "127.0.0.1", "[::1]"].includes(host))
    return { origin: endpoint.origin, scope: "loopback" };
  if (host === "host.docker.internal" && policy.allowHostBridge === true)
    return { origin: endpoint.origin, scope: "host-bridge" };
  if (policy.allowRemote !== true)
    throw new ConfigError(
      "Remote Ollama requires FRAMEPILOT_ALLOW_REMOTE_OLLAMA=1.",
    );
  if (endpoint.protocol !== "https:")
    throw new ConfigError("Remote Ollama requires HTTPS.");
  return { origin: endpoint.origin, scope: "remote" };
}

export function validateOllamaModel(
  value: string,
  policy: OllamaAccessPolicy = {},
): string {
  if (!value.trim() || value.length > 200 || /\s/.test(value))
    throw new ConfigError("Select a valid Ollama model name.");
  // Model aliases and upstream forwarding cannot be inferred from a name.
  if (
    /(?:-cloud(?::[^/]+)?|:cloud)$/i.test(value) &&
    policy.allowRemote !== true
  )
    throw new ConfigError(
      "Cloud model selection requires FRAMEPILOT_ALLOW_REMOTE_OLLAMA=1.",
    );
  return value;
}

export function parseRuntimeConfig(
  env: Record<string, string | undefined>,
  root: string,
): RuntimeConfig {
  const databaseUrl = env.DATABASE_URL || undefined;
  if (databaseUrl) {
    const db = url(databaseUrl, "DATABASE_URL", ["postgres:", "postgresql:"]);
    if (
      !db.username ||
      !db.password ||
      db.password === "replace_with_random_password" ||
      db.pathname.length <= 1
    ) {
      throw new ConfigError(
        "DATABASE_URL must include a database, user and non-placeholder password.",
      );
    }
  }
  const ollamaAccess = {
    allowRemote: flag(env, "FRAMEPILOT_ALLOW_REMOTE_OLLAMA"),
    allowHostBridge: flag(env, "FRAMEPILOT_ALLOW_HOST_OLLAMA"),
  };
  const ollama = validateOllamaOrigin(
    env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434",
    ollamaAccess,
  );
  const ollamaModel = validateOllamaModel(
    env.OLLAMA_MODEL ?? "gemma4:12b",
    ollamaAccess,
  );
  return {
    databaseUrl,
    ollamaBaseUrl: ollama.origin,
    ollamaScope: ollama.scope,
    ollamaAccess,
    ollamaModel,
    dataDir: resolve(
      root,
      nonempty(env.FRAMEPILOT_DATA_DIR ?? "data", "FRAMEPILOT_DATA_DIR"),
    ),
    ffmpegPath: nonempty(env.FFMPEG_PATH ?? "ffmpeg", "FFMPEG_PATH"),
    ffprobePath: nonempty(env.FFPROBE_PATH ?? "ffprobe", "FFPROBE_PATH"),
    inferenceConcurrency: integer(
      env,
      "FRAMEPILOT_INFERENCE_CONCURRENCY",
      1,
      1,
      8,
    ),
    renderConcurrency: integer(env, "FRAMEPILOT_RENDER_CONCURRENCY", 1, 1, 8),
    inferenceTimeoutMs: integer(
      env,
      "FRAMEPILOT_INFERENCE_TIMEOUT_MS",
      120000,
      1000,
      900000,
    ),
    diagnosticTimeoutMs: integer(
      env,
      "FRAMEPILOT_DIAGNOSTIC_TIMEOUT_MS",
      5000,
      500,
      30000,
    ),
  };
}

export function loadRuntimeConfig(): RuntimeConfig {
  const root = findWorkspaceRoot();
  const file = resolve(root, ".env");
  let local: Record<string, string | undefined> = {};
  if (existsSync(file)) {
    try {
      local = parseEnv(readFileSync(file, "utf8"));
    } catch {
      throw new ConfigError(
        "Unable to read the workspace .env file. Check its syntax and permissions.",
      );
    }
  }
  return parseRuntimeConfig({ ...local, ...process.env }, root);
}
