import { getDiagnostics } from "@framepilot/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const report = await getDiagnostics();
  return Response.json(report, {
    status: report.status === "invalid" ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
