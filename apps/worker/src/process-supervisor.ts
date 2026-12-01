import { MAX_RENDER_SUPERVISION_MS } from "@framepilot/schemas";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export const supervisorPath = fileURLToPath(
  new URL("./process-watchdog.mjs", import.meta.url),
);

export async function runSupervised(
  executable: string,
  args: readonly string[],
  options: { cwd: string; signal: AbortSignal; timeoutMs: number },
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
        stdio: ["pipe", "ignore", "ignore"],
        shell: false,
      },
    );
    // The watchdog also observes EOF if this worker is SIGKILLed.
    const abort = () => child.stdin.end();
    const cleanup = () => options.signal.removeEventListener("abort", abort);
    child.stdin.on("error", () => {});
    child.once("error", () => {
      cleanup();
      reject(new Error("Render supervisor could not start."));
    });
    child.once("close", (code) => {
      cleanup();
      if (code === 0 && !options.signal.aborted) resolve();
      else
        reject(
          new Error("Supervised render failed, timed out or was interrupted."),
        );
    });
    options.signal.addEventListener("abort", abort, { once: true });
    if (options.signal.aborted) abort();
  });
}
