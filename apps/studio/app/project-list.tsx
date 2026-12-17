"use client";

import Link from "next/link";
import { useEffect, useState, useRef } from "react";
import type { Project } from "@framepilot/schemas";
import {
  listProjects,
  listTrash,
  renameVideo,
  deleteVideo,
  restoreVideo,
  mergeProjects,
  errorMessage,
} from "../lib/studio-client";
import { StudioIcon } from "./studio-shell";
import { listCreatorProjects } from "../lib/creator-client";

// A single action component serves every library; never nest buttons in links.
function VideoActions({ video, trashed, onSaved }: {
  video: Project; trashed: boolean; onSaved: () => void;
}) {
  const [action, setAction] = useState<"rename" | "delete" | null>(null);
  const [name, setName] = useState(video.title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(kind: "rename" | "delete" | "restore") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (kind === "rename") await renameVideo(video.id, name, video.title);
      else if (kind === "delete") await deleteVideo(video.id, video.title);
      else await restoreVideo(video.id);
      setAction(null);
      onSaved();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally { setBusy(false); }
  }
  return (
    <div className="video-card-actions" aria-label={"Manage " + video.title}>
      {trashed ? (
        <button type="button" className="button secondary" disabled={busy}
          onClick={() => void save("restore")} aria-label={"Restore " + video.title}>Restore</button>
      ) : action === null ? (
        <div className="form-actions">
          <button type="button" className="button secondary" disabled={busy}
            onClick={() => {setName(video.title); setError(""); setAction("rename");}}
            aria-label={"Rename " + video.title}>Rename</button>
          <button type="button" className="button secondary" disabled={busy}
            onClick={() => {setError(""); setAction("delete");}}
            aria-label={"Delete " + video.title}>Delete</button>
        </div>
      ) : action === "rename" ? (
        <form onSubmit={(event) => {event.preventDefault(); void save("rename");}}>
          <label htmlFor={"rename-" + video.id}>Video name</label>
          <input id={"rename-" + video.id} value={name} onChange={(event) => setName(event.target.value)}
            maxLength={160} required disabled={busy} />
          <div className="form-actions">
            <button type="submit" className="button primary" disabled={busy || !name.trim() || name.trim() === video.title}>Save name</button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => {setAction(null); setError("");}}>Cancel</button>
          </div>
        </form>
      ) : (
        <div>
          <p>Delete <strong>{video.title}</strong>? This removes it from all video libraries. Revisions and media are retained in Trash.</p>
          <div className="form-actions">
            <button type="button" className="button secondary" disabled={busy} onClick={() => void save("delete")}>Move to Trash</button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => {setAction(null); setError("");}}>Cancel</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="notice error">{error}</p>}
      {busy && <p role="status" className="muted small">Saving…</p>}
    </div>
  );
}

