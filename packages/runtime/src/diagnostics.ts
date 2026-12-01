import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, statfs } from "node:fs/promises";
import { mediaReadiness } from "./media-readiness.ts";
import { freemem, totalmem } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { ConfigError, loadRuntimeConfig } from "./config.ts";
import type { RuntimeConfig } from "./config.ts";
import type { HealthCheck, HealthReport } from "./types.ts";

const exec = promisify(execFile);
const gib = (bytes: number) => (bytes / 1024 ** 3).toFixed(1);
export const MIN_RENDER_FREE_BYTES = 1024 ** 3;

export function storageCapacityCheck(freeBytes: number): HealthCheck {
  if (!Number.isFinite(freeBytes) || freeBytes < 0)
    throw new Error("Invalid storage capacity.");
  const low = freeBytes < MIN_RENDER_FREE_BYTES;
  return {
    id: "storage",
    label: "Local storage",
    status: low ? "warning" : "ok",
    detail: low
      ? `${gib(freeBytes)} GiB free; data directory is writable, but free space is below the 1 GiB render minimum.`
      : `${gib(freeBytes)} GiB free; data directory is writable.`,
  };
}

export async function safeCheck(
  id: string,
  label: string,
  failure: string,
  probe: () => Promise<string>,
): Promise<HealthCheck> {
  try {
    return { id, label, status: "ok", detail: await probe() };
  } catch {
    // Never forward arbitrary exceptions: URLs and driver errors can contain secrets.
    return { id, label, status: "unavailable", detail: failure };
  }
}

async function database(config: RuntimeConfig): Promise<HealthCheck> {
  const connectionString = config.databaseUrl;
  return safeCheck(
    "postgres",
    "PostgreSQL",
    "Database connection unavailable. Check Docker, DATABASE_URL and credentials.",
    async () => {
      if (!connectionString) throw Error();
      const client = new pg.Client({
        connectionString,
        connectionTimeoutMillis: config.diagnosticTimeoutMs,
        statement_timeout: config.diagnosticTimeoutMs,
        query_timeout: config.diagnosticTimeoutMs,
      });
      try {
        await client.connect();
        await client.query("SELECT 1");
        return "Authenticated SQL query succeeded.";
      } finally {
        await client.end().catch(() => undefined);
      }
    },
  );
}

const MAX_DISCOVERY_BYTES = 2 * 1024 * 1024;
const MAX_MODELS = 1000;

