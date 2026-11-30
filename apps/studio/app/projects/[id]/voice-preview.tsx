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
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [recoveryFailed, setRecoveryFailed] = useState(false);
  const [result, setResult] = useState<VoicePreviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const assetId = result?.assetId;
  useEffect(() => {
    const audio = audioRef.current;
    return () => audio?.pause();
  }, [assetId, loading]);
  const jobId = result?.job.id;
  const active = !!result && ["queued", "running"].includes(result.job.status);
  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const response = await apiRequest(
          "revisions/" + revisionId + "/voice-preview",
          VoicePreviewResponseSchema.nullable(),
          { signal: controller.signal },
        );
        if (controller.signal.aborted || lock.current) return;
        if (response && response.job.revisionId !== revisionId)
          throw Error("Preview identity mismatch.");
        setResult(response);
        setLoading(false);
        setRecoveryFailed(false);
        if (response && ["queued", "running"].includes(response.job.status))
          timer = setTimeout(() => void poll(), 1000);
      } catch (error) {
        if (controller.signal.aborted || lock.current) return;
        setError(errorMessage(error));
        setLoading(false);
        setRecoveryFailed(true);
        timer = setTimeout(() => void poll(), 3000);
      }
    }
    void poll();
    return () => {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [revisionId, refresh, busy]);
  async function submit() {
    if (lock.current || active || loading || recoveryFailed) return;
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
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setLoading(true);
      lock.current = false;
      setBusy(false);
      setRefresh((value) => value + 1);
    }
  }
  async function cancel() {
    if (lock.current || !jobId || recoveryFailed) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await cancelGeneration(jobId);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setLoading(true);
      lock.current = false;
      setBusy(false);
      setRefresh((value) => value + 1);
    }
  }
  return (
    <div className="scene-narration">
      <button
        type="button"
        className="button secondary"
        disabled={busy || active || loading || recoveryFailed}
        onClick={() => void submit()}
      >
        {loading
          ? "Recovering sample…"
          : busy && !active
            ? "Submitting…"
            : "Generate voice sample"}
      </button>
      {active && (
        <button
          type="button"
          className="button secondary"
          disabled={
            busy || loading || recoveryFailed || !!result?.job.cancelRequestedAt
          }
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
      <button
        type="button"
        className="button secondary"
        disabled={busy || loading}
        onClick={() => {
          setError("");
          setLoading(true);
          setRefresh((value) => value + 1);
        }}
      >
        Refresh sample status
      </button>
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
      {result?.assetId && !loading && (
        <>
          <p className="muted small">
            Sample: {result.narrationSettings.voiceId} ·{" "}
            {result.narrationSettings.speed.toFixed(2)}×
          </p>
          <audio
            ref={audioRef}
            key={result.assetId}
            controls
            preload="none"
            aria-label="Voice sample"
            src={assetContentUrl(result.assetId)}
            onError={() =>
              setError(
                "Voice sample unavailable. Generate again to verify or rebuild the cached audio.",
              )
            }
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
