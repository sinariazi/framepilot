import { QwenBatchFailure } from "@framepilot/media";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  PermanentJobError,
  type HandlerContext,
  type JobHandler,
} from "./worker.ts";

const guardedKinds = new Set([
  "generate-storyboard",
  "prepare-media",
  "render",
  "render-brand",
  "regenerate-media",
]);

export interface ResourceRequest {
  version: 1;
  jobId: string;
  nonce: string;
  kind: string;
}

export function parseResourceResponse(
  raw: string,
  request: ResourceRequest,
  now = Date.now(),
) {
  const value = JSON.parse(raw);
  if (
    !value ||
    value.version !== request.version ||
    value.jobId !== request.jobId ||
    value.nonce !== request.nonce ||
    value.kind !== request.kind ||
    !["preflight", "monitor"].includes(value.phase) ||
    !Number.isSafeInteger(value.sampledAt) ||
    value.sampledAt > now + 2000 ||
    now - value.sampledAt > 20000 ||
    typeof value.ready !== "boolean" ||
    !Array.isArray(value.reasons) ||
    !value.reasons.every((reason: unknown) => typeof reason === "string")
  )
    throw new Error("Invalid or stale host resource response.");
  if (
    value.ready &&
    (!value.sample ||
      !Number.isFinite(value.sample.diskFreeGiB) ||
      value.sample.diskFreeGiB < 25 ||
      !Number.isFinite(value.sample.memoryFreePercent) ||
      value.sample.memoryFreePercent < 25 ||
      value.sample.memoryFreePercent > 100 ||
      !Number.isFinite(value.sample.swapUsedMiB) ||
      value.sample.swapUsedMiB < 0 ||
      value.reasons.length)
  )
    throw new Error("Invalid host resource readiness metrics.");
  return {
    sampledAt: value.sampledAt as number,
    phase: value.phase as "preflight" | "monitor",
    ready: value.ready as boolean,
    reasons: value.reasons as string[],
    sample: value.sample as unknown,
  };
}

// Run before a provider reserves or transmits its next request. Require
// a fresh sample taken after the previous inference, rather than a cached
// preflight. A timeout is a job boundary, never an ambiguous paid request.
export async function awaitInferenceReadiness(
  read: () => Promise<ReturnType<typeof parseResourceResponse>>,
  signal: AbortSignal,
  timeoutMs = 90000,
  pollMs = 1000,
) {
  const started = Date.now();
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    signal.throwIfAborted();
    try {
      const sample = await read();
      if (sample.sampledAt >= started && sample.ready) {
        signal.throwIfAborted();
        return;
      }
    } catch {
      signal.throwIfAborted();
    }
    await sleep(
      Math.min(pollMs, Math.max(0, deadline - performance.now())),
      undefined,
      { signal },
    );
  }
  throw new PermanentJobError(
    "Host resources did not recover before the next inference; retained stages are preserved.",
  );
}

// A single canonical Worker slot already serializes production. This adds a
// host-only readiness handshake before the handler, not a second job queue.
export async function withHostResources(
  dataDir: string,
  context: HandlerContext,
  handler: JobHandler,
) {
  if (
    process.env.FRAMEPILOT_HOST_RESOURCES !== "1" ||
    !guardedKinds.has(context.job.input.kind)
  )
    return handler(context);

  const { job, signal } = context;
  signal.throwIfAborted();
  const request: ResourceRequest = {
    version: 1,
    jobId: job.id,
    nonce: randomUUID(),
    kind: job.input.kind,
  };
  if (!/^[a-f0-9-]{36}$/.test(request.jobId))
    throw new PermanentJobError("Host resource gate requires a UUID job.");
  const directory = join(dataDir, ".host-resources");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const stem = join(directory, request.jobId + "." + request.nonce);
  const requestPath = stem + ".request.json";
  const responsePath = stem + ".response.json";
  const stop = new AbortController();
  let monitor: Promise<void> | undefined;
  try {
    await writeFile(requestPath, JSON.stringify(request), {
      flag: "wx",
      mode: 0o600,
    });
    let ready = false;
    const deadline = performance.now() + 45000;
    while (performance.now() < deadline) {
      signal.throwIfAborted();
      try {
        const response = parseResourceResponse(
          await readFile(responsePath, "utf8"),
          request,
        );
        console.log(
          JSON.stringify({
            event: "host.resources.preflight",
            jobId: job.id,
            ...response,
          }),
        );
        if (response.phase !== "preflight" || !response.ready) {
          if (
            job.input.kind === "prepare-media" &&
            job.input.narrationSettings?.voiceId === "sina_clone_v1" &&
            response.phase === "preflight"
          ) {
            if (response.reasons.includes("Host disk free below 25 GiB"))
              throw new QwenBatchFailure("QWEN_DISK");
            if (
              response.reasons.includes(
                "Host memory-pressure free percentage below 25",
              )
            )
              throw new QwenBatchFailure("QWEN_MEMORY");
            if (
              response.reasons.includes(
                "Ollama still has resident models; release idle models safely",
              )
            )
              throw new QwenBatchFailure("QWEN_BUSY");
            throw new QwenBatchFailure("QWEN_DIAGNOSTICS");
          }
          throw new PermanentJobError(
            "Host resource preparation blocked production.",
          );
        }
        ready = true;
        break;
      } catch (error) {
        if (
          error instanceof PermanentJobError ||
          error instanceof QwenBatchFailure
        )
          throw error;
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      await sleep(500, undefined, { signal });
    }
    if (!ready) {
      console.error(
        JSON.stringify({ event: "host.resources.unavailable", jobId: job.id }),
      );
      if (
        job.input.kind === "prepare-media" &&
        job.input.narrationSettings?.voiceId === "sina_clone_v1"
      )
        throw new QwenBatchFailure("QWEN_DIAGNOSTICS");
      throw new PermanentJobError("Host resource manager unavailable.");
    }
    monitor = (async () => {
      while (!stop.signal.aborted) {
        try {
          await sleep(5000, undefined, { signal: stop.signal });
          const now = new Date();
          await utimes(requestPath, now, now);
          const response = parseResourceResponse(
            await readFile(responsePath, "utf8"),
            request,
          );
          if (!response.ready)
            console.warn(
              JSON.stringify({
                event: "host.resources.warning",
                jobId: job.id,
                ...response,
              }),
            );
        } catch {
          if (!stop.signal.aborted)
            console.warn(
              JSON.stringify({
                event: "host.resources.monitor-unavailable",
                jobId: job.id,
              }),
            );
        }
      }
    })();
    signal.throwIfAborted();
    return await handler({
      ...context,
      beforeInference: async () => {
        await awaitInferenceReadiness(
          async () =>
            parseResourceResponse(
              await readFile(responsePath, "utf8"),
              request,
            ),
          signal,
        );
      },
    });
  } finally {
    stop.abort();
    await monitor;
    // Remove only this invocation's protocol files, never production assets.
    await Promise.allSettled([
      rm(requestPath, { force: true }),
      rm(responsePath, { force: true }),
    ]);
  }
}
