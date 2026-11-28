import Link from "next/link";
import type { Metadata } from "next";
import { ProjectList } from "../project-list";
import { StudioIcon } from "../studio-shell";
export const metadata: Metadata = { title: "Projects" };
export default function ProjectsPage() {
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Workspace</p>
          <h1>Projects</h1>
          <p className="muted">
            Open a saved project or start a new creative brief.
          </p>
        </div>
        <Link className="button primary" href="/projects/new">
          <StudioIcon name="plus" />
          New project
        </Link>
      </div>
      <ProjectList />
    </>
  );
}
