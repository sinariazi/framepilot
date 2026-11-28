import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { loadRuntimeConfig } from "@framepilot/runtime";
import {
  createPool,
  testDatabaseUrl,
  DurableJobQueue,
} from "@framepilot/storage";
import { runWorker, type JobHandler } from "./worker.ts";

async function main() {
  // No production stage handlers exist before FP-019. Never claim real work with a test handler.
  const [mode, projectId, ...extra] = process.argv.slice(2);
  if (mode !== "--test-smoke" || !projectId || extra.length)
    throw new Error("Production handlers are not wired yet.");
  const url = loadRuntimeConfig().databaseUrl;
  if (!url) throw new Error("DATABASE_URL missing.");
  const pool = createPool(testDatabaseUrl(url));
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    const db = await pool.query<{ name: string }>(
      "SELECT current_database() AS name",
    );
    if (db.rows[0]?.name !== "framepilot_test")
      throw new Error("Test worker requires framepilot_test.");
    const handler: JobHandler = async ({ job, signal, progress }) => {
      await progress(10);
      // First attempt deliberately stays active so the verification script can kill this process.
      if (job.attempt === 1) await sleep(30000, undefined, { signal });
      await progress(90);
    };
    await runWorker(
      new DurableJobQueue(pool),
      {
        "generate-storyboard": handler,
        "prepare-media": handler,
        render: handler,
      },
      {
        workerId: randomUUID(),
        projectId,
        leaseMs: 1500,
        once: true,
        signal: shutdown.signal,
      },
    );
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    await pool.end();
  }
}
main().catch(() => {
  console.error(
    "Worker stopped. Production stage handlers are deferred to FP-019; test mode requires a local test database and project ID.",
  );
  process.exitCode = 1;
});
