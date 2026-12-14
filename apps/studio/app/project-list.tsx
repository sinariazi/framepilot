"use client";

import Link from "next/link";
import { useEffect, useState, useRef } from "react";
import type { Project } from "@framepilot/schemas";
import {
  listProjects,
  mergeProjects,
  errorMessage,
} from "../lib/studio-client";
import { StudioIcon } from "./studio-shell";
import { listCreatorProjects } from "../lib/creator-client";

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
      channelId === undefined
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
  }, [refresh, channelId]);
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
        channelId === undefined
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
            {compact ? "Your projects" : "Project library"}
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
          <h3>No projects yet</h3>
          <p>
            Start with a topic and create your first video project. Your work is
            stored locally.
          </p>
          {createHref && (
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
              <Link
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
              </Link>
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
