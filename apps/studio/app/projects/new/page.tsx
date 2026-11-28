import type { Metadata } from "next";
import Link from "next/link";
import { NewProjectForm } from "./new-project-form";
export const metadata: Metadata = { title: "New project" };
export default function NewProjectPage() {
  return (
    <>
      <Link className="back-link" href="/projects">
        ← Projects
      </Link>
      <div className="page-heading">
        <div>
          <p className="eyebrow">New project</p>
          <h1>Define your video</h1>
          <p className="muted">
            Create a local project and its initial draft. Generation and editing
            controls follow in the next development phase.
          </p>
        </div>
      </div>
      <NewProjectForm />
    </>
  );
}
