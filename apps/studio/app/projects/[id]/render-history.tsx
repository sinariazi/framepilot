"use client";
import { useEffect, useRef, useState } from "react";
import type { RenderHistoryResponse } from "@framepilot/schemas";
import { historyEntryScope } from "../../../lib/render-state";
import {
  errorMessage,
  exportFileUrl,
  getRenderHistory,
} from "../../../lib/studio-client";

export function RenderHistory({
  projectId,
  selectedRevisionId,
  currentJobId,
  currentStatus,
  currentExportId,
  currentPanelAvailable,
  onChoose,
}: {
  projectId: string;
  selectedRevisionId?: string;
  currentJobId?: string;
  currentStatus?: string;
  currentExportId?: string;
  currentPanelAvailable: boolean;
  onChoose: (revisionId: string) => void;
}) {
  const [page, setPage] = useState<{
    key: string;
    value: RenderHistoryResponse;
  } | null>(null);
  const [loadedFor, setLoadedFor] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const request = useRef<AbortController | null>(null);
  const requestKey = JSON.stringify([
    projectId,
    currentJobId,
    currentStatus,
    currentExportId,
    refresh,
  ]);
  const data = page?.key === requestKey ? page.value : null;
  const loading = loadedFor !== requestKey;
  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    void getRenderHistory(projectId, undefined, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) {
          setPage({ key: requestKey, value });
          setError("");
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorMessage(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadedFor(requestKey);
          setBusy(false);
        }
      });
    return () => {
      request.current?.abort();
      controller.abort();
    };
  }, [projectId, requestKey]);
  async function more() {
    if (!data?.nextCursor || busy || loading) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const result = await getRenderHistory(
        projectId,
        data.nextCursor,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setPage((old) =>
        old?.key === requestKey
          ? {
              key: requestKey,
              value: {
                entries: [
                  ...new Map(
                    [...old.value.entries, ...result.entries].map((entry) => [
                      entry.job.id,
                      entry,
                    ]),
                  ).values(),
                ],
                nextCursor: result.nextCursor,
              },
            }
          : old,
      );
      setError("");
    } catch (e) {
      if (!controller.signal.aborted) setError(errorMessage(e));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <section className="panel" aria-labelledby="render-history-heading">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Project exports</p>
          <h2 id="render-history-heading">Render history</h2>
          <p className="muted small">
            Persisted render submissions across every revision. Retry creates a
            new submission; automatic attempts are counted on each job.
          </p>
        </div>
        <button
          type="button"
          className="button secondary"
          disabled={busy || loading}
          onClick={() => {
            setBusy(true);
            setRefresh((n) => n + 1);
          }}
        >
          Refresh history
        </button>
      </div>
      {!loading && error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {loading && <p role="status">Loading render history…</p>}
      {data?.entries.length === 0 && (
        <p className="muted">No render submissions yet.</p>
      )}
      {data && (
        <ol className="scene-list render-history-list">
          {data.entries.map((entry) => {
            const scope = historyEntryScope(
              entry,
              selectedRevisionId,
              currentJobId,
            );
            const current = scope === "current" && currentPanelAvailable;
            const details = (
              <>
                <div className="section-heading">
                  <div>
                    <h3>
                      Revision {entry.revisionNumber} · {entry.job.status}
                    </h3>
                    <p className="muted small">
                      {scope === "current"
                        ? "Current submission"
                        : scope === "earlier"
                          ? "Earlier submission · selected revision"
                          : "Other revision"}
                    </p>
                    <p className="muted small">
                      {new Date(entry.job.createdAt).toLocaleString()} · Attempt{" "}
                      {entry.job.attempt}/{entry.job.maxAttempts} ·{" "}
                      {entry.job.progress}%
                    </p>
                  </div>
                  {scope === "other" && (
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => onChoose(entry.job.revisionId)}
                    >
                      Open revision in Export
                    </button>
                  )}
                </div>
                {entry.job.cancelRequestedAt &&
                  entry.job.status === "running" && (
                    <p className="muted small">Cancellation requested.</p>
                  )}
                {entry.job.errorCode && (
                  <p className="muted small">
                    {entry.job.errorCode} · Retry is available only for the
                    latest eligible submission of its revision.
                  </p>
                )}
                {entry.output && entry.exportId ? (
                  <>
                    <p className="muted small">
                      {entry.output.width} × {entry.output.height} ·{" "}
                      {entry.output.durationSec.toFixed(2)} s ·{" "}
                      {(entry.output.sizeBytes / 1048576).toFixed(2)} MiB
                    </p>
                    <div className="generation-actions">
                      <a
                        className="button primary"
                        href={exportFileUrl(entry.exportId, "video.mp4")}
                        download="video.mp4"
                      >
                        MP4
                      </a>
                      <a
                        className="button secondary"
                        href={exportFileUrl(entry.exportId, "captions.srt")}
                        download="captions.srt"
                      >
                        SRT
                      </a>
                      <a
                        className="button secondary"
                        href={exportFileUrl(entry.exportId, "captions.vtt")}
                        download="captions.vtt"
                      >
                        VTT
                      </a>
                    </div>
                  </>
                ) : (
                  entry.job.status === "completed" && (
                    <p className="muted small">
                      Verified output metadata unavailable.
                    </p>
                  )
                )}
                <p className="muted small">
                  Job {entry.job.id}
                  {entry.job.finishedAt
                    ? " · Finished " +
                      new Date(entry.job.finishedAt).toLocaleString()
                    : ""}
                </p>
              </>
            );
            return (
              <li className="scene-card" key={entry.job.id}>
                {current ? (
                  <details>
                    <summary>
                      Current submission · Revision {entry.revisionNumber} ·{" "}
                      {entry.job.status} — details and downloads
                    </summary>
                    {details}
                  </details>
                ) : (
                  details
                )}
              </li>
            );
          })}
        </ol>
      )}
      {data?.nextCursor && (
        <button
          className="button secondary"
          type="button"
          disabled={busy || loading}
          onClick={() => void more()}
        >
          Load older renders
        </button>
      )}
    </section>
  );
}
