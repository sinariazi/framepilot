"use client";

import { useEffect, useState } from "react";
import type { HealthCheck } from "@framepilot/runtime/types";

export function MediaReadiness() {
  const [checks, setChecks] = useState<HealthCheck[]>([]);
  const [error, setError] = useState(false);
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
        if (!response.ok) throw Error();
        const report = (await response.json()) as { checks: HealthCheck[] };
        const media = report.checks.filter((check) =>
          ["kokoro", "whisper"].includes(check.id),
        );
        if (media.length !== 2) throw Error();
        if (!controller.signal.aborted) setChecks(media);
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void run();
    return () => controller.abort();
  }, [request]);

  return (
    <div className="muted small">
      <button
        type="button"
        className="button secondary"
        disabled={loading}
        onClick={() => {
          setLoading(true);
          setError(false);
          setChecks([]);
          setRequest((value) => value + 1);
        }}
      >
        {loading
          ? "Checking media prerequisites…"
          : "Check media prerequisites"}
      </button>
      {error && (
        <p role="alert">
          Unable to check media prerequisites. See diagnostics.
        </p>
      )}
      {!loading &&
        !error &&
        checks.map((check) => (
          <p key={check.id}>
            <strong>
              {check.label}:{" "}
              {check.status === "ok" ? "Available" : "Unavailable"}
            </strong>
            {" — "}
            {check.detail}
          </p>
        ))}
    </div>
  );
}
