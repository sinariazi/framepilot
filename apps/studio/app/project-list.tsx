"use client";

import Link from "next/link";
import { useEffect, useState, useRef } from "react";
import type { Project, ProjectPurgePlan, ProjectPurgeBatchPlan } from "@framepilot/schemas";
import {
  listProjects,
  listTrash,
  renameVideo,
  deleteVideo,
  restoreVideo,
  previewVideoPurge,
  permanentlyDeleteVideo,
  listPendingVideoCleanup,
  retryVideoCleanup,
  previewEmptyTrash,
  emptyTrash,
  mergeProjects,
  errorMessage,
} from "../lib/studio-client";
import { StudioIcon } from "./studio-shell";
import { listCreatorProjects } from "../lib/creator-client";

function formatReclaimableBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function EmptyTrashAction({ onSaved }: { onSaved: () => void }) {
  const [plan, setPlan] = useState<ProjectPurgeBatchPlan | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function review() {
    if (busy) return;
    setBusy(true);
    setError("");
    try { setPlan(await previewEmptyTrash()); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  async function confirm() {
    if (busy || !plan || confirmation !== "DELETE PERMANENTLY") return;
    setBusy(true);
    setError("");
    try { await emptyTrash(plan.digest); onSaved(); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setPlan(null); setConfirmation(""); setBusy(false); }
  }
  return <div className="video-card-actions">
    {!plan ? <button type="button" className="button secondary" disabled={busy} onClick={() => void review()}>Empty Trash</button> : (
      <form onSubmit={(event) => {event.preventDefault(); void confirm();}}>
        <p><strong>Permanently delete all {plan.projects.length} videos?</strong> These projects cannot be restored.</p>
        <ul>{plan.projects.map((project) => <li key={project.projectId}>{project.title} — {formatReclaimableBytes(project.reclaimableBytes)}</li>)}</ul>
        <p>Total verified export bytes: {formatReclaimableBytes(plan.reclaimableBytes)}. Registered assets and backups are retained. If the request is interrupted, refresh Trash before trying again.</p>
        <label htmlFor="empty-trash-confirm">Type DELETE PERMANENTLY to confirm</label>
        <input id="empty-trash-confirm" autoComplete="off" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} disabled={busy} />
        <div className="form-actions">
          <button type="submit" className="button secondary" disabled={busy || confirmation !== "DELETE PERMANENTLY"}>Permanently delete all</button>
          <button type="button" className="button secondary" disabled={busy} onClick={() => {setPlan(null); setConfirmation("");}}>Cancel</button>
        </div>
      </form>
    )}
    {busy && <p role="status" className="muted small">Checking storage…</p>}
    {error && <p role="alert" className="notice error">{error}</p>}
  </div>;
}

function PendingVideoCleanup({ refresh, onSaved }: { refresh: number; onSaved: () => void }) {
  const [pending, setPending] = useState<{ projectId: string; title: string }[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void listPendingVideoCleanup(controller.signal).then((value) => {
      if (!controller.signal.aborted) { setPending(value.pending); }
    }).catch((cause) => { if (!controller.signal.aborted) setError(errorMessage(cause)); });
    return () => controller.abort();
  }, [refresh]);
  async function retry(id: string) {
    if (busy) return;
    setBusy(id);
    setError("");
    try {
      const result = await retryVideoCleanup(id);
      if (!result.cleanupComplete) setError("File cleanup is still pending. Finish active work and check the storage location; no unverified file was removed.");
      onSaved();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(null); }
  }
  return pending.length || error ? (
    <div className="notice" role="status">
      <h3>Pending permanent deletion cleanup</h3>
      <p>These project records are already removed. Retry only the previously confirmed export file cleanup.</p>
      {pending.map((project) => <div key={project.projectId} className="form-actions">
        <span>{project.title}</span>
        <button type="button" className="button secondary" disabled={busy !== null} onClick={() => void retry(project.projectId)}>Retry cleanup</button>
      </div>)}
      {error && <p role="alert">{error}</p>}
    </div>
  ) : null;
}

