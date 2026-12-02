"use client";

import { useEffect, useState } from "react";
import type { HealthReport } from "@framepilot/runtime/types";

export function HealthPanel() {
  const [report, setReport] = useState<HealthReport | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [request, setRequest] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function run() {
      try {
        const response = await fetch("/api/health", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok && response.status !== 503)
          throw new Error("Diagnostics request failed.");
        const result = (await response.json()) as HealthReport;
        if (
          !Array.isArray(result.checks) ||
          !["ready", "degraded", "invalid"].includes(result.status)
        )
          throw new Error("Invalid diagnostics response.");
        if (!controller.signal.aborted) setReport(result);
      } catch {
        if (!controller.signal.aborted)
          setError(
            "Unable to load runtime diagnostics. Check the studio server.",
          );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void run();
    return () => controller.abort();
  }, [request]);

  function refresh() {
    setLoading(true);
    setError("");
    setRequest((value) => value + 1);
  }

  return (
    <section className="panel health-panel" aria-labelledby="health-title">
      <div className="health-heading">
        <div>
          <p className="eyebrow">Local infrastructure</p>
          <h2 id="health-title">System health</h2>
        </div>
        <button type="button" onClick={refresh} disabled={loading}>
          {loading ? "Checking…" : "Refresh"}
        </button>
      </div>
      {loading && <p role="status">Checking local services…</p>}
      {error && <p role="alert">{error}</p>}
      {report && (
        <>
          <p className={`health-summary ${report.status}`} role="status">
            {report.status === "ready"
              ? "Measured runtime checks passed"
              : report.status === "invalid"
                ? "Configuration requires attention"
                : "Some local checks require attention"}
          </p>
          <ul className="health-list">
            {report.checks.map((check) => (
              <li key={check.id}>
                <div>
                  <strong>{check.label}</strong>
                  <p>{check.detail}</p>
                </div>
                <span className={`health-status ${check.status}`}>
                  {check.status === "ok"
                    ? "Ready"
                    : check.status === "warning"
                      ? "Warning"
                      : "Unavailable"}
                </span>
              </li>
            ))}
          </ul>
          {report.limits && (
            <p className="health-footnote">
              Inference jobs: {report.limits.inferenceConcurrency} · Render
              jobs: {report.limits.renderConcurrency} · Diagnostic timeout:{" "}
              {report.limits.diagnosticTimeoutMs} ms. The durable queue
              currently uses one global execution slot.
            </p>
          )}
          <p className="health-footnote">
            Resource readings apply to the reporting runtime, not necessarily
            the physical host or Worker. Container storage warnings require a
            separate host capacity check, even when the reported filesystem has
            ample space. Speech and caption checks inspect prerequisites only;
            worker status and actual synthesis are not tested by this report.
          </p>
          <p className="health-footnote">
            Last checked: {new Date(report.checkedAt).toLocaleString()}
          </p>
        </>
      )}
    </section>
  );
}
