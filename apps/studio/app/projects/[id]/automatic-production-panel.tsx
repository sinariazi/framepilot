"use client";

import { useEffect, useRef, useState } from "react";
import type { RevisionDetailResponse } from "@framepilot/schemas";
import { automaticProductionState } from "../../../lib/automatic-production";
import { visualSourceOptions } from "../../../lib/project-form";
import {
  cancelGeneration,
  getRevision,
  exportFileUrl,
  errorMessage,
} from "../../../lib/studio-client";

export function AutomaticProductionPanel({
  initial,
  onOpenWorkspace,
}: {
  initial: RevisionDetailResponse;
  onOpenWorkspace: () => void;
}) {
  const revisionId = initial.revision.id;
  const [state, setState] = useState(initial);
  const [pollError, setPollError] = useState("");
  const [actionError, setActionError] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const lock = useRef(false);
  const progress = automaticProductionState(state);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await getRevision(revisionId, controller.signal);
        if (!controller.signal.aborted) {
          setState(next);
          setPollError("");
        }
      } catch (error) {
        if (!controller.signal.aborted) setPollError(errorMessage(error));
      } finally {
        if (!controller.signal.aborted)
          timer = setTimeout(() => void poll(), 2500);
      }
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [revisionId]);

  async function cancel() {
    if (lock.current) return;
    lock.current = true;
    setCancelling(true);
    setActionError("");
    try {
      const current = await getRevision(revisionId);
      const job = automaticProductionState(current).active?.job;
      if (job && !job.cancelRequestedAt) await cancelGeneration(job.id);
    } catch (error) {
      setActionError(
        "Cancellation could not be confirmed. " + errorMessage(error),
      );
    } finally {
      lock.current = false;
      setCancelling(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="automatic-production-title">
      <p className="eyebrow">Automatic local production</p>
      <h1 id="automatic-production-title">{state.revision.brief.topic}</h1>
      <p>
        Private video · {state.revision.brief.targetDurationSec}s target ·
        Ollama · no paid inference
      </p>
      <p className="muted small">
        Visual sources:{" "}
        {state.revision.brief.visualSources
          ? state.revision.brief.visualSources
              .map(
                (id) =>
                  visualSourceOptions.find((source) => source.id === id)
                    ?.label ?? id,
              )
              .join(", ")
          : "AI selection"}
        .
      </p>
      <p className="muted small">
        The worker advances the saved stages even when this page is closed. No
        external publication is performed.
      </p>
      <ol className="revision-list">
        {progress.stages.map(({ label, job }) => (
          <li key={label}>
            <strong>{label}</strong>
            {" · "}
            {job?.status ?? "Waiting"}
            {job && (
              <>
                <progress
                  aria-label={label + " progress"}
                  max={100}
                  value={job.progress}
                />
                <span> {job.progress}%</span>
                {job.errorCode && (
                  <p className="notice error">{job.errorCode}</p>
                )}
              </>
            )}
          </li>
        ))}
      </ol>
      {progress.active && (
        <button
          type="button"
          className="button secondary"
          onClick={() => void cancel()}
          disabled={
            cancelling ||
            !!pollError ||
            !!progress.active.job?.cancelRequestedAt
          }
        >
          {progress.active.job?.cancelRequestedAt
            ? "Cancellation requested"
            : "Cancel production"}
        </button>
      )}
      {pollError && (
        <p className="notice error" role="alert">
          {pollError} Status checks will retry.
        </p>
      )}
      {actionError && (
        <p className="notice error" role="alert">
          {actionError}
        </p>
      )}
      {progress.failed && (
        <p className="notice error" role="alert">
          Production stopped at {progress.failed.label}. No later automatic
          stage was submitted.
        </p>
      )}
      {progress.blocked && (
        <p className="notice error" role="alert">
          {state.media?.status === "completed"
            ? "Automatic rendering stopped because the measured duration is outside the permitted tolerance. Prepared media is retained."
            : "Automatic media preparation stopped at the storyboard quality screen. The generated storyboard is retained."}
        </p>
      )}
      {progress.completed && state.exportId && (
        <div className="generation-status">
          <h2>Private video ready</h2>
          <p>
            Technical export completed. Editorial accuracy and professional
            audiovisual quality still require review before publication.
          </p>
          <video
            aria-label="Rendered video"
            controls
            preload="metadata"
            width="100%"
            src={exportFileUrl(state.exportId, "video.mp4")}
          />
          <div className="form-actions">
            <a
              className="button primary"
              href={exportFileUrl(state.exportId, "video.mp4")}
              download
            >
              Download video
            </a>
            <a href={exportFileUrl(state.exportId, "captions.srt")} download>
              Download SRT
            </a>
            <a href={exportFileUrl(state.exportId, "captions.vtt")} download>
              Download VTT
            </a>
          </div>
        </div>
      )}
      {!progress.active &&
        (progress.completed || progress.failed || progress.blocked) &&
        !pollError && (
          <button
            type="button"
            className="button secondary"
            onClick={onOpenWorkspace}
          >
            Open editing workspace
          </button>
        )}
    </section>
  );
}