// Health probes need the same bounded response discipline as inference.
export async function readDiagnosticModels(
  response: Response,
): Promise<string[]> {
  const declared = response.headers.get("content-length");
  if (
    !response.ok ||
    !response.body ||
    (declared !== null &&
      (!/^\d+$/.test(declared) || Number(declared) > MAX_DISCOVERY_BYTES))
  ) {
    await response.body?.cancel().catch(() => undefined);
    throw Error("Invalid model discovery response.");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0,
    text = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > MAX_DISCOVERY_BYTES)
        throw Error("Model discovery response too large.");
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
    const payload: unknown = JSON.parse(text);
    if (
      !payload ||
      typeof payload !== "object" ||
      !("models" in payload) ||
      !Array.isArray(payload.models) ||
      payload.models.length > MAX_MODELS
    )
      throw Error("Invalid model list.");
    return (payload.models as unknown[]).flatMap((entry) => {
      if (!entry || typeof entry !== "object" || !("name" in entry)) return [];
      return typeof entry.name === "string" && entry.name.length <= 200
        ? [entry.name]
        : [];
    });
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

async function ollama(config: RuntimeConfig): Promise<HealthCheck[]> {
  let names: string[] = [];
  const server = await safeCheck(
    "ollama",
    "Ollama API",
    "Ollama is unreachable or returned an invalid response. Start Ollama and check OLLAMA_BASE_URL.",
    async () => {
      const response = await fetch(new URL("/api/tags", config.ollamaBaseUrl), {
        signal: AbortSignal.timeout(config.diagnosticTimeoutMs),
        cache: "no-store",
        redirect: "error",
      });
      names = await readDiagnosticModels(response);
      return config.ollamaScope === "remote"
        ? "Remote model service explicitly enabled; prompts may leave this machine."
        : config.ollamaAccess.allowRemote
          ? "Model service reachable; cloud model selection explicitly enabled."
          : "Configured local model endpoint is reachable.";
    },
  );
  const installed =
    names.includes(config.ollamaModel) ||
    names.includes(`${config.ollamaModel}:latest`);
  return [
    server,
    {
      id: "model",
      label: "AI model",
      status: installed ? "ok" : "unavailable",
      detail: installed
        ? `${config.ollamaModel} is listed by the configured model service.`
        : server.status !== "ok"
          ? "Model availability cannot be checked until Ollama is reachable."
          : "Configured model is not installed. Check OLLAMA_MODEL and ollama list.",
    },
  ];
}

function mediaTool(
  id: string,
  label: string,
  executable: string,
  timeout: number,
): Promise<HealthCheck> {
  return safeCheck(
    id,
    label,
    `${label} is unavailable. Install it or configure its executable path.`,
    async () => {
      const { stdout } = await exec(executable, ["-version"], {
        timeout,
        maxBuffer: 256 * 1024,
        encoding: "utf8",
      });
      const first = stdout.split("\n")[0]?.trim();
      if (!first || !first.toLowerCase().startsWith(`${id} version `))
        throw Error();
      return first.slice(0, 160);
    },
  );
}

async function storage(config: RuntimeConfig): Promise<HealthCheck> {
  try {
    await mkdir(config.dataDir, { recursive: true, mode: 0o700 });
    const scratch = await mkdtemp(join(config.dataDir, ".health-"));
    try {
      const stats = await statfs(config.dataDir);
      return storageCapacityCheck(stats.bavail * stats.bsize);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  } catch {
    return {
      id: "storage",
      label: "Local storage",
      status: "unavailable",
      detail:
        "The configured data directory is not writable or storage cannot be inspected.",
    };
  }
}

export async function getDiagnostics(): Promise<HealthReport> {
  const checkedAt = new Date().toISOString();
  let config: RuntimeConfig;
  try {
    config = loadRuntimeConfig();
  } catch (error) {
    return {
      checkedAt,
      status: "invalid",
      checks: [
        {
          id: "config",
          label: "Configuration",
          status: "unavailable",
          detail:
            error instanceof ConfigError
              ? error.message
              : "Runtime configuration could not be loaded.",
        },
      ],
    };
  }
  const [db, ai, ffmpeg, ffprobe, disk, media] = await Promise.all([
    database(config),
    ollama(config),
    mediaTool(
      "ffmpeg",
      "FFmpeg",
      config.ffmpegPath,
      config.diagnosticTimeoutMs,
    ),
    mediaTool(
      "ffprobe",
      "FFprobe",
      config.ffprobePath,
      config.diagnosticTimeoutMs,
    ),
    storage(config),
    mediaReadiness(),
  ]);
  const checks: HealthCheck[] = [
    {
      id: "config",
      label: "Configuration",
      status: "ok",
      detail: "Runtime settings validated.",
    },
    db,
    ...ai,
    ffmpeg,
    ffprobe,
    disk,
    ...media,
    {
      id: "memory",
      label: "System memory",
      status: "ok",
      detail: `${gib(totalmem())} GiB total; ${gib(freemem())} GiB currently reported free by the OS.`,
    },
  ];
  return {
    checkedAt,
    status: checks.every((check) => check.status === "ok")
      ? "ready"
      : "degraded",
    checks,
    limits: {
      inferenceConcurrency: config.inferenceConcurrency,
      renderConcurrency: config.renderConcurrency,
      diagnosticTimeoutMs: config.diagnosticTimeoutMs,
    },
  };
}
