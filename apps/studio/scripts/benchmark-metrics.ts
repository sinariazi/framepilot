import { execFile } from "node:child_process";
import { statfs } from "node:fs/promises";
import { cpus, freemem, totalmem } from "node:os";
import { basename } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

type ProcessRow = {
  pid: number;
  ppid: number;
  rssKiB: number;
  cpuPercent: number;
  command: string;
};

export function parseProcessTable(output: string): ProcessRow[] {
  const rows: ProcessRow[] = [];
  const seen = new Set<number>();
  for (const line of output.split("\n")) {
    if (!line.trim()) continue;
    const match = line.match(
      /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+(?:\.\d+)?)\s+(.+?)\s*$/,
    );
    if (!match) throw new Error("Invalid process sample.");
    const [, pidText, parentText, rssText, cpuText, command] = match;
    const pid = Number(pidText),
      ppid = Number(parentText),
      rssKiB = Number(rssText),
      cpuPercent = Number(cpuText);
    if (
      ![pid, ppid, rssKiB].every(Number.isSafeInteger) ||
      pid < 0 ||
      ppid < 0 ||
      rssKiB < 0 ||
      !Number.isFinite(cpuPercent) ||
      seen.has(pid)
    )
      throw new Error("Invalid process sample.");
    seen.add(pid);
    rows.push({ pid, ppid, rssKiB, cpuPercent, command: command! });
  }
  return rows;
}

function descendants(rows: ProcessRow[], roots: number[]) {
  const children = new Map<number, number[]>();
  for (const row of rows) {
    const list = children.get(row.ppid) ?? [];
    list.push(row.pid);
    children.set(row.ppid, list);
  }
  const selected = new Set<number>();
  const pending = [...roots];
  while (pending.length) {
    const pid = pending.pop()!;
    if (selected.has(pid)) continue;
    selected.add(pid);
    for (const child of children.get(pid) ?? []) pending.push(child);
  }
  return selected;
}

export function summarizeProcesses(rows: ProcessRow[], rootPid: number) {
  if (!rows.some((row) => row.pid === rootPid))
    throw new Error("Benchmark process missing.");
  const tree = descendants(rows, [rootPid]);
  // Identify only recognizable Ollama executables and their descendants.
  // Never emit unrelated process names, command lines or arguments.
  const ollama = descendants(
    rows,
    rows
      .filter((row) =>
        ["ollama", "ollama_llama_server"].includes(
          basename(row.command).toLowerCase(),
        ),
      )
      .map((row) => row.pid),
  );
  let treeRssBytes = 0,
    treeCpuPercent = 0,
    ollamaRssBytes = 0,
    ollamaCpuPercent = 0,
    treeProcesses = 0,
    ollamaProcesses = 0;
  for (const row of rows) {
    if (tree.has(row.pid)) {
      treeRssBytes += row.rssKiB * 1024;
      treeCpuPercent += row.cpuPercent;
      treeProcesses++;
    } else if (ollama.has(row.pid)) {
      ollamaRssBytes += row.rssKiB * 1024;
      ollamaCpuPercent += row.cpuPercent;
      ollamaProcesses++;
    }
  }
  return {
    treeRssBytes,
    treeCpuPercent,
    treeProcesses,
    ollamaRssBytes,
    ollamaCpuPercent,
    ollamaProcesses,
  };
}

type QueueEvent = { event: string; createdAt: string; attempt: number };
export function completedJobTiming(events: QueueEvent[]) {
  const first = events[0],
    claimed = events.find((event) => event.event === "claimed"),
    last = events.at(-1);
  if (first?.event !== "queued" || !claimed || last?.event !== "completed")
    return null;
  const queued = Date.parse(first.createdAt),
    started = Date.parse(claimed.createdAt),
    ended = Date.parse(last.createdAt);
  if (
    ![queued, started, ended].every(Number.isFinite) ||
    started < queued ||
    ended < started
  )
    return null;
  return {
    queueWaitMs: started - queued,
    firstClaimToCompletionMs: ended - started,
    submissionToCompletionMs: ended - queued,
    attempts: last.attempt,
  };
}

type Usage = ReturnType<typeof summarizeProcesses>;
type Peak = {
  samples: number;
  peakTreeRssBytes: number;
  peakOllamaRssBytes: number;
  peakCombinedRssBytes: number;
  peakTreeCpuPercent: number;
  peakOllamaCpuPercent: number;
  maxTreeProcesses: number;
  maxOllamaProcesses: number;
  minReportedFreeMemoryBytes: number | null;
};

export function emptyPeak(): Peak {
  return {
    samples: 0,
    peakTreeRssBytes: 0,
    peakOllamaRssBytes: 0,
    peakCombinedRssBytes: 0,
    peakTreeCpuPercent: 0,
    peakOllamaCpuPercent: 0,
    maxTreeProcesses: 0,
    maxOllamaProcesses: 0,
    minReportedFreeMemoryBytes: null,
  };
}

