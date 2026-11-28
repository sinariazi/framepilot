import type { Metadata } from "next";
import { HealthPanel } from "../health-panel";
export const metadata: Metadata = { title: "Diagnostics" };
export default function DiagnosticsPage() {
  return (
    <>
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
          These checks do not verify a running workflow worker, Kokoro or
          Whisper model files, or a successful render. A ready status is not a
          guarantee that every production stage will succeed.
        </p>
      </div>
    </>
  );
}
