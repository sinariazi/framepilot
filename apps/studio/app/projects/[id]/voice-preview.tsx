"use client";

import { useEffect, useRef, useState } from "react";
import {
  SubmitJobResponseSchema,
  VoicePreviewResponseSchema,
  type NarrationSettings,
  type VoicePreviewResponse,
} from "@framepilot/schemas";
import {
  apiRequest,
  assetContentUrl,
  cancelGeneration,
  errorMessage,
} from "../../../lib/studio-client";

export function VoicePreview({
  revisionId,
  settings,
}: {
  revisionId: string;
  settings: NarrationSettings;
}) {
  const [jobId, setJobId] = useState<string | null>(null);
  const [result, setResult] = useState<VoicePreviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const active =
    !!jobId && (!result || ["queued", "running"].includes(result.job.status));
  useEffect(() => {
    if (!jobId || !active) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const response = await apiRequest(
          "jobs/" + jobId + "/voice-preview",
          VoicePreviewResponseSchema,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        if (response.job.id !== jobId || response.job.revisionId !== revisionId)
          throw Error("Preview identity mismatch.");
        setResult(response);
        setError("");
        if (["queued", "running"].includes(response.job.status))
          timer = setTimeout(() => void poll(), 1000);
      } catch (error) {
        if (controller.signal.aborted) return;
        setError(errorMessage(error));
        timer = setTimeout(() => void poll(), 3000);
      }
    }
    void poll();
    return () => {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [jobId, active, revisionId]);
  async function submit() {
    if (lock.current || active) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const submitted = await apiRequest(
        "revisions/" + revisionId + "/voice-preview",
        SubmitJobResponseSchema,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(settings),
        },
      );
      if (
        submitted.revisionId !== revisionId ||
        submitted.kind !== "voice-preview"
      )
        throw Error("Unexpected preview submission.");
      setResult(null);
      setJobId(submitted.jobId);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function cancel() {
    if (lock.current || !jobId) return;
    lock.current = true;
    setBusy(true);
    try {
      await cancelGeneration(jobId);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="scene-narration">
      <button
        type="button"
        className="button secondary"
        disabled={busy || active}
        onClick={() => void submit()}
      >
        {busy && !active ? "Submitting…" : "Generate voice sample"}
      </button>
      {active && (
        <button
          type="button"
          className="button secondary"
          disabled={busy || !!result?.job.cancelRequestedAt}
          onClick={() => void cancel()}
        >
          Cancel sample
        </button>
      )}
      {active && (
        <p role="status">
          Voice sample: {result?.job.status ?? "queued"} ·{" "}
          {result?.job.progress ?? 0}%
        </p>
      )}
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {result?.job.status === "failed" && (
        <p role="alert" className="notice error">
          Voice synthesis failed. Check local Kokoro setup and try again.
        </p>
      )}
      {result?.job.status === "cancelled" && (
        <p role="status">Sample cancelled.</p>
      )}
      {result?.assetId && (
        <>
          <p className="muted small">
            Sample: {result.narrationSettings.voiceId} ·{" "}
            {result.narrationSettings.speed.toFixed(2)}×
          </p>
          <audio
            key={result.assetId}
            controls
            preload="none"
            aria-label="Voice sample"
            src={assetContentUrl(result.assetId)}
          />
        </>
      )}
      <p className="muted small">
        Uses the local worker. Preview does not change approved media. Leaving
        the page does not cancel synthesis.
      </p>
    </div>
  );
}
