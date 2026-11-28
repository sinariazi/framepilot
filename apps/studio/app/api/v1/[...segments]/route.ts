import { loadRuntimeConfig } from "@framepilot/runtime";
import { createPool } from "@framepilot/storage";
import { createLocalApi } from "../../../../lib/local-api.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const shared = globalThis as typeof globalThis & {
  framepilotApiPool?: ReturnType<typeof createPool>;
};
const handle = createLocalApi(() => {
  if (!shared.framepilotApiPool) {
    const url = loadRuntimeConfig().databaseUrl;
    if (!url) throw new Error("Database configuration missing.");
    shared.framepilotApiPool = createPool(url);
  }
  return shared.framepilotApiPool;
});

type Context = { params: Promise<{ segments: string[] }> };
async function dispatch(request: Request, context: Context) {
  return handle(request, (await context.params).segments);
}
export const GET = dispatch;
export const POST = dispatch;
export const PUT = dispatch;
export const PATCH = dispatch;
export const DELETE = dispatch;
