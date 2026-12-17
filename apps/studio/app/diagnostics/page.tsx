import type { Metadata } from "next";
import Link from "next/link";
import { HealthPanel } from "../health-panel";
export const metadata: Metadata = { title: "Diagnostics" };
export default function DiagnosticsPage() {
  return (
    <>
      {process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW === "1" && <Link className="back-link" href="/settings">← Settings</Link>}
      <div className="page-heading">
        <div>
          <p className="eyebrow">Local infrastructure</p>
          <h1>Diagnostics</h1>
          <p className="muted">
            Check the database, model service, media tools and local storage.
          </p>
        </div>
      </div>
      <HealthPanel />
      <div className="notice">
        <strong>Readiness scope</strong>
        <p className="muted">
          These checks inspect media prerequisites but do not test synthesis,
          alignment, a running worker or a successful render. Container
          filesystem capacity and process memory are not verified physical host
          resources. Check available host storage and memory before long renders
          or image builds.
        </p>
      </div>
    </>
  );
}
