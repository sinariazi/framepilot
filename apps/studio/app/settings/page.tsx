import type { Metadata } from "next";
import Link from "next/link";
import { HealthPanel } from "../health-panel";
export const metadata: Metadata = { title: "Configuration" };
export default function ConfigurationPage() {
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Local workspace</p>
          <h1>{process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW === "1" ? "Settings" : "Configuration"}</h1>
          <p className="muted">
            Runtime settings are managed in your local environment. This screen
            is read-only.
          </p>
        </div>
      </div>
      <section className="panel">
        <h2>Local environment</h2>
        <p className="muted">
          Change settings in the workspace <code>.env</code> or process
          environment and restart the affected local services. Credentials and
          raw environment values are never displayed here.
        </p>
        <dl className="detail-list settings-list">
          <div>
            <dt>Database</dt>
            <dd>
              <code>DATABASE_URL</code>
            </dd>
          </div>
          <div>
            <dt>Model service</dt>
            <dd>
              <code>OLLAMA_BASE_URL</code>, <code>OLLAMA_MODEL</code>,{" "}
              <code>FRAMEPILOT_ALLOW_REMOTE_OLLAMA</code>
            </dd>
          </div>
          <div>
            <dt>Media storage</dt>
            <dd>
              <code>FRAMEPILOT_DATA_DIR</code>
            </dd>
          </div>
          <div>
            <dt>Media tools</dt>
            <dd>
              <code>FFMPEG_PATH</code>, <code>FFPROBE_PATH</code>,{" "}
              <code>WHISPER_PATH</code>
            </dd>
          </div>
          <div>
            <dt>Concurrency</dt>
            <dd>
              <code>FRAMEPILOT_INFERENCE_CONCURRENCY</code>,{" "}
              <code>FRAMEPILOT_RENDER_CONCURRENCY</code>
            </dd>
          </div>
          <div>
            <dt>Timeouts</dt>
            <dd>
              <code>FRAMEPILOT_DIAGNOSTIC_TIMEOUT_MS</code>,{" "}
              <code>FRAMEPILOT_INFERENCE_TIMEOUT_MS</code>
            </dd>
          </div>
        </dl>
        <p className="muted">
          The durable queue currently uses one global execution slot.
          Configuration limits alone do not increase that capacity.
        </p>
        <p className="muted">
          Remote model endpoints and recognizable cloud model names are disabled
          by default. Explicitly enabling remote inference can transmit topics,
          scripts and scene instructions outside this machine. For local-only
          inference, disable cloud features in Ollama itself; a local endpoint
          alone does not prove local execution.
        </p>
        <Link className="button secondary" href="/diagnostics">
          Open diagnostics
        </Link>
      </section>
      <HealthPanel />
    </>
  );
}