// undefined retains the original all-projects route. null means standalone.
export function ProjectList({
  compact = false,
  channelId,
  createHref = "/projects/new",
}: {
  compact?: boolean;
  channelId?: string | null;
  createHref?: string | null;
}) {
  const [trash, setTrash] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    void (
      trash ? listTrash(undefined, controller.signal) : channelId === undefined
        ? listProjects(undefined, controller.signal)
        : listCreatorProjects(channelId, undefined, controller.signal)
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setProjects(mergeProjects([], result.projects));
        setCursor(result.nextCursor);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorMessage(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      active.current?.abort();
      controller.abort();
    };
  }, [refresh, channelId, trash]);
  function reload() {
    active.current?.abort();
    setLoading(true);
    setError("");
    setRefresh((n) => n + 1);
  }
  async function loadMore() {
    if (!cursor || loading) return;
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    setError("");
    try {
      const result =
        trash ? await listTrash(cursor, controller.signal) : channelId === undefined
          ? await listProjects(cursor, controller.signal)
          : await listCreatorProjects(channelId, cursor, controller.signal);
      if (!controller.signal.aborted) {
        setProjects((previous) => mergeProjects(previous, result.projects));
        setCursor(result.nextCursor);
      }
    } catch (e) {
      if (!controller.signal.aborted) setError(errorMessage(e));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  const displayed = compact ? projects.slice(0, 4) : projects;
  return (
    <section
      className="panel"
      aria-labelledby="projects-title"
      aria-busy={loading}
    >
      <div className="section-heading">
        <div>
          <h2 id="projects-title">
            {trash ? "Trash" : compact ? "Your projects" : "Video library"}
          </h2>
          <p className="muted">
            {projects.length
              ? projects.length +
                " loaded" +
                (cursor ? " · more available" : "")
              : "Projects saved on this machine"}
          </p>
        </div>
        {compact ? (
          <Link className="button secondary" href="/projects">
            View all <StudioIcon name="arrow" />
          </Link>
        ) : (
          <button
            className="button secondary"
            onClick={reload}
            disabled={loading}
          >
            Refresh
          </button>
        )}
      </div>
      {!compact && channelId === undefined && (
        <div className="form-actions" aria-label="Video library state">
          <button type="button" className="button secondary" aria-pressed={!trash} onClick={() => {if (trash) {setProjects([]); setCursor(null); setTrash(false); reload();}}}>Active videos</button>
          <button type="button" className="button secondary" aria-pressed={trash} onClick={() => {if (!trash) {setProjects([]); setCursor(null); setTrash(true); reload();}}}>Trash</button>
        </div>
      )}
      {error && (
        <div className="notice error" role="alert">
          <p>{error}</p>
          <button
            className="button secondary"
            onClick={reload}
            disabled={loading}
          >
            Try again
          </button>
        </div>
      )}
      {loading && projects.length === 0 && (
        <p className="loading-state" role="status">
          Loading projects…
        </p>
      )}
      {!loading && !error && !projects.length && (
        <div className="empty-state">
          <span className="empty-icon">
            <StudioIcon name="film" />
          </span>
          <h3>{trash ? "Trash is empty" : "No projects yet"}</h3>
          <p>
            {trash ? "Deleted videos can be restored here. No media is permanently erased." : "Start with a topic and create your first video project. Your work is stored locally."}
          </p>
          {!trash && createHref && (
            <Link className="button primary" href={createHref}>
              <StudioIcon name="plus" />
              Create a project
            </Link>
          )}
        </div>
      )}
      {displayed.length > 0 && (
        <ul className="project-grid">
          {displayed.map((project) => (
            <li key={project.id}>
              {trash ? <div className="project-card"><div className="project-card-body"><h3>{project.title}</h3><span className="muted">Deleted · recoverable</span></div></div> : <Link
                className="project-card"
                href={"/projects/" + encodeURIComponent(project.id)}
              >
                <span className="project-art">
                  <StudioIcon name="film" />
                  <span className="project-art-line" />
                </span>
                <div className="project-card-body">
                  <span className="chip">
                    {project.currentDraftRevisionId
                      ? "Draft available"
                      : "Saved project"}
                  </span>
                  <h3>{project.title}</h3>
                  <span className="muted">
                    Updated {new Date(project.updatedAt).toLocaleDateString()}
                  </span>
                  <span className="open-project">
                    Open project <StudioIcon name="arrow" />
                  </span>
                </div>
              </Link>}
              <VideoActions key={project.id + ":" + project.title + ":" + trash} video={project} trashed={trash} onSaved={reload} />
            </li>
          ))}
        </ul>
      )}
      {!compact && cursor && (
        <div className="pagination">
          <button
            className="button secondary"
            disabled={loading}
            onClick={() => void loadMore()}
          >
            {loading ? "Loading…" : "Load more projects"}
          </button>
        </div>
      )}
      {compact && cursor && (
        <p className="muted small">
          Showing a subset of loaded projects. The library supports cursor
          pagination.
        </p>
      )}
    </section>
  );
}