// A single action component serves every library; never nest buttons in links.
function VideoActions({ video, trashed, onSaved }: {
  video: Project; trashed: boolean; onSaved: () => void;
}) {
  const [action, setAction] = useState<"rename" | "delete" | "purge" | null>(null);
  const [name, setName] = useState(video.title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [purgePlan, setPurgePlan] = useState<ProjectPurgePlan | null>(null);
  const [confirmation, setConfirmation] = useState("");
  async function reviewPurge() {
    if (busy) return;
    setBusy(true);
    setError("");
    setConfirmation("");
    setPurgePlan(null);
    try {
      setPurgePlan(await previewVideoPurge(video.id));
      setAction("purge");
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  async function confirmPurge() {
    if (busy || !purgePlan || confirmation !== "DELETE PERMANENTLY") return;
    setBusy(true);
    setError("");
    try {
      await permanentlyDeleteVideo(video.id, purgePlan.digest);
      onSaved();
    } catch (cause) {
      setError(errorMessage(cause));
      setPurgePlan(null);
      setConfirmation("");
      setAction(null);
    } finally { setBusy(false); }
  }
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
        action === "purge" && purgePlan ? (
          <form onSubmit={(event) => { event.preventDefault(); void confirmPurge(); }}>
            <p><strong>Permanently delete {video.title}?</strong> This cannot be restored.</p>
            <p>{purgePlan.exportCount} export bundle(s), {formatReclaimableBytes(purgePlan.reclaimableBytes)} of verified files eligible for cleanup. Project records will be erased; {purgePlan.retainedAssetCount} potentially referenced registered asset(s) and all backups are retained. If interrupted, refresh Trash before trying again.</p>
            <label htmlFor={"purge-" + video.id}>Type DELETE PERMANENTLY to confirm</label>
            <input id={"purge-" + video.id} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} disabled={busy} autoComplete="off" />
            <div className="form-actions">
              <button type="submit" className="button secondary" disabled={busy || confirmation !== "DELETE PERMANENTLY"}>Delete permanently</button>
              <button type="button" className="button secondary" disabled={busy} onClick={() => {setAction(null); setPurgePlan(null); setConfirmation("");}}>Cancel</button>
            </div>
          </form>
        ) : (
          <div className="form-actions">
            <button type="button" className="button secondary" disabled={busy}
              onClick={() => void save("restore")} aria-label={"Restore " + video.title}>Restore</button>
            <button type="button" className="button secondary" disabled={busy}
              onClick={() => void reviewPurge()} aria-label={"Review permanent deletion of " + video.title}>Delete permanently</button>
          </div>
        )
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
  importedCards = [],
  channelId,
  createHref = "/projects/new",
}: {
  compact?: boolean;
  importedCards?: import("react").ReactNode[];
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
            {projects.length + importedCards.length > 0
              ? (projects.length + importedCards.length) +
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
      {!trash && importedCards.length > 0 && <section aria-label="Imported videos">{importedCards}</section>}
      {!compact && channelId === undefined && (
        <div className="form-actions" aria-label="Video library state">
          <button type="button" className="button secondary" aria-pressed={!trash} onClick={() => {if (trash) {setProjects([]); setCursor(null); setTrash(false); reload();}}}>Active videos</button>
          <button type="button" className="button secondary" aria-pressed={trash} onClick={() => {if (!trash) {setProjects([]); setCursor(null); setTrash(true); reload();}}}>Trash</button>
        </div>
      )}
      {trash && !loading && projects.length > 0 && <EmptyTrashAction onSaved={reload} />}
      {trash && <PendingVideoCleanup refresh={refresh} onSaved={reload} />}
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
      {!loading && !error && !projects.length && !importedCards.length && (
        <div className="empty-state">
          <span className="empty-icon">
            <StudioIcon name="film" />
          </span>
          <h3>{trash ? "Trash is empty" : "No projects yet"}</h3>
          <p>
            {trash ? "Videos moved to Trash can be restored or permanently deleted here." : "Start with a topic and create your first video project. Your work is stored locally."}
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
