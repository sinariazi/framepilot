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
      if (!response.ok) throw Error();
      const payload: unknown = await response.json();
      if (
        !payload ||
        typeof payload !== "object" ||
        !("models" in payload) ||
        !Array.isArray(payload.models)
      )
        throw Error();
      names = (payload.models as unknown[]).flatMap((entry) => {
        if (!entry || typeof entry !== "object") return [];
        const name = "name" in entry ? entry.name : undefined;
        return typeof name === "string" ? [name] : [];
      });
      return "Model discovery API is reachable.";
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
        ? `${config.ollamaModel} is installed locally.`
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
  return safeCheck(
    "storage",
    "Local storage",
    "The configured data directory is not writable or storage cannot be inspected.",
    async () => {
      await mkdir(config.dataDir, { recursive: true, mode: 0o700 });
      const scratch = await mkdtemp(join(config.dataDir, ".health-"));
      try {
        const stats = await statfs(config.dataDir);
        return `${gib(stats.bavail * stats.bsize)} GiB free; data directory is writable.`;
      } finally {
        await rm(scratch, { recursive: true, force: true });
      }
    },
  );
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
