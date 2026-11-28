import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseEnv } from "node:util";

export interface RuntimeConfig {
  databaseUrl?: string;
  ollamaBaseUrl: string;
  ollamaModel: string;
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
  const ollama = url(
    env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434",
    "OLLAMA_BASE_URL",
    ["http:", "https:"],
  );
  if (
    ollama.username ||
    ollama.password ||
    ollama.search ||
    ollama.hash ||
    ollama.pathname !== "/"
  ) {
    throw new ConfigError(
      "OLLAMA_BASE_URL must be a server origin without credentials, path or query.",
    );
  }
  return {
    databaseUrl,
    ollamaBaseUrl: ollama.origin,
    ollamaModel: nonempty(env.OLLAMA_MODEL ?? "qwen3:4b", "OLLAMA_MODEL"),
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
