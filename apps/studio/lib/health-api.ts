import type { HealthReport } from "@framepilot/runtime";
import { isLocalRequest } from "./local-origin.ts";

const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

export function createHealthHandler(probe: () => Promise<HealthReport>) {
  // Share only active work; a later refresh runs new probes.
  let active: Promise<HealthReport> | undefined;
  return async (request: Request): Promise<Response> => {
    if (!isLocalRequest(request))
      return Response.json(
        {
          error: {
            code: "FORBIDDEN",
            message: "Only same-origin local requests are allowed.",
          },
        },
        { status: 403, headers },
      );
    active ??= Promise.resolve()
      .then(probe)
      .finally(() => {
        active = undefined;
      });
    try {
      const report = await active;
      return Response.json(report, {
        status: report.status === "invalid" ? 503 : 200,
        headers,
      });
    } catch {
      return Response.json(
        {
          checkedAt: new Date().toISOString(),
          status: "invalid",
          checks: [
            {
              id: "diagnostics",
              label: "Diagnostics",
              status: "unavailable",
              detail: "Runtime diagnostics unavailable.",
            },
          ],
        } satisfies HealthReport,
        { status: 503, headers },
      );
    }
  };
}