export function addSample(peak: Peak, usage: Usage, freeBytes: number): Peak {
  return {
    samples: peak.samples + 1,
    peakTreeRssBytes: Math.max(peak.peakTreeRssBytes, usage.treeRssBytes),
    peakOllamaRssBytes: Math.max(peak.peakOllamaRssBytes, usage.ollamaRssBytes),
    peakCombinedRssBytes: Math.max(
      peak.peakCombinedRssBytes,
      usage.treeRssBytes + usage.ollamaRssBytes,
    ),
    peakTreeCpuPercent: Math.max(peak.peakTreeCpuPercent, usage.treeCpuPercent),
    peakOllamaCpuPercent: Math.max(
      peak.peakOllamaCpuPercent,
      usage.ollamaCpuPercent,
    ),
    maxTreeProcesses: Math.max(peak.maxTreeProcesses, usage.treeProcesses),
    maxOllamaProcesses: Math.max(
      peak.maxOllamaProcesses,
      usage.ollamaProcesses,
    ),
    minReportedFreeMemoryBytes: Math.min(
      peak.minReportedFreeMemoryBytes ?? freeBytes,
      freeBytes,
    ),
  };
}

type Phase = "generation" | "media" | "render" | "other";
export function benchmarkPhase(stage: string): Phase {
  if (stage === "real generation") return "generation";
  if (stage === "restart worker and prepare real media") return "media";
  if (stage === "real render") return "render";
  return "other";
}

const run = promisify(execFile);
const sampleIntervalMs = 1000;
async function availableBytes(dataDir: string) {
  try {
    const stats = await statfs(dataDir);
    const bytes = stats.bavail * stats.bsize;
    return Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null;
  } catch {
    return null;
  }
}

export async function startBenchmark(
  dataDir: string,
  currentStage: () => string,
) {
  if (!["darwin", "linux"].includes(process.platform))
    throw new Error("Benchmark sampling requires macOS or Linux.");
  const start = performance.now();
  const freeDiskBeforeBytes = await availableBytes(dataDir);
  const stop = new AbortController();
  const phases: Record<Phase, Peak> = {
    generation: emptyPeak(),
    media: emptyPeak(),
    render: emptyPeak(),
    other: emptyPeak(),
  };
  let overall = emptyPeak();
  let failedSamples = 0;
  const jobs: Record<
    string,
    NonNullable<ReturnType<typeof completedJobTiming>>
  > = {};
  const poll = (async () => {
    while (!stop.signal.aborted) {
      const phase = benchmarkPhase(currentStage());
      try {
        const { stdout } = await run(
          "ps",
          [
            "-ax",
            "-o",
            "pid=",
            "-o",
            "ppid=",
            "-o",
            "rss=",
            "-o",
            "pcpu=",
            "-o",
            "comm=",
          ],
          {
            encoding: "utf8",
            timeout: 2000,
            killSignal: "SIGKILL",
            maxBuffer: 2 * 1024 * 1024,
            env: { ...process.env, LC_ALL: "C" },
          },
        );
        const usage = summarizeProcesses(
          parseProcessTable(stdout),
          process.pid,
        );
        const freeBytes = freemem();
        phases[phase] = addSample(phases[phase], usage, freeBytes);
        overall = addSample(overall, usage, freeBytes);
      } catch {
        failedSamples++;
      }
      await sleep(sampleIntervalMs, undefined, { signal: stop.signal }).catch(
        () => {},
      );
    }
  })();
  return {
    recordJob(kind: string, events: QueueEvent[]) {
      const timing = completedJobTiming(events);
      if (timing) jobs[kind] = timing;
    },
    async finish(workflowVerified: boolean) {
      const elapsedMs = Math.round(performance.now() - start);
      stop.abort();
      await poll;
      const freeDiskAfterBytes = await availableBytes(dataDir);
      const hardware = cpus();
      return {
        schemaVersion: 1,
        status:
          workflowVerified &&
          failedSamples === 0 &&
          ["generate-storyboard", "prepare-media", "render"].every((kind) =>
            Object.hasOwn(jobs, kind),
          ) &&
          phases.generation.samples > 0 &&
          phases.media.samples > 0 &&
          phases.render.samples > 0
            ? "measured"
            : "partial",
        workflowVerified,
        elapsedMs,
        sampleIntervalMs,
        failedSamples,
        platform: process.platform,
        architecture: process.arch,
        nodeVersion: process.version,
        logicalCpus: hardware.length,
        cpuModel: hardware[0]?.model ?? null,
        reportedMemoryBytes: totalmem(),
        freeDiskBeforeBytes,
        freeDiskAfterBytes,
        jobs,
        overall,
        phases,
      };
    },
  };
}
