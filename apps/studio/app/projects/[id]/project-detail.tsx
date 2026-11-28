"use client";

import { useState, useEffect, useRef } from "react";
import type {
  ProjectDetailResponse,
  RevisionDetailResponse,
} from "@framepilot/schemas";
import {
  getProject,
  getRevision,
  errorMessage,
} from "../../../lib/studio-client";
import { GenerationPanel } from "./generation-panel";
import { StoryboardEditor } from "./storyboard-editor";
type Summary = ProjectDetailResponse["revisions"][number];
export function ProjectDetail({ projectId }: { projectId: string }) {
  const [data, setData] = useState<ProjectDetailResponse | null>(null);
  const [revision, setRevision] = useState<RevisionDetailResponse | null>(null);
  const [revisionId, setRevisionId] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [revisionLoading, setRevisionLoading] = useState(false);
  const [error, setError] = useState("");
  const [revisionError, setRevisionError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [editorDirty, setEditorDirty] = useState(false);
  const pageRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    pageRequest.current = controller;
    void getProject(projectId, undefined, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setRevisionId(
          result.project.currentDraftRevisionId ??
            [...result.revisions].sort(
              (a, b) => b.revisionNumber - a.revisionNumber,
            )[0]?.id,
        );
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorMessage(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      pageRequest.current?.abort();
      controller.abort();
    };
  }, [projectId, refresh]);
  useEffect(() => {
    if (!revisionId) return;
    const controller = new AbortController();
    void getRevision(revisionId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setRevision(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setRevisionError(errorMessage(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setRevisionLoading(false);
      });
    return () => controller.abort();
  }, [revisionId, refresh]);
  const selected = revision?.revision.id === revisionId ? revision : null;
  function reload() {
    if (editorDirty && !window.confirm("Discard unsaved storyboard edits?"))
      return;
    pageRequest.current?.abort();
    setLoading(true);
    setError("");
    setRevisionError("");
    setRevision(null);
    setRefresh((n) => n + 1);
  }
  function choose(id: string) {
    if (id === revisionId) return;
    if (editorDirty && !window.confirm("Discard unsaved storyboard edits?"))
      return;
    setRevisionLoading(true);
    setRevisionError("");
    setRevisionId(id);
  }
  async function more() {
    if (!data?.nextCursor || loading) return;
    const controller = new AbortController();
    pageRequest.current = controller;
    setLoading(true);
    setError("");
    try {
      const result = await getProject(
        projectId,
        data.nextCursor,
        controller.signal,
      );
      if (!controller.signal.aborted)
        setData((previous) =>
          previous
            ? {
                ...result,
                revisions: [
                  ...new Map(
                    [...previous.revisions, ...result.revisions].map((r) => [
                      r.id,
                      r,
                    ]),
                  ).values(),
                ],
              }
            : result,
        );
    } catch (e) {
      if (!controller.signal.aborted) setError(errorMessage(e));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  const summaries: Summary[] = data
    ? [...data.revisions].sort((a, b) => b.revisionNumber - a.revisionNumber)
    : [];
  const brief = selected?.revision.brief;
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Project workspace</p>
          <h1>{data?.project.title ?? "Project details"}</h1>
          <p className="muted">Stored project and revision state.</p>
        </div>
        <button
          className="button secondary"
          disabled={loading}
          onClick={reload}
        >
          Refresh
        </button>
      </div>
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {loading && !data && (
        <p role="status" className="loading-state">
          Loading project…
        </p>
      )}
      {data && (
        <div className="detail-layout">
          <section className="panel">
            <h2>Creative brief</h2>
            {revisionError && (
              <div className="notice error" role="alert">
                {revisionError} Older records may not have a workflow revision.
              </div>
            )}
            {(revisionLoading ||
              (!selected && !revisionError && revisionId)) && (
              <p role="status">Loading revision…</p>
            )}
            {!revisionId && <p className="muted">No revision available.</p>}
            {brief && selected && (
              <>
                <span className="chip">
                  {selected.revision.status === "approved"
                    ? "Approved"
                    : "Draft"}{" "}
                  · Revision {selected.revision.revisionNumber}
                </span>
                <h3 className="brief-topic">{brief.topic}</h3>
                <dl className="detail-list">
                  <div>
                    <dt>Audience</dt>
                    <dd>{brief.audience}</dd>
                  </div>
                  <div>
                    <dt>Tone</dt>
                    <dd>{brief.tone}</dd>
                  </div>
                  <div>
                    <dt>Target duration</dt>
                    <dd>{brief.targetDurationSec} seconds</dd>
                  </div>
                  <div>
                    <dt>Format</dt>
                    <dd>
                      {brief.format.width} × {brief.format.height} ·{" "}
                      {brief.format.fps} fps
                    </dd>
                  </div>
                  <div>
                    <dt>Theme</dt>
                    <dd>{selected.theme.name}</dd>
                  </div>
                  <div>
                    <dt>Language</dt>
                    <dd>{brief.language}</dd>
                  </div>
                  <div>
                    <dt>Storyboard</dt>
                    <dd>
                      {selected.revision.storyboard
                        ? selected.revision.storyboard.scenes.length + " scenes"
                        : "Not generated"}
                    </dd>
                  </div>
                </dl>
                {brief.instructions && (
                  <>
                    <h3>Instructions</h3>
                    <p className="wrap-text">{brief.instructions}</p>
                  </>
                )}
              </>
            )}
          </section>
          <section className="panel">
            <h2>Revisions</h2>
            <p className="muted">
              Select a revision to inspect its saved brief.
            </p>
            {!summaries.length && <p>No revisions loaded.</p>}
            <ul className="revision-list">
              {summaries.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className={
                      r.id === revisionId
                        ? "revision-button selected"
                        : "revision-button"
                    }
                    onClick={() => choose(r.id)}
                    aria-pressed={r.id === revisionId}
                  >
                    <strong>Revision {r.revisionNumber}</strong>
                    <span>{r.status}</span>
                  </button>
                </li>
              ))}
            </ul>
            {data.nextCursor && (
              <button
                type="button"
                className="button secondary"
                disabled={loading}
                onClick={() => void more()}
              >
                {loading ? "Loading…" : "Load more revisions"}
              </button>
            )}
            <dl className="detail-list small">
              <div>
                <dt>Created</dt>
                <dd>{new Date(data.project.createdAt).toLocaleString()}</dd>
              </div>
              <div>
                <dt>Updated</dt>
                <dd>{new Date(data.project.updatedAt).toLocaleString()}</dd>
              </div>
            </dl>
          </section>
        </div>
      )}
      {selected && (
        <GenerationPanel
          key={selected.revision.id}
          state={selected}
          onUpdate={setRevision}
        />
      )}
      {selected?.revision.status === "draft" &&
        selected.revision.storyboard &&
        (selected.generation?.status === "completed" ||
          selected.sourceRevisionId) && (
          <StoryboardEditor
            key={selected.revision.id}
            state={selected}
            initial={selected.revision.storyboard}
            onUpdate={setRevision}
            onDirty={setEditorDirty}
          />
        )}
    </>
  );
}
