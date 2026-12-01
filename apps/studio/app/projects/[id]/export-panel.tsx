"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ExportDetailResponse,
  RevisionDetailResponse,
  VideoManifest,
} from "@framepilot/schemas";
import {
  canRender,
  canSubmitSnapshot,
  exportStatus,
  canCancelRender,
  renderActive,
  matchesExport,
} from "../../../lib/render-state";
import {
  cancelGeneration,
  errorMessage,
  exportFileUrl,
  getExport,
  getRevision,
  submitRender,
} from "../../../lib/studio-client";

export function ExportPanel({
  state,
  manifest,
  blockedReason,
  visible,
  onReviewMedia,
  onReviewPreview,
  onUpdate,
}: {
  state: RevisionDetailResponse;
  manifest: VideoManifest | null;
  blockedReason: string | null;
  visible: boolean;
  onReviewMedia: () => void;
  onReviewPreview: () => void;
  onUpdate: (state: RevisionDetailResponse) => void;
}) {
  const id = state.revision.id;
  const active = renderActive(state);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const [reconcile, setReconcile] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [output, setOutput] = useState<ExportDetailResponse | null>(null);
  const [outputError, setOutputError] = useState("");
  const [playbackError, setPlaybackError] = useState(false);
  // React 19 ref cleanup pauses even a video removed before the stage effect runs.
  const bindVideo = useCallback((element: HTMLVideoElement | null) => {
    if (element) return () => element.pause();
  }, []);
  const lock = useRef(false);
  const life = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    life.current = controller;
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (busy || (!active && !reconcile)) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const current = await getRevision(id, controller.signal);
        if (controller.signal.aborted || lock.current) return;
        onUpdate(current);
        setPollError("");
        setReconcile(false);
        if (renderActive(current)) timer = setTimeout(() => void poll(), 1500);
      } catch (e) {
        if (controller.signal.aborted) return;
        setPollError(errorMessage(e));
        timer = setTimeout(() => void poll(), 4000);
      }
    }
    timer = setTimeout(() => void poll(), 1000);
    return () => {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [active, busy, reconcile, id, onUpdate]);
  const exportId = state.exportId;
  useEffect(() => {
    if (!exportId) return;
    const controller = new AbortController();
    void getExport(exportId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setOutput(result);
        setOutputError("");
        setPlaybackError(false);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setOutputError(errorMessage(e));
      });
    return () => controller.abort();
  }, [exportId, refresh]);
  async function act(action: "submit" | "cancel" | "refresh") {
    if (lock.current || (action !== "refresh" && (reconcile || pollError)))
      return;
    if (
      action === "submit" &&
      !canSubmitSnapshot(state, manifest, blockedReason)
    )
      return;
    const signal = life.current?.signal;
    if (!signal || signal.aborted) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const current = await getRevision(id, signal);
      if (signal.aborted) return;
      onUpdate(current);
      if (action === "submit") {
        if (!canSubmitSnapshot(current, manifest, blockedReason)) {
          // This is an expected local preflight rejection, not a transport
          // failure. Keep its actionable message instead of sanitizing it
          // through the generic unknown-error handler.
          setError(
            "The reviewed snapshot changed. Review the current media before exporting.",
          );
          setReconcile(true);
          return;
        }
        const result = await submitRender(id, manifest.id);
        if (result.revisionId !== id || result.kind !== "render")
          throw new Error("Unexpected render submission.");
      } else if (
        action === "cancel" &&
        canCancelRender(current) &&
        current.render
      ) {
        const cancelled = await cancelGeneration(current.render.id);
        if (
          cancelled.id !== current.render.id ||
          cancelled.revisionId !== id ||
          cancelled.kind !== "render"
        )
          throw new Error("Unexpected render cancellation.");
      }
      const saved = await getRevision(id, signal);
      if (signal.aborted) return;
      onUpdate(saved);
      setPollError("");
      setReconcile(false);
      setRefresh((n) => n + 1);
    } catch (e) {
      if (!signal.aborted) {
        setError(errorMessage(e));
        setReconcile(true);
      }
    } finally {
      lock.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }
  const job = state.render;
  const result = output && matchesExport(state, output) ? output : null;
  const artifacts = result?.artifacts;
  const ready = canSubmitSnapshot(state, manifest, blockedReason);
  const format = manifest?.format;
  const published = !!result && !!artifacts && !outputError;
  return (
    <section className="generation-status" aria-labelledby="export-heading">
      <div className="section-heading">
        <div>
          <p className="eyebrow">
            Current revision · {state.revision.revisionNumber}
          </p>
          <h2 id="export-heading">Render and download video</h2>
          <p className="muted small">
            MP4 with burned-in subtitles · SRT and VTT sidecars
          </p>
        </div>
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => void act("refresh")}
        >
          Refresh export status
        </button>
      </div>
      <div className="export-snapshot">
        <h3>Frozen production snapshot</h3>
        {manifest && format ? (
          <dl className="detail-list small">
            <div>
              <dt>Format</dt>
              <dd>
                {format.width} × {format.height} · {format.fps} fps
              </dd>
            </div>
            <div>
              <dt>Measured duration</dt>
              <dd>
                {(manifest.durationInFrames / format.fps).toFixed(2)} s ·{" "}
                {manifest.durationInFrames} frames
              </dd>
            </div>
            <div>
              <dt>Scenes</dt>
              <dd>{manifest.scenes.length}</dd>
            </div>
            <div>
              <dt>Manifest</dt>
              <dd className="wrap-text">{manifest.id}</dd>
            </div>
          </dl>
        ) : (
          <p className="muted small">
            {state.manifestId
              ? "Frozen snapshot metadata is not loaded."
              : "Prepare narration and captions before rendering."}
          </p>
        )}
        <div className="generation-actions">
          <button
            type="button"
            className="button secondary"
            onClick={onReviewMedia}
          >
            Review media
          </button>
          {manifest && (
            <button
              type="button"
              className="button secondary"
              onClick={onReviewPreview}
            >
              Review video
            </button>
          )}
        </div>
        {canRender(state) && !ready && (
          <p className="notice" role="status">
            {blockedReason ||
              "Load the current frozen snapshot before rendering."}
          </p>
        )}
      </div>
      <div className="section-heading">
        <h3>Current render submission</h3>
        <span className="chip" role="status">
          {published ? "Verified export" : exportStatus(state)}
        </span>
      </div>
      {job && (
        <>
          <p className="muted small">
            Attempt {job.attempt}/{job.maxAttempts} · Job{" "}
            <span className="wrap-text">{job.id}</span>
          </p>
          <div className="generation-progress">
            <progress
              aria-label="Render progress"
              max={100}
              value={job.progress}
            />
            <span>{job.progress}%</span>
          </div>
        </>
      )}
      {job?.status === "queued" && (
        <p className="muted small">
          Waiting for local worker or execution slot.
        </p>
      )}
      {job?.status === "failed" && (
        <p role="alert" className="notice error">
          {job.errorCode ?? "Render failed"} · Check worker logs, Chromium,
          FFmpeg and available disk space before retrying.
        </p>
      )}
      {(error || pollError) && (
        <p role="alert" className="notice error">
          {error || pollError}
          {reconcile || pollError ? " · Reconciling persisted status." : ""}
        </p>
      )}
      <div className="generation-actions">
        {canRender(state) && (
          <button
            type="button"
            className="button primary"
            disabled={!ready || busy || reconcile || !!pollError}
            onClick={() => {
              if (
                window.confirm(
                  "Render this frozen snapshot? Caption and media editing will be locked for this revision.",
                )
              )
                void act("submit");
            }}
          >
            {job ? "Retry render" : "Render MP4"}
          </button>
        )}
        {canCancelRender(state) && (
          <button
            type="button"
            className="button secondary"
            disabled={busy || reconcile || !!pollError}
            onClick={() => void act("cancel")}
          >
            Cancel render
          </button>
        )}
      </div>
      {job?.status === "completed" && !exportId && (
        <p role="alert" className="notice error">
          Completed render has no export reference.
        </p>
      )}
      {outputError && (
        <p role="alert" className="notice error">
          {outputError}
        </p>
      )}
      {exportId && !result && !outputError && (
        <p role="status">
          {output
            ? "Verified export metadata or identity unavailable."
            : "Loading export details…"}
        </p>
      )}
      {result && artifacts && !outputError && (
        <>
          <h3>Verified output</h3>
          <p className="muted small">
            {artifacts.video.width} × {artifacts.video.height} ·{" "}
            {artifacts.video.durationSec.toFixed(2)} s ·{" "}
            {(artifacts.files["video.mp4"].sizeBytes / 1048576).toFixed(2)} MiB
            · {artifacts.video.codec} / {artifacts.video.audioCodec}
          </p>
          {visible && (
            <video
              ref={bindVideo}
              key={result.id + "-" + refresh}
              controls
              preload="metadata"
              playsInline
              aria-label="Rendered video"
              className="export-video"
              src={exportFileUrl(result.id, "video.mp4")}
              onError={() => setPlaybackError(true)}
            />
          )}
          {visible && playbackError && (
            <p role="alert" className="notice error">
              Video playback failed. Refresh and check local export integrity.
            </p>
          )}
          <div className="generation-actions">
            <a
              className="button primary"
              href={exportFileUrl(result.id, "video.mp4")}
              download="video.mp4"
            >
              Download MP4
            </a>
            <a
              className="button secondary"
              href={exportFileUrl(result.id, "captions.srt")}
              download="captions.srt"
            >
              Download SRT
            </a>
            <a
              className="button secondary"
              href={exportFileUrl(result.id, "captions.vtt")}
              download="captions.vtt"
            >
              Download VTT
            </a>
          </div>
          <p className="muted small">
            Export {result.id} · {new Date(result.createdAt).toLocaleString()}
          </p>
        </>
      )}
    </section>
  );
}
