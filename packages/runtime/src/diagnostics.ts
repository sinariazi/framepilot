import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, statfs } from "node:fs/promises";
import { mediaReadiness } from "./media-readiness.ts";
import { freemem, totalmem } from "node:os";
import { join } from "node:path";
import { availableMemory, constrainedMemory } from "node:process";
import { promisify } from "node:util";
import pg from "pg";
import { ConfigError, loadRuntimeConfig } from "./config.ts";
import type { RuntimeConfig } from "./config.ts";
import type { HealthCheck, HealthReport } from "./types.ts";

const exec = promisify(execFile);
const gib = (bytes: number) => (bytes / 1024 ** 3).toFixed(1);
export const MIN_RENDER_FREE_BYTES = 1024 ** 3;

type ResourceScope = "native" | "container";

export function resourceScope(
  containerFlag = process.env.FRAMEPILOT_CONTAINER_STUDIO,
  containerMarker = existsSync("/.dockerenv") ||
    existsSync("/run/.containerenv"),
): ResourceScope {
  return containerFlag === "1" || containerMarker ? "container" : "native";
}

const HOST_STORAGE_GUIDANCE =
  "Physical host capacity is not verified. On the host, run df -h . from the workspace and docker system df; check Docker Desktop disk image settings if applicable.";

const validBytes = (bytes: number) => Number.isSafeInteger(bytes) && bytes >= 0;

export function storageCapacityCheck(
  freeBytes: number,
  scope: ResourceScope = "native",
): HealthCheck {
  if (!validBytes(freeBytes)) throw new Error("Invalid storage capacity.");
  const low = freeBytes < MIN_RENDER_FREE_BYTES;
  const container = scope === "container";
  const detail = `${gib(freeBytes)} GiB free reported by the ${container ? "container-visible" : "runtime-visible"} data filesystem; data directory is writable.`;
  return {
    id: "storage",
    label: container ? "Container-visible storage" : "Data filesystem",
    status: low || container ? "warning" : "ok",
    detail: [
      detail,
      low ? "Reported free space is below the 1 GiB render minimum." : "",
      container
        ? HOST_STORAGE_GUIDANCE
        : "This is a filesystem reading, not a guarantee of physical disk capacity or sufficient space for a render.",
    ]
      .filter(Boolean)
      .join(" "),
  };
}

// A small advisory threshold, not a measured render-memory requirement.
export const LOW_AVAILABLE_MEMORY_BYTES = 256 * 1024 ** 2;

export function memoryCapacityCheck(
  scope: ResourceScope,
  totalBytes: number,
  freeBytes: number,
  constraintBytes: number,
  availableBytes: number,
): HealthCheck {
  const container = scope === "container";
  const label = container ? "Container process memory" : "Runtime memory";
  const failure: HealthCheck = {
    id: "memory",
    label,
    status: "unavailable",
    detail:
      "Runtime memory measurements are unavailable. Check memory on the host.",
  };
  if (
    !validBytes(totalBytes) ||
    totalBytes === 0 ||
    !validBytes(freeBytes) ||
    freeBytes > totalBytes
  )
    return failure;

  const osReading = `Runtime OS/VM reports ${gib(totalBytes)} GiB total and ${gib(freeBytes)} GiB free.`;
  const guidance = container
    ? "Not physical host memory or the Worker budget. Check host memory pressure and docker stats --no-stream."
    : "Not a guarantee of available physical RAM or render capacity.";

  if (!validBytes(constraintBytes) || !validBytes(availableBytes))
    return {
      ...failure,
      detail:
        osReading + " Process memory measurements unavailable. " + guidance,
    };

  if (constraintBytes === 0 && container)
    return {
      id: "memory",
      label,
      status: "warning",
      detail:
        osReading +
        " Process memory constraint is unknown or unlimited. " +
        guidance,
    };

  if (constraintBytes > 0 && availableBytes > constraintBytes)
    return {
      ...failure,
      detail:
        osReading +
        " Process memory measurements are inconsistent. " +
        guidance,
    };

  const low = availableBytes < LOW_AVAILABLE_MEMORY_BYTES;
  const processReading =
    constraintBytes > 0
      ? `Node reports a ${gib(constraintBytes)} GiB process memory constraint and ${gib(availableBytes)} GiB available to the process.`
      : `Node reports ${gib(availableBytes)} GiB available to the process; no finite constraint reported.`;
  return {
    id: "memory",
    label,
    status: low ? "warning" : "ok",
    detail: [
      osReading,
      processReading,
      low
        ? "Reported process memory is below the 256 MiB advisory threshold."
        : "",
      guidance,
    ]
      .filter(Boolean)
      .join(" "),
  };
}

function memory(scope: ResourceScope): HealthCheck {
  try {
    return memoryCapacityCheck(
      scope,
      totalmem(),
      freemem(),
      constrainedMemory(),
      availableMemory(),
    );
  } catch {
    return {
      id: "memory",
      label:
        scope === "container" ? "Container process memory" : "Runtime memory",
      status: "unavailable",
      detail:
        "Runtime memory measurements are unavailable. Check memory on the host.",
    };
  }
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

async function storage(
  config: RuntimeConfig,
  scope: ResourceScope,
): Promise<HealthCheck> {
  try {
    await mkdir(config.dataDir, { recursive: true, mode: 0o700 });
    const scratch = await mkdtemp(join(config.dataDir, ".health-"));
    try {
      const stats = await statfs(config.dataDir);
      return storageCapacityCheck(stats.bavail * stats.bsize, scope);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  } catch {
    return {
      id: "storage",
      label:
        scope === "container" ? "Container-visible storage" : "Data filesystem",
      status: "unavailable",
      detail:
        "The configured data directory is not writable or storage cannot be inspected." +
        (scope === "container" ? " " + HOST_STORAGE_GUIDANCE : ""),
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
  const scope = resourceScope();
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
    storage(config, scope),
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
    memory(scope),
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
