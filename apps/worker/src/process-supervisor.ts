import { MAX_RENDER_SUPERVISION_MS } from "@framepilot/schemas";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

export const supervisorPath = fileURLToPath(
  new URL("./process-watchdog.mjs", import.meta.url),
);

export async function runSupervised(
  executable: string,
  args: readonly string[],
  options: {
    cwd: string;
    signal: AbortSignal;
    timeoutMs: number;
    measuredProgress?: {
      readLine: (line: string) => number | undefined;
      publish: (value: number) => Promise<void>;
    };
  },
): Promise<void> {
  options.signal.throwIfAborted();
  if (
    !["darwin", "linux"].includes(process.platform) ||
    !Number.isSafeInteger(options.timeoutMs) ||
    options.timeoutMs < 1 ||
    options.timeoutMs > MAX_RENDER_SUPERVISION_MS
  )
    throw new Error("Unsupported process supervision configuration.");
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [supervisorPath, String(options.timeoutMs), executable, ...args],
      {
        cwd: options.cwd,
        stdio: ["pipe", options.measuredProgress ? "pipe" : "ignore", "ignore"],
        shell: false,
      },
    );
    // The watchdog also observes EOF if this worker is SIGKILLed.
    const abort = () => child.stdin?.end();
    const reporter = options.measuredProgress;
    let latest = 0,
      persisted = 0,
      failed = false;
    let failure: unknown;
    let writing: Promise<void> | undefined;
    const flush = () => {
      if (
        !reporter ||
        writing ||
        failed ||
        options.signal.aborted ||
        latest <= persisted
      )
        return;
      const value = latest;
      writing = Promise.resolve()
        .then(() => reporter.publish(value))
        .then(() => {
          persisted = value;
        })
        .catch((error: unknown) => {
          failed = true;
          failure = error;
          abort();
        })
        .finally(() => {
          writing = undefined;
        });
    };
    const lines =
      reporter && child.stdout
        ? createInterface({ input: child.stdout, crlfDelay: Infinity })
        : undefined;
    lines?.on("line", (line) => {
      const value = reporter?.readLine(line);
      if (
        value !== undefined &&
        Number.isInteger(value) &&
        value > latest &&
        value < 90
      )
        latest = value;
    });
    const timer = reporter ? setInterval(flush, 1000) : undefined;
    const cleanup = () => {
      clearInterval(timer);
      lines?.close();
      options.signal.removeEventListener("abort", abort);
    };
    child.stdin?.on("error", () => {});
    child.once("error", () => {
      cleanup();
      reject(new Error("Render supervisor could not start."));
    });
    child.once("close", (code) => {
      cleanup();
      void (async () => {
        await writing;
        if (code === 0 && !options.signal.aborted && !failed) {
          flush();
          await writing;
        }
        if (failed) reject(failure);
        else if (code === 0 && !options.signal.aborted) resolve();
        else
          reject(
            new Error(
              "Supervised render failed, timed out or was interrupted.",
            ),
          );
      })();
    });
    options.signal.addEventListener("abort", abort, { once: true });
    if (options.signal.aborted) abort();
  });
}
