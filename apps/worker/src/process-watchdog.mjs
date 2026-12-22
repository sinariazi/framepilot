// Independent watchdog: the worker owns the write end of our stdin pipe.
// The renderer is a process-group leader; its descendants normally inherit
// the group. This process remains responsive even if the renderer blocks.
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const [rawTimeout, executable, ...args] = process.argv.slice(2);
const timeoutMs = Number(rawTimeout);
// Keep this standalone watchdog's hard ceiling synchronized with
// MAX_RENDER_SUPERVISION_MS in packages/schemas/src/render-limits.ts.
// Do not load application modules in the watchdog process.
const maxTimeoutMs = 4885000;
if (
  !["darwin", "linux"].includes(process.platform) ||
  !Number.isSafeInteger(timeoutMs) ||
  timeoutMs < 1 ||
  timeoutMs > maxTimeoutMs ||
  !executable
) {
  process.exit(2);
}
let child;
let stopping = false;
let timer;
function signalGroup(signal) {
  if (!child?.pid) return false;
  try {
    process.kill(-child.pid, signal);
    return true;
  } catch (error) {
    if (error.code === "ESRCH") return false;
    throw error;
  }
}
async function finish(code) {
  if (stopping) return;
  stopping = true;
  clearTimeout(timer);
  // Kill the group even when the leader has already exited: a child
  // process may still be alive. Allow a brief graceful shutdown.
  try {
    if (signalGroup("SIGTERM")) {
      await sleep(500);
      signalGroup("SIGKILL");
    }
  } catch {
    code = 1;
  }
  process.stdin.pause();
  process.exit(code);
}
process.stdin.on("end", () => void finish(1));
process.stdin.on("error", () => void finish(1));
process.on("SIGTERM", () => void finish(1));
process.on("SIGINT", () => void finish(1));
process.stdin.resume();
try {
  child = spawn(executable, args, {
    detached: true,
    // The parent opts into a stdout pipe only for measured progress.
    stdio: ["ignore", process.stdout, "ignore"],
    shell: false,
  });
  child.once("error", () => void finish(1));
  child.once("exit", (code) => void finish(code === 0 ? 0 : 1));
  timer = setTimeout(() => void finish(1), timeoutMs);
} catch {
  void finish(1);
}
