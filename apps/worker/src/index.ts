import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { attemptPaths, cleanAttempt } from "./export-artifacts.ts";
import {
  createPool,
  testDatabaseUrl,
  DurableJobQueue,
  WorkflowService,
  BrandRenderQueue,
} from "@framepilot/storage";
import { runWorker, PermanentJobError, type JobHandler } from "./worker.ts";
import { productionHandlers } from "./production.ts";
import { withHostResources } from "./host-resources.ts";
import { brandRenderHandler, cleanBrandAttempt } from "./brand-publication.ts";

async function main() {
  const [mode, projectId, ...extra] = process.argv.slice(2);
  const smoke = mode === "--test-smoke";
  const failRender = mode === "--test-workflow-fail-render";
  const test = mode === "--test-workflow" || failRender;
  if (extra.length || (smoke || test ? !projectId : mode !== undefined))
    throw new Error("Invalid worker arguments.");
  const url = loadRuntimeConfig().databaseUrl;
  if (!url) throw new Error("DATABASE_URL missing.");
  const pool = createPool(
    smoke || test
      ? testDatabaseUrl(url, {
          allowCompose:
            test && process.env.FRAMEPILOT_ALLOW_COMPOSE_TEST_DB === "1",
        })
      : url,
  );
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    const db = await pool.query<{ name: string }>(
      "SELECT current_database() AS name",
    );
    if ((smoke || test) && db.rows[0]?.name !== "framepilot_test")
      throw new Error("Test worker requires framepilot_test.");
    if (!smoke) {
      const service = new WorkflowService(pool);
      const handlers = productionHandlers(service);
      const brand = new BrandRenderQueue(pool);
      handlers["render-brand"] = brandRenderHandler(brand, () => ({
        ...loadRuntimeConfig(),
        root: findWorkspaceRoot(),
      }));
      if (failRender)
        handlers.render = async () => {
          throw new PermanentJobError("Intentional test render failure.");
        };
      if (!test) {
        const config = loadRuntimeConfig();
        for (const kind of Object.keys(handlers) as (keyof typeof handlers)[]) {
          const handler = handlers[kind];
          if (handler)
            handlers[kind] = (context) =>
              withHostResources(config.dataDir, context, handler);
        }
      }
      console.log("Workflow worker ready.");
      await runWorker(service.queue, handlers, {
        workerId: randomUUID(),
        projectId: test ? projectId : undefined,
        workflowOnly: true,
        ...(test ? {} : { leaseMs: 90000 }),
        maintenance: async () => {
          const config = loadRuntimeConfig();
          const result = await service.renderAttempts.reconcile(
            (id, published) =>
              cleanAttempt(
                attemptPaths(findWorkspaceRoot(), config.dataDir, id),
                published,
              ),
          );
          if (result.cleaned)
            console.log(JSON.stringify({ event: "render.cleanup", ...result }));
          const branded = await brand.reconcile((id, published) =>
            cleanBrandAttempt(config.dataDir, id, published),
          );
          if (branded.cleaned)
            console.log(
              JSON.stringify({ event: "brand-render.cleanup", ...branded }),
            );
        },
        signal: shutdown.signal,
      });
      return;
    }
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
    "Worker stopped. Check local configuration and database migrations.",
  );
  process.exitCode = 1;
});
