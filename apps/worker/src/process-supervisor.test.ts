import { MAX_RENDER_SUPERVISION_MS } from "@framepilot/schemas";
import { describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { runSupervised, supervisorPath } from "./process-supervisor.ts";

const supported = ["darwin", "linux"].includes(process.platform);
const script = "setInterval(() => {}, 1000)";
const config = (signal = new AbortController().signal, timeoutMs = 3000) => ({
  cwd: process.cwd(),
  signal,
  timeoutMs,
});

async function waitForFile(path: string) {
  for (let i = 0; i < 100; i++) {
    try {
      return await readFile(path, "utf8");
    } catch {
      await sleep(25);
    }
  }
  throw new Error("Child readiness timed out.");
}

describe.skipIf(!supported)("render watchdog", () => {
  it("accepts successful execution and rejects nonzero exits", async () => {
    await runSupervised(process.execPath, ["-e", "process.exit(0)"], config());
    await expect(
      runSupervised(process.execPath, ["-e", "process.exit(7)"], config()),
    ).rejects.toThrow("Supervised render failed");
  });
  it("keeps the supervisor and independent watchdog hard caps aligned", async () => {
    await runSupervised(
      process.execPath,
      ["-e", "process.exit(0)"],
      config(undefined, MAX_RENDER_SUPERVISION_MS),
    );
    await expect(
      runSupervised(
        process.execPath,
        ["-e", "process.exit(0)"],
        config(undefined, MAX_RENDER_SUPERVISION_MS + 1),
      ),
    ).rejects.toThrow("Unsupported process supervision configuration");
    const direct = spawn(process.execPath, [
      supervisorPath,
      String(MAX_RENDER_SUPERVISION_MS + 1),
      process.execPath,
      "-e",
      "process.exit(0)",
    ]);
    const code = await new Promise<number | null>((resolve, reject) => {
      direct.once("error", reject);
      direct.once("close", resolve);
    });
    expect(code).toBe(2);
  });
  it("publishes measured progress during execution and flushes before success", async () => {
    const updates: number[] = [];
    let finished = false;
    const running = runSupervised(
      process.execPath,
      [
        "-e",
        'console.log("Rendered 10/100"); setTimeout(() => console.log("Rendered 80/100"), 1250); setTimeout(() => process.exit(0), 2400)',
      ],
      {
        ...config(undefined, 6000),
        measuredProgress: {
          readLine: (line) =>
            Number(/^Rendered (\d+)\/100$/.exec(line)?.[1]) || undefined,
          publish: async (value) => {
            updates.push(value);
          },
        },
      },
    ).then(() => {
      finished = true;
    });
    try {
      for (let i = 0; i < 80 && updates.length === 0; i++) await sleep(25);
      expect(updates[0]).toBe(10);
      expect(finished).toBe(false);
      await running;
      expect(updates).toEqual([10, 80]);
    } finally {
      await running;
    }
  }, 8000);
  it("rejects a failed progress write and stops the supervised renderer", async () => {
    await expect(
      runSupervised(
        process.execPath,
        ["-e", 'console.log("progress"); setInterval(() => {}, 1000)'],
        {
          ...config(undefined, 6000),
          measuredProgress: {
            readLine: () => 40,
            publish: async () => {
              throw new Error("lease lost");
            },
          },
        },
      ),
    ).rejects.toThrow("lease lost");
  }, 8000);
  it("bounds execution time", async () => {
    await expect(
      runSupervised(process.execPath, ["-e", script], config(undefined, 100)),
    ).rejects.toThrow();
  });
  it("rejects an already aborted signal", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      runSupervised(
        process.execPath,
        ["-e", script],
        config(controller.signal),
      ),
    ).rejects.toThrow();
  });
  it("stops a descendant on cancellation", async () => {
    const dir = await mkdtemp(join(tmpdir(), "framepilot-watchdog-"));
    const marker = join(dir, "child");
    const controller = new AbortController();
    const descendant =
      'const fs=require("node:fs"); fs.writeFileSync(process.argv[1], "ready"); setInterval(()=>fs.appendFileSync(process.argv[1], "."),50)';
    const parent =
      'require("node:child_process").spawn(process.execPath,["-e",process.argv[1],process.argv[2]],{stdio:"ignore"});setInterval(()=>{},1000)';
    const running = runSupervised(
      process.execPath,
      ["-e", parent, descendant, marker],
      config(controller.signal, 6000),
    );
    const rejected = expect(running).rejects.toThrow();
    try {
      await waitForFile(marker);
      controller.abort();
      await rejected;
      const before = await readFile(marker, "utf8");
      await sleep(350);
      expect(await readFile(marker, "utf8")).toBe(before);
    } finally {
      controller.abort();
      await running.catch(() => {});
      await rm(dir, { recursive: true, force: true });
    }
  }, 10000);
  it("stops rendering when the worker is killed", async () => {
    const dir = await mkdtemp(join(tmpdir(), "framepilot-watchdog-"));
    const marker = join(dir, "child");
    const descendant =
      'const fs=require("node:fs"); fs.writeFileSync(process.argv[1], "ready");setInterval(()=>fs.appendFileSync(process.argv[1],"."),50)';
    const launcher =
      'const c=require("node:child_process").spawn(process.execPath,[process.argv[1],"6000",process.execPath,"-e",process.argv[2],process.argv[3]],{stdio:["pipe","ignore","ignore"]});c.stdin.on("error",()=>{});setInterval(()=>{},1000)';
    const worker = spawn(
      process.execPath,
      ["-e", launcher, supervisorPath, descendant, marker],
      { stdio: "ignore" },
    );
    const exited = new Promise<void>((resolve) =>
      worker.once("exit", () => resolve()),
    );
    try {
      await waitForFile(marker);
      worker.kill("SIGKILL");
      await exited;
      await sleep(1000);
      const before = await readFile(marker, "utf8");
      await sleep(350);
      expect(await readFile(marker, "utf8")).toBe(before);
    } finally {
      worker.kill("SIGKILL");
      await exited;
      await sleep(600);
      await rm(dir, { recursive: true, force: true });
    }
  }, 10000);
});
