"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ExportDetailResponse,
  RevisionDetailResponse,
  VideoManifest,
} from "@framepilot/schemas";
import {
  canRender,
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
  onUpdate,
}: {
  state: RevisionDetailResponse;
  manifest: VideoManifest;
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
        if (!canRender(current) || current.manifestId !== manifest.id)
          throw new Error(
            "The reviewed snapshot changed. Review the current media before exporting.",
          );
        const result = await submitRender(id, manifest.id);
        if (result.revisionId !== id || result.kind !== "render")
          throw new Error("Unexpected render submission.");
      } else if (
        action === "cancel" &&
        canCancelRender(current) &&
        current.render
      ) {
        await cancelGeneration(current.render.id);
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
  const { width, height, fps } = manifest.format;
  return (
    <section className="generation-status" aria-labelledby="export-heading">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Step 5 · Export</p>
          <h2 id="export-heading">Render and download video</h2>
          <p className="muted small">
            {width} × {height} · {fps} fps ·{" "}
            {(manifest.durationInFrames / fps).toFixed(2)} s · MP4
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
      <p className="muted small">
        Render the reviewed frozen snapshot with narration and embedded
        captions. SRT and VTT sidecars are included. Format is fixed by the
        approved storyboard.
      </p>
      {job && (
        <>
          <p role="status">
            <strong>
              {job.cancelRequestedAt && active
                ? "Cancellation requested"
                : job.status}
            </strong>{" "}
            · Attempt {job.attempt}/{job.maxAttempts}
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
            disabled={busy || reconcile || !!pollError}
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
          <p className="muted small">
            {artifacts.video.width} × {artifacts.video.height} ·{" "}
            {artifacts.video.durationSec.toFixed(2)} s ·{" "}
            {(artifacts.files["video.mp4"].sizeBytes / 1048576).toFixed(2)} MiB
            · {artifacts.video.codec} / {artifacts.video.audioCodec}
          </p>
          <video
            ref={bindVideo}
            key={result.id + "-" + refresh}
            controls
            preload="metadata"
            playsInline
            aria-label="Rendered video"
            style={{ width: "100%", maxHeight: "70vh", background: "#000" }}
            src={exportFileUrl(result.id, "video.mp4")}
            onError={() => setPlaybackError(true)}
          />
          {playbackError && (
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
