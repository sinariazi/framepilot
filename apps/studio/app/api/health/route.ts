import { getDiagnostics } from "@framepilot/runtime";
import { createHealthHandler } from "../../../lib/health-api.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const handle = createHealthHandler(getDiagnostics);

export async function GET(request: Request) {
  return handle(request);
}
